import { withNoStore } from "@/app/cache-policy";
import { createFileRoute } from "@tanstack/react-router";
import { previewWebhookResponse } from "@/lib/preview";
import { env } from "@/config/env";
import { isCronAuthorized } from "@/lib/cron-auth";
import { reportError } from "@/lib/errors";
import { isUserError } from "@/core/i18n/user-error";
import { cronBudget, eachWithin, inTurn, mapWithin, resumeOf } from "@/lib/cron-budget";

/** Опрос ящика Zernio идёт раз в минуту — укладываемся в 45 с, с запасом до следующего. */
const INBOX_POLL_BUDGET_MS = 45_000;
/** Прогрев кеша после опроса — только если до срока остаётся больше тайм-аута вызова. */
const CACHE_WARM_RESERVE_MS = 22_000;

/**
 * Кроны одного деплоя обходят всех арендаторов. Каждая задача — функция
 * от Tenant; сбой у одного клиента не останавливает остальных.
 */
export const Route = createFileRoute("/api/cron/$job")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        if (!isCronAuthorized(request, env().CRON_SECRET))
          return withNoStore(new Response("unauthorized", { status: 401 }));
        const preview = previewWebhookResponse();
        if (preview) return preview;
        const { tenantDirectory } = await import("@/core/tenant/resolve.server");
        const { servedHere } = await import("@/core/tenant/directory");
        const directory = await tenantDirectory(true);
        const tenants = directory.filter((t) => t.settings.served_by === "v2");
        // Работы платформы (вебхук и аватар бота, тариф, сводка оператору) нужны и
        // магазину v4: пары у v4 нет, это тот же бот и тот же тариф (v4/jobs/cron-parity).
        const here = directory.filter(servedHere);
        const results: Record<string, unknown> = {};
        const startedAt = Date.now();
        const { recordCronRun, summarizeResults, readCronResume } =
          await import("@/app/operator/cron-status.server");
        // Общий бюджет времени: работа по клиентам останавливается до предела
        // функции, следующий запуск продолжает с первого пропущенного (lib/cron-budget).
        const budget = cronBudget(startedAt);
        const resumeFrom = await readCronResume(params.job).catch(() => null);
        const ordered = inTurn(params.job === "ensure-webhook" ? here : tenants, resumeFrom);
        const skipped = new Set<string>();
        let resume: string | null = null;
        const finish = async (ok: boolean, error: string | null) => {
          if (skipped.size) results.budget = { skipped: skipped.size, resume };
          await recordCronRun(params.job, {
            at: new Date().toISOString(),
            ok,
            durationMs: Date.now() - startedAt,
            tenants: tenants.length,
            summary: summarizeResults(results),
            error,
            resume,
            skipped: skipped.size,
          }).catch(() => undefined);
        };
        // Сбой у одного клиента — в итог крона и в учёт ошибок, остальные идут дальше.
        // Отказ с текстом для человека (UserError: «vip_group_id не настроен») — не сбой
        // кода, а настройка клиента: его видно оператору в итоге крона, в Sentry он
        // только шумит каждые полчаса (FROGFLOW-V2-F).
        const tenantFailure = async (botId: string, e: unknown) => {
          if (isUserError(e)) {
            console.warn(`[cron:${params.job}] ${botId}: ${e.message}`);
            return { ok: false, setup: true, error: e.message };
          }
          await reportError(e, { where: `cron:${params.job}`, botId });
          return { ok: false, error: e instanceof Error ? e.message : String(e) };
        };
        try {
          const r = await runJob();
          if (r) return r;
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          await finish(false, msg);
          await reportError(e, { where: `cron:${params.job}` });
          return new Response("error", { status: 500 });
        }
        await finish(true, null);
        return withNoStore(Response.json({ job: params.job, tenants: tenants.length, results }));

        async function runJob(): Promise<Response | null> {
          switch (params.job) {
            case "ensure-webhook": {
              const { ensureTelegramWebhook } =
                await import("@/channels/telegram/webhook-setup.server");
              await eachWithin(ordered, budget, skipped, async (t) => {
                try {
                  results[t.id] = await ensureTelegramWebhook(t);
                } catch (e) {
                  results[t.id] = await tenantFailure(t.id, e);
                }
              });
              // VIP-боты: второй токен у клиентов с модулем.
              const { ensureVipWebhook } =
                await import("@/channels/telegram/vip-webhook-setup.server");
              await eachWithin(ordered, budget, skipped, async (t) => {
                if (!t.modules.vip || !t.settings.vip?.token_enc) return;
                try {
                  results[`${t.id}:vip`] = await ensureVipWebhook(t);
                } catch (e) {
                  results[`${t.id}:vip`] = await tenantFailure(t.id, e);
                }
              });
              // Аватар бота для шапки витрины: раз в сутки на клиента, сам себя отмечает.
              const { syncBotAvatar } = await import("@/channels/telegram/bot-avatar.server");
              await eachWithin(ordered, budget, skipped, async (t) => {
                try {
                  const r = await syncBotAvatar(t);
                  if (r.action === "updated" || r.action === "failed")
                    results[`${t.id}:avatar`] = r;
                } catch (e) {
                  results[`${t.id}:avatar`] = await tenantFailure(t.id, e);
                }
              });
              // Быстрые вопросы Instagram: клиентам v2 и v4, только когда набор сменился.
              const { ensureIceBreakers } = await import("@/channels/zernio/ice-breakers.server");
              await eachWithin(ordered, budget, skipped, async (t) => {
                // Нажатие у v4 разбирает v4 (shop-hook legacyPayload, cron-parity ice_breakers).
                if (!servedHere(t)) return;
                if (!t.settings.zernio?.accounts?.length) return;
                try {
                  const r = await ensureIceBreakers(t);
                  if (r.action !== "skipped" && r.action !== "unchanged")
                    results[`${t.id}:ice_breakers`] = r;
                } catch (e) {
                  results[`${t.id}:ice_breakers`] = await tenantFailure(t.id, e);
                }
              });
              // Zernio: запись вебхука v2 крон только читает — писать её может лишь
              // оператор кнопкой (записи v1 с тем же ключом код v2 не трогает).
              const zernioInUse = tenants.some(
                (t) => t.settings.zernio?.profile_id || t.settings.zernio?.account_ids?.length,
              );
              if (zernioInUse) {
                const { v2WebhookStatus } = await import("@/channels/zernio/connect.server");
                results.zernio = await v2WebhookStatus();
              } else
                results.zernio = { ok: true, action: "skipped", error: "нет клиентов v2 с Zernio" };
              resume = resumeOf(ordered, skipped);
              break;
            }
            case "broadcast":
            case "cart-reminder":
            case "fulfillment-reminder": {
              const jobs = await import("@/channels/telegram/jobs");
              const wa = await import("@/channels/zernio/jobs");
              const run = {
                // Рассылки: пакет Telegram и пакет WhatsApp (шаблоны Meta) — по одному на клиента.
                broadcast: async (t: (typeof tenants)[number]) => ({
                  telegram: await jobs.runBroadcastBatch(t),
                  whatsapp: await wa.runWhatsAppBroadcastBatch(t),
                  // Повторы исходящих (core/outbox) — та же минутная сетка.
                  outbox: await (await import("@/app/outbox/senders.server")).runOutbox(t),
                  // Уведомления о заказах, по которым решение принято 5 минут назад.
                  orderNotify: await jobs.flushOrderNotify(t),
                  // Диалоги без ответа — напоминание продавцу (страница «Чат»).
                  unanswered: await jobs.runUnansweredChats(t),
                  // Обращения без ответа дольше N часов — напоминание продавцу (страница «Обращения»).
                  overdueTickets: await jobs.runOverdueTickets(t),
                  // Студия 3D-печати: «заказ готов» из таблицы — одно сообщение клиенту.
                  print3dReady: await jobs.runPrint3dReady(t),
                }),
                "cart-reminder": jobs.runCartReminders,
                // Раз в час: напоминание о дате получения, возвратные продажи, «похожие материалы», автоворонка,
                // новые уроки курсов (отдельный крон не заводим: функция на Vercel одна).
                "fulfillment-reminder": async (t: (typeof tenants)[number]) => ({
                  fulfillment: await jobs.runFulfillmentReminders(t),
                  // Поздравление — раз в год, раньше прочих автосообщений: в день рождения
                  // потолок «одно маркетинговое в сутки» достаётся ему (core/marketing/cap).
                  birthdays: await jobs.runBirthdaysFor(t),
                  winback: await jobs.runWinbackFor(t),
                  similar: await jobs.runSimilarFor(t),
                  // Просьба об оценке через N дней после выдачи заказа.
                  reviewAsk: await jobs.runReviewAskFor(t),
                  funnel: await jobs.runFunnelFor(t),
                  // Акция кончается завтра — тем, кого звали на неё рассылкой.
                  saleEnding: await jobs.runSaleReminders(t),
                  // «Товар появился» — тем, кого первая рассылка не успела или не пустил суточный потолок.
                  waitlist: await jobs.runWaitlistCatchupFor(t),
                  subscriptions: await jobs.runSubscriptionsFor(t),
                  courses: await jobs.runCourseLessons(t),
                  // Неоплаченные сутки заказы с сайта — отмена и возврат остатка.
                  webOrders: await (
                    await import("@/core/storefront/web-expire")
                  ).expireWebOrders(
                    (await import("@/core/tenant/resolve.server")).tenantContext(t),
                  ),
                  // Через 3 часа без оплаты — письмо покупателю со ссылкой на заказ.
                  webReminders: await (
                    await import("@/core/storefront/web-remind")
                  ).remindWebOrders(
                    (await import("@/core/tenant/resolve.server")).tenantContext(t),
                    env().SESSION_SECRET,
                  ),
                  // Заказ из бота, Instagram, WhatsApp ждёт оплаты N часов — одно напоминание (выкл. по умолчанию).
                  chatPayReminders: await (
                    await import("@/app/orders/pay-remind.server")
                  ).runChatPayReminders(t),
                  // Каталог площадки: согласный и одобренный магазин попадает в /market, остальные убираются.
                  marketplace: await (
                    await import("@/core/marketplace/shops.server")
                  ).refreshMarketplaceShop(
                    (await import("@/core/tenant/resolve.server")).tenantContext(t),
                    undefined,
                    // Большой магазин делится между запусками: бюджет кончился — курсор и дальше.
                    { spent: budget.spent },
                  ),
                }),
              }[params.job];
              // Клиенты — параллельно (по CRON_CONCURRENCY): пакет рассылки одного не
              // задерживает других; не начатые к концу бюджета ждут следующего запуска.
              const settled = await mapWithin<(typeof ordered)[number], unknown>(
                ordered,
                budget,
                skipped,
                (t) => run(t),
              );
              for (const t of ordered) {
                const r = settled.get(t.id);
                if (!r || r.status === "skipped") continue;
                results[t.id] =
                  r.status === "fulfilled" ? r.value : await tenantFailure(t.id, r.reason);
              }
              resume = resumeOf(ordered, skipped);
              break;
            }
            case "giveaways": {
              // Розыгрыши: закрыть приём по сроку, выбрать победителей, написать им, отчитаться продавцу.
              const { runGiveawaysFor } = await import("@/channels/giveaway-cron.server");
              await eachWithin(ordered, budget, skipped, async (t) => {
                try {
                  results[t.id] = await runGiveawaysFor(t);
                } catch (e) {
                  results[t.id] = await tenantFailure(t.id, e);
                }
              });
              resume = resumeOf(ordered, skipped);
              break;
            }
            case "vip": {
              // Напоминания об истечении и исключение из VIP-групп.
              const { runVipCron } = await import("@/core/vip/cron");
              const { tenantContext } = await import("@/core/tenant/resolve.server");
              const { vipGroupApi } = await import("@/channels/telegram/vip/group");
              const { vipTelegramApi } = await import("@/channels/telegram/vip/handle");
              await eachWithin(ordered, budget, skipped, async (t) => {
                if (!t.modules.vip || !t.settings.vip?.token_enc) return;
                try {
                  const ctx = tenantContext(t);
                  const api = vipTelegramApi(ctx);
                  results[t.id] = await runVipCron(
                    ctx,
                    vipGroupApi(api),
                    t.settings.vip.username ?? null,
                  );
                } catch (e) {
                  results[t.id] = await tenantFailure(t.id, e);
                }
              });
              resume = resumeOf(ordered, skipped);
              break;
            }
            case "course-lives": {
              // Напоминания об эфирах потока за сутки и за час: сетка в 10 минут.
              const { runCourseLives } = await import("@/channels/telegram/jobs");
              await eachWithin(ordered, budget, skipped, async (t) => {
                if (!t.modules.courses) return;
                try {
                  results[t.id] = await runCourseLives(t);
                } catch (e) {
                  results[t.id] = await tenantFailure(t.id, e);
                }
              });
              resume = resumeOf(ordered, skipped);
              break;
            }
            case "observer": {
              // ИИ-наблюдатель за диалогами: находки — продавцу и оператору, покупателю ничего.
              // Включён по клиенту (observer_enabled), по умолчанию — только у первых клиентов.
              const { runDialogObserver } = await import("@/app/observer/observer.server");
              await eachWithin(ordered, budget, skipped, async (t) => {
                try {
                  const r = await runDialogObserver(t, budget);
                  if (!("skipped" in r) || r.skipped !== "off") results[t.id] = r;
                } catch (e) {
                  results[t.id] = await tenantFailure(t.id, e);
                }
              });
              resume = resumeOf(ordered, skipped);
              break;
            }
            case "comment-dm-fallback": {
              // Резервная DM по комментариям Instagram, если родное правило Zernio замолчало.
              const { runCommentDmFallback } = await import("@/channels/zernio/automations.server");
              const { tenantContext } = await import("@/core/tenant/resolve.server");
              const { zernioReadMeter } = await import("@/channels/zernio/read-meter");
              // 429 Zernio — лимит на весь ключ: остальным клиентам тоже не писать до следующего запуска.
              let zernioLimitedSec: number | null = null;
              // Один счётчик запросов на весь запуск: ключ Zernio общий, живым ответам
              // остаётся бо́льшая часть минуты (read-meter). Кому не хватило — первыми в следующий раз.
              const meter = zernioReadMeter();
              let readsSpent = false;
              await eachWithin(ordered, budget, skipped, async (t) => {
                if (!t.modules.instagram || !t.settings.zernio?.profile_id) return;
                if (zernioLimitedSec !== null) {
                  results[t.id] = { skipped: "zernio rate limit", retryAfterSec: zernioLimitedSec };
                  return;
                }
                if (readsSpent) {
                  results[t.id] = { skipped: "zernio reads per run" };
                  skipped.add(t.id);
                  return;
                }
                try {
                  const r = await runCommentDmFallback(
                    tenantContext(t),
                    undefined,
                    undefined,
                    budget.spent,
                    meter,
                  );
                  if (r.rateLimitedSec !== undefined) zernioLimitedSec = r.rateLimitedSec;
                  if (r.readBudgetSpent) readsSpent = true;
                  results[t.id] = r;
                } catch (e) {
                  results[t.id] = await tenantFailure(t.id, e);
                }
              });
              resume = resumeOf(ordered, skipped);
              break;
            }
            case "inbox-poll": {
              // ИИ-консультант в Direct/WhatsApp: входящие, которые не донёс вебхук Zernio,
              // добираются из ящика тем же обработчиком (channels/zernio/inbox-poll.server).
              // Свой срок короче минуты: следующий запуск не наезжает на этот.
              const { runInboxPollFor } = await import("@/channels/zernio/inbox-poll.server");
              const { tenantContext } = await import("@/core/tenant/resolve.server");
              const polled = await runInboxPollFor(ordered, tenantContext, {
                deadline: startedAt + INBOX_POLL_BUDGET_MS,
              });
              results.inboxPoll = polled;
              // Не успели по сроку — следующий запуск начнёт с них.
              for (const [id, r] of Object.entries(polled))
                if (r && typeof r === "object" && "skipped" in r && r.skipped === "budget")
                  skipped.add(id);
              // Прогрев кеша консультанта по прайсу (галочка оператора): раз в минуту
              // проверяем, не остывает ли кеш, — если на вызов хватает времени до срока.
              const warmable = ordered.filter((t) => t.settings.consultant_cache_warm === true);
              if (warmable.length) {
                const { warmPricelistCache } =
                  await import("@/core/consultant/pricelist/cache-warm.server");
                const warmed: Record<string, unknown> = {};
                for (const t of warmable) {
                  if (Date.now() > startedAt + INBOX_POLL_BUDGET_MS - CACHE_WARM_RESERVE_MS) {
                    warmed[t.id] = { skipped: "budget" };
                    continue;
                  }
                  try {
                    warmed[t.id] = await warmPricelistCache(tenantContext(t));
                  } catch (e) {
                    warmed[t.id] = await tenantFailure(t.id, e);
                  }
                }
                results.cacheWarm = warmed;
              }
              resume = resumeOf(ordered, skipped);
              break;
            }
            case "health": {
              // Девять этапов; каждый обходит клиентов сам. На бюджете останавливаемся
              // между этапами, следующий запуск начинает с первого пропущенного, чтобы
              // дайджест и недельный отчёт в хвосте не голодали (resume — имя этапа).
              const { tenantContext } = await import("@/core/tenant/resolve.server");
              const stages: Array<{ id: string; run: () => Promise<void> }> = [
                {
                  // Снимок здоровья каждого бота на v2 — история простоев в панели оператора
                  // и сообщение оператору о сбое и восстановлении (health-alerts).
                  id: "health",
                  run: async () => {
                    const { recordHealthSnapshots } = await import("@/app/operator/health.server");
                    results.health = await recordHealthSnapshots();
                  },
                },
                {
                  // Аккаунты Instagram/WhatsApp: сверка профилей с Zernio, отвалившиеся — продавцу.
                  id: "zernio",
                  run: async () => {
                    const { syncZernioAccountsFor } =
                      await import("@/channels/zernio/health.server");
                    results.zernio = await syncZernioAccountsFor(here);
                  },
                },
                {
                  // Страж каналов: слетевший токен, отключённый вебхук Zernio — продавцу в Telegram
                  // один раз на событие и «снова работает» при восстановлении (по свежему снимку).
                  id: "channelGuard",
                  run: async () => {
                    const { tenantDirectory } = await import("@/core/tenant/resolve.server");
                    const fresh = (await tenantDirectory(true)).filter(servedHere);
                    const inUse = fresh.some((t) => t.settings.zernio?.accounts?.length);
                    const { v2WebhookStatus } = await import("@/channels/zernio/connect.server");
                    const hook = inUse ? await v2WebhookStatus().catch(() => null) : null;
                    // Не удалось проверить — не повод будить продавца. Решение — по профилю
                    // каждого магазина: запись, отставшая от нового клиента, не роняет
                    // остальных (ложная тревога 07.10); оператору об отставании пишет
                    // platform-alerts.
                    const { runChannelGuardFor, webhookOkByProfile } =
                      await import("@/channels/zernio/guard.server");
                    const webhookOk = webhookOkByProfile(
                      !hook || hook.action === "error" ? null : hook.delivered,
                    );
                    results.channelGuard = await runChannelGuardFor(fresh, webhookOk);
                  },
                },
                {
                  // Зависшие события вебхука (received старше трёх минут) — тем же обработчиком.
                  id: "zernioRetry",
                  run: async () => {
                    const { retryStuckEventsFor } =
                      await import("@/channels/zernio/dispatch.server");
                    results.zernioRetry = await retryStuckEventsFor(tenants, tenantContext);
                  },
                },
                {
                  // Оповещения оператору о платформе: кроны, вебхук Zernio v2, отвалившиеся
                  // аккаунты Instagram/WhatsApp (после сверки выше — по свежему снимку).
                  id: "platformAlerts",
                  run: async () => {
                    const { runPlatformAlerts } =
                      await import("@/app/operator/platform-alerts.server");
                    results.platformAlerts = await runPlatformAlerts();
                  },
                },
                {
                  // Модель ИИ-консультанта перестала отвечать (баланс, ключ, лимит) — оператору.
                  id: "consultantModel",
                  run: async () => {
                    const { runConsultantModelAlerts } =
                      await import("@/app/operator/consultant-alerts.server");
                    results.consultantModel = await runConsultantModelAlerts(tenants);
                  },
                },
                {
                  // Консультант по прайсу: свежий курс рубля и напоминание замолчавшему покупателю.
                  id: "pricelist",
                  run: async () => {
                    const { runPricelistJobs } =
                      await import("@/channels/zernio/consultant-jobs.server");
                    results.pricelist = await runPricelistJobs(tenants);
                  },
                },
                {
                  // Одно напоминание с кнопкой «Купить» замолчавшему покупателю (настройка канала).
                  id: "buyReminder",
                  run: async () => {
                    const { runBuyReminders } =
                      await import("@/channels/zernio/buy-reminder.server");
                    results.buyReminder = await runBuyReminders(tenants);
                  },
                },
                {
                  // Утренний дайджест продавцу — у кого настал его час.
                  id: "digest",
                  run: async () => {
                    const { sendDueDigests } = await import("@/channels/telegram/digest.server");
                    results.digest = await sendDueDigests(tenants);
                  },
                },
                {
                  // Недельный отчёт продавцу (понедельник с 9:00) — тем же ботом магазина.
                  id: "weekly",
                  run: async () => {
                    const { sendDueWeeklyReports } =
                      await import("@/channels/telegram/weekly.server");
                    results.weekly = await sendDueWeeklyReports(tenants);
                  },
                },
                {
                  // Утренняя сводка оператору «кому позвонить» — раз в день после 8:00.
                  id: "morning",
                  run: async () => {
                    const { runMorningBrief } = await import("@/app/operator/morning-brief.server");
                    results.morning = await runMorningBrief(here);
                  },
                },
              ];
              const turn = inTurn(stages, resumeFrom, false);
              await eachWithin(turn, budget, skipped, (stage) => stage.run());
              resume = resumeOf(turn, skipped);
              break;
            }
            case "subscriptions": {
              // Подписки клиентов на платформу: предупредить, приостановить по политике.
              const { sweepSubscriptions } = await import("@/app/operator/billing.server");
              results.subscriptions = await sweepSubscriptions();
              // Пробный период: одно напоминание за 3 дня и одно в последний день.
              try {
                const { remindTrials } = await import("@/app/operator/trial-remind.server");
                results.trials = await remindTrials(here);
              } catch (e) {
                results.trials = await tenantFailure("trial", e);
              }
              // Платящим: напоминание за 7, 3 и 1 день и в день окончания (воронка продлений).
              try {
                const { runRenewals } = await import("@/app/operator/renewals.server");
                results.renewals = await runRenewals(here);
              } catch (e) {
                results.renewals = await tenantFailure("renewals", e);
              }
              // Раз в сутки — каталоги из Google Таблиц (отдельный крон не заводим:
              // функция на Vercel одна). Не скачалась или закрыта — каталог не
              // трогаем, продавцу одно сообщение.
              // Магазин v4 — та же таблица с записью в каталог v4 (152).
              const { runSheetSync } = await import("@/core/catalog/sheet.server");
              const { tenantContext } = await import("@/core/tenant/resolve.server");
              const { notifyAdminsHtml } = await import("@/channels/telegram/notify");
              const { servedByV4: isV4 } = await import("@/core/tenant/directory");
              await eachWithin(ordered, budget, skipped, async (t) => {
                try {
                  const ctx = tenantContext(t);
                  const engine = isV4(t)
                    ? (await import("@/app/admin/v4-import.server")).V4_SHEET_ENGINE
                    : undefined;
                  const r = await runSheetSync(ctx, "nightly", undefined, engine);
                  if (!r) return;
                  if (r.notify) await notifyAdminsHtml(ctx, r.notify, { kind: "system" });
                  results[`${t.id}:sheet`] = r.run.ok ? { ok: true } : r.run;
                } catch (e) {
                  results[`${t.id}:sheet`] = await tenantFailure(t.id, e);
                }
              });
              resume = resumeOf(ordered, skipped);
              break;
            }
            case "retention": {
              // Один проход на всех клиентов: журналы, переписка, попытки входа.
              const { runRetention } = await import("@/core/retention/retention");
              results.retention = await runRetention();
              // Очереди v4 (входящие и их заявки) — только когда магазины v4 есть:
              // без них схема v4 может быть не открыта (v4/jobs/retention).
              const { servedByV4 } = await import("@/core/tenant/directory");
              if (here.some(servedByV4)) {
                try {
                  const { pruneV4Queues } = await import("@/v4/jobs/retention");
                  const { postgrestV4Db } = await import("@/v4/core/db");
                  const { serviceDb } = await import("@/core/db/client.server");
                  results.v4Queues = await pruneV4Queues(postgrestV4Db(serviceDb()));
                } catch (e) {
                  results.v4Queues = await tenantFailure("v4", e);
                }
              }
              // Удаление магазина по запросу владельца: холд 30 дней истёк — архив и файлы.
              const { finalizeDueDeletions } = await import("@/app/admin/deletion.server");
              results.deletion = await finalizeDueDeletions(here);
              break;
            }
            case "leads": {
              // Конвейер лидов оператора: платформа, не арендатор. По умолчанию выключен
              // (флаг v3_lead_cron): v1 гоняет свой крон по той же sales_leads.
              const { runLeadPipeline } = await import("@/app/operator/leads-pipeline.server");
              results.leads = await runLeadPipeline();
              break;
            }
            default:
              return new Response("unknown job", { status: 404 });
          }
          return null;
        }
      },
    },
  },
});
