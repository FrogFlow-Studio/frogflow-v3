import { serverFailure } from "@/lib/server-failure";
import type { ModuleKey } from "@/core/modules/registry";
import type { TelegramApi } from "@/channels/telegram/api";
import { sendInboxMessage, type SendResult } from "@/channels/zernio/api.server";
import type { DeliveryChannel } from "../core/access/access";
import { openCase, tick, type QueuedNotification, type SendOutcome } from "../core/cases/cases";
import type { V4Db } from "../core/db";
import {
  accountsFor,
  postTelegramCard,
  postZernioCard,
  sendThroughAccounts,
  v4BuyerSender,
  v4SellerTarget,
} from "../channels/senders.server";
import type { SellerLang } from "../screens/screens";
import { runDueWaits, type WaitPost } from "../channels/funnel-wait";
import { TELEGRAM_IN, telegramHandler } from "../channels/telegram-queue";
import { ZERNIO_IN, zernioHandler } from "../channels/zernio-queue";
import { OFFER_CARD, offerCardHandler } from "../channels/offer-card";
import { CLUB_INVITE, CLUB_REMOVE, clubInviteHandler, clubRemoveHandler } from "./club-chat";
import { deliverHandler } from "./deliver";
import { imagePath } from "@/core/catalog/image-url";
import { NOTIFY_JOB_TEXTS } from "../channels/buyer-texts";
import { runNotifications, type NotifyTarget } from "./notify";
import { runDueGiveaways } from "./giveaways-due";
import { runJobs } from "./runner";

/**
 * Крон v4: шаг планировщика, задания (выдача) и уведомления — только для
 * магазинов, которые обслуживает v4 (settings.served_by = "v4"). Чужие
 * задания и уведомления не берутся вовсе (migrations/v4/016): у магазина,
 * скопированного в v4, но не переключённого, ничего никуда не уходит.
 * Магазинов v4 нет — крон ничего не делает и в базу не ходит.
 */

export const V4_CRON_JOBS = [
  "tick",
  "jobs",
  "notify-now",
  "notify-digest",
  "vip-count",
  "morning",
  /**
   * Свой comment-to-DM v4 не по расписанию (нет в vercel.json): решение Якова
   * 06.12 — в Direct по комментарию пишет автоматизация Zernio, v4 отвечает
   * на «+» второй ступенью её правила (shop-turn, automationStep).
   */
  "comments",
  /**
   * Добор входящих Instagram/WhatsApp, которые не донёс вебхук (разбор 5.9): раз в
   * минуту ставит пропущенное в очередь zernio_in, ход делает «jobs».
   */
  "inbox",
] as const;
export type V4CronJob = (typeof V4_CRON_JOBS)[number];
export const isV4CronJob = (j: string): j is V4CronJob =>
  (V4_CRON_JOBS as readonly string[]).includes(j);

/** Магазин v4 с тем, чем ему писать. */
export type V4Shop = {
  botId: string;
  telegram: TelegramApi | null;
  /**
   * VIP-бот магазина (второй бот v3), если подключён. Запасной для клуба: группа,
   * где он админ, и участники, которые писали только ему (основной бот получает
   * 403). Остальное им не шлётся.
   */
  clubTelegram?: TelegramApi | null;
  /** Имя основного бота в Telegram (без @): ссылка из сообщения VIP-бота. */
  mainBot?: string | null;
  /** Единственный аккаунт Zernio на площадке (если у покупателя свой не записан). */
  zernio: { instagram: string | null; whatsapp: string | null };
  /** Все действующие аккаунты площадки: пробуем по очереди, если единственного нет (5.11). */
  zernioAll?: { instagram: readonly string[]; whatsapp: readonly string[] };
  sellerChatIds: readonly string[];
  sellerLang: SellerLang;
  /**
   * Одобренный шаблон WhatsApp продавца для сообщений вне суток (настройка v3
   * «Шаблон для сообщений вне 24-часового окна», whatsapp_bot_notify_template).
   * null — не задан: вне суток продавцу одно дело на покупателя.
   */
  waTemplate?: { name: string; language?: string } | null;
  /** Адрес витрины (/s/<магазин> или свой домен): ссылки на страницы витрины в уведомлениях. */
  shopBase?: string | null;
};

/** Отправка шаблоном WhatsApp вне суток: текст уведомления — параметр шаблона. */
export type WhatsAppTemplateSend = (input: {
  accountId: string;
  phone: string;
  template: { name: string; language?: string };
  text: string;
  /** Область ключа идемпотентности: одно уведомление — одна отправка. */
  scope: string;
}) => Promise<SendOutcome>;

/** Номер WhatsApp покупателя: его id в WhatsApp — номер, только цифры. */
export function whatsappPhone(externalId: unknown): string | null {
  const digits = String(externalId ?? "").replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15 ? digits : null;
}

export type V4CronDeps = {
  db: V4Db;
  /** Только магазины с served_by = "v4". Загружаются лениво: tick их не требует. */
  shops: () => Promise<V4Shop[]>;
  botIds: readonly string[];
  appUrl: string;
  /** Чат оператора платформы; null — не настроен. */
  operator: ((text: string) => Promise<SendOutcome>) | null;
  sendInbox?: typeof sendInboxMessage;
  /** WhatsApp вне суток шаблоном продавца (7.6). Нет — продавцу дело. */
  whatsappTemplate?: WhatsAppTemplateSend;
  /**
   * Напоминание о брошенной корзине (048): магазин → порог в часах. Только магазины
   * с модулем cart_reminder; грузится лениво, на шаге tick.
   */
  cartReminderHours?: () => Promise<ReadonlyMap<string, number>>;
  /**
   * Telegram id сотрудников магазина (не побеждают в розыгрыше). Не задан —
   * розыгрыши по сроку в этот проход не разыгрываются (ждут следующего).
   */
  giveawayStaff?: (botId: string) => Promise<readonly string[]>;
  /**
   * Модуль тарифа включён у магазина (tenant.modules). Работа модуля без него
   * не идёт: лист ожидания, курсы, воронки. Нет — всё включено (тесты).
   */
  moduleOn?: (botId: string, key: ModuleKey) => boolean;
  /**
   * Ход по событию Zernio, которое вебхук поставил в очередь, а фон не выполнил
   * (zernio_in, v4/channels/zernio-queue). Нет — такие задачи ждут.
   */
  inbound?: (botId: string, payload: unknown) => Promise<unknown>;
  /** Опрос ящика Zernio магазинов v4 (inbox, 5.9); не задан — опроса нет. */
  pollInbox?: () => Promise<Record<string, unknown>>;
  /** Ход по апдейту Telegram из очереди telegram_in (разбор 4.6); не задан — задачи ждут. */
  telegramInbound?: (botId: string, update: unknown) => Promise<unknown>;
  /** Канал Instagram по аккаунту Zernio (comment-to-DM); нет — настоящий Zernio. */
  instagram?: (accountId: string) => import("../channels/channel").InstagramChannel;
  /**
   * Письмо покупателю сайта через 3 часа без оплаты (155, пара v3 webReminders):
   * чем писать магазину; null — этому магазину не пишем (почта платформы не
   * настроена, оформление на сайте выключено). Не задано — писем нет.
   */
  webMail?: (botId: string) => Promise<import("./web-remind").WebRemindShop | null>;
  /** Отправка вебхука в CRM продавца (128, crm_integration); не задана — события ждут в очереди. */
  crm?: import("./crm-send").CrmTools;
  budgetMs?: number;
  now?: () => number;
};

const LANGS = ["ru", "kk", "en", "uz"] as const;
const langOf = (v: unknown): SellerLang => LANGS.find((l) => l === v) ?? "ru";

/** Запомнить угаданный аккаунт Zernio у покупателя: дальше пишем сразу через него. */
function rememberAccount(db: V4Db, botId: string) {
  return (channel: "instagram" | "whatsapp", externalId: string, accountId: string) =>
    db.call("remember_conversation", {
      p_bot_id: botId,
      p_channel: channel,
      p_external_id: externalId,
      p_conversation_id: "",
      p_account_id: accountId,
    });
}

function senderOf(shop: V4Shop, deps: V4CronDeps) {
  return v4BuyerSender({
    telegram: shop.telegram,
    zernioAccount: shop.zernio,
    ...(shop.zernioAll ? { zernioAccounts: shop.zernioAll } : {}),
    remember: rememberAccount(deps.db, shop.botId),
    sendInbox: deps.sendInbox,
  });
}

/**
 * Отправитель карточки паузы: Telegram — ботом магазина, Instagram и WhatsApp —
 * через Zernio в переписку покупателя (её аккаунт, иначе единственный аккаунт
 * магазина на площадке). Магазины грузятся один раз и только если пауза подошла.
 */
export function waitPoster(deps: Pick<V4CronDeps, "shops" | "sendInbox" | "db">): WaitPost {
  let loaded: Promise<Map<string, V4Shop>> | null = null;
  const shopOf = async (botId: string) => {
    loaded ??= deps.shops().then((list) => new Map(list.map((s) => [s.botId, s])));
    return (await loaded).get(botId);
  };
  return async ({ botId, channel, chatId, address, card }) => {
    const shop = await shopOf(botId);
    if (!shop) return "failed";
    if (channel === "telegram") {
      if (!shop.telegram) return "failed";
      return (await postTelegramCard(shop.telegram, { ...card, chatId })).outcome;
    }
    const conversationId = address.conversationId;
    const pick = accountsFor(address.accountId, shop.zernio[channel], shop.zernioAll?.[channel]);
    if (!pick.ids.length || !conversationId) return "failed";
    const done = await sendThroughAccounts(
      pick,
      async (accountId) => {
        // Ответ Zernio нужен, чтобы отличить «не тот аккаунт» от прочих отказов.
        let raw: SendResult | null = null;
        const inner = deps.sendInbox ?? sendInboxMessage;
        const r = await postZernioCard(
          { conversationId, accountId, channel },
          card,
          async (...args) => (raw = await inner(...args)),
        );
        return { result: r, raw };
      },
      (accountId) => rememberAccount(deps.db, botId)(channel, chatId, accountId),
    );
    return done?.outcome ?? "failed";
  };
}

export async function runV4Cron(
  job: V4CronJob,
  deps: V4CronDeps,
): Promise<Record<string, unknown>> {
  if (!deps.botIds.length) return { shops: 0 };
  const base = deps.appUrl.replace(/\/+$/, "");
  if (job === "tick") {
    const r = await tick(deps.db);
    // Сверка кошелька ИИ с книгой: расхождение — дело оператору, одно в сутки.
    let walletDrift = 0;
    for (const botId of deps.botIds) {
      const d = (await deps.db.call("ai_wallet_check", { p_bot_id: botId }))[0]?.ai_wallet_check;
      if (d === undefined) throw serverFailure("v4.ai_wallet_check: пустой ответ");
      if (Number(d) !== 0) walletDrift++;
    }
    let reminded = 0;
    let waitlist = 0;
    let studentsNudged = 0;
    let lessonsOpened = 0;
    let livesReminded = 0;
    const on = deps.moduleOn ?? (() => true);
    for (const botId of deps.botIds) {
      const n = (await deps.db.call("remind_physical", { p_bot_id: botId }))[0]?.remind_physical;
      if (n === undefined) throw serverFailure("v4.remind_physical: пустой ответ");
      reminded += Number(n);
      if (on(botId, "waitlist")) {
        const w = (await deps.db.call("ping_waitlist", { p_bot_id: botId }))[0]?.ping_waitlist;
        if (w === undefined) throw serverFailure("v4.ping_waitlist: пустой ответ");
        waitlist += Number(w);
      }
      if (!on(botId, "courses")) continue;
      // «Ученик пропал 5 дней» (063): одно напоминание за перерыв, куратору — в сводку.
      const st = (
        await deps.db.call("nudge_idle_students", {
          p_bot_id: botId,
          ...(deps.now ? { p_now: new Date(deps.now()).toISOString() } : {}),
        })
      )[0]?.nudge_idle_students;
      if (st === undefined) throw serverFailure("v4.nudge_idle_students: пустой ответ");
      studentsNudged += Number(st);
      // Потоки по расписанию (066): открылся урок — ученику одно уведомление.
      const lo = (
        await deps.db.call("notify_opened_lessons", {
          p_bot_id: botId,
          ...(deps.now ? { p_now: new Date(deps.now()).toISOString() } : {}),
        })
      )[0]?.notify_opened_lessons;
      if (lo === undefined) throw serverFailure("v4.notify_opened_lessons: пустой ответ");
      lessonsOpened += Number(lo);
      // Эфиры курса (157, пара v3 course-lives): за сутки, за час, «запись готова».
      const lv = (
        await deps.db.call("remind_lives", {
          p_bot_id: botId,
          ...(deps.now ? { p_now: new Date(deps.now()).toISOString() } : {}),
        })
      )[0]?.remind_lives;
      if (lv === undefined) throw serverFailure("v4.remind_lives: пустой ответ");
      livesReminded += Number(lv);
    }
    let cartNudged = 0;
    const hours = deps.cartReminderHours
      ? await deps.cartReminderHours()
      : new Map<string, number>();
    for (const botId of deps.botIds) {
      const h = hours.get(botId);
      if (!h) continue;
      const r = await deps.db.call("nudge_offers", {
        p_bot_id: botId,
        p_after_hours: Math.max(1, Math.round(h)),
        ...(deps.now ? { p_now: new Date(deps.now()).toISOString() } : {}),
      });
      const k = r[0]?.nudge_offers;
      if (k === undefined) throw serverFailure("v4.nudge_offers: пустой ответ");
      cartNudged += Number(k);
    }
    // Товары-подписки (123, пара v3 fulfillment-reminder:subscriptions): днём по поясу
    // магазина — одно напоминание продлить на заказ и товар (dedupe в базе).
    let renewals = 0;
    for (const botId of deps.botIds) {
      if (!on(botId, "subscriptions")) continue;
      const q = (
        await deps.db.call("queue_renewals", {
          p_bot_id: botId,
          ...(deps.now ? { p_now: new Date(deps.now()).toISOString() } : {}),
        })
      )[0]?.queue_renewals;
      if (q === undefined) throw serverFailure("v4.queue_renewals: пустой ответ");
      renewals += Number(q);
    }
    // Просьба оценить (124, пара v3 fulfillment-reminder:reviewAsk): днём, через N дней
    // после выдачи — одна на заказ (dedupe в базе).
    let reviewAsks = 0;
    for (const botId of deps.botIds) {
      if (!on(botId, "review_request")) continue;
      const q = (
        await deps.db.call("queue_review_asks", {
          p_bot_id: botId,
          ...(deps.now ? { p_now: new Date(deps.now()).toISOString() } : {}),
        })
      )[0]?.queue_review_asks;
      if (q === undefined) throw serverFailure("v4.queue_review_asks: пустой ответ");
      reviewAsks += Number(q);
    }
    // Возвратные продажи (125, пара v3 fulfillment-reminder:winback): днём, до 50 за проход.
    let winback = 0;
    for (const botId of deps.botIds) {
      if (!on(botId, "winback")) continue;
      const q = (
        await deps.db.call("queue_winback", {
          p_bot_id: botId,
          ...(deps.now ? { p_now: new Date(deps.now()).toISOString() } : {}),
        })
      )[0]?.queue_winback;
      if (q === undefined) throw serverFailure("v4.queue_winback: пустой ответ");
      winback += Number(q);
    }
    // День рождения (143, пара v3 fulfillment-reminder:birthdays): днём, раз в год, до 50 за проход.
    let birthdays = 0;
    for (const botId of deps.botIds) {
      if (!on(botId, "funnel")) continue;
      const q = (
        await deps.db.call("queue_birthdays", {
          p_bot_id: botId,
          ...(deps.now ? { p_now: new Date(deps.now()).toISOString() } : {}),
        })
      )[0]?.queue_birthdays;
      if (q === undefined) throw serverFailure("v4.queue_birthdays: пустой ответ");
      birthdays += Number(q);
    }
    // Обращения без ответа (127, пара v3 broadcast:overdueTickets): одно напоминание продавцу на отрезок ожидания.
    let ticketsOverdue = 0;
    for (const botId of deps.botIds) {
      if (!on(botId, "helpdesk")) continue;
      const q = (
        await deps.db.call("queue_ticket_overdue", {
          p_bot_id: botId,
          ...(deps.now ? { p_now: new Date(deps.now()).toISOString() } : {}),
        })
      )[0]?.queue_ticket_overdue;
      if (q === undefined) throw serverFailure("v4.queue_ticket_overdue: пустой ответ");
      ticketsOverdue += Number(q);
    }
    // Сторож (133): раз в час на магазин — проба каталога и сигналы книги; плохо — дело оператору.
    let watched = 0;
    let watchFailing = 0;
    {
      const { watchShop } = await import("./watchdog");
      for (const botId of deps.botIds) {
        const w = await watchShop(deps.db, botId, deps.now ? new Date(deps.now()) : undefined);
        if (!w) continue;
        watched++;
        if (!w.ok) watchFailing++;
      }
    }
    // Ограниченные предложения (132): модуль выключили — действующие акции останавливаются.
    let offersStopped = 0;
    for (const botId of deps.botIds) {
      if (on(botId, "limited_offers")) continue;
      const q = (await deps.db.call("stop_limited_offers", { p_bot_id: botId }))[0]
        ?.stop_limited_offers;
      if (q === undefined) throw serverFailure("v4.stop_limited_offers: пустой ответ");
      offersStopped += Number(q);
    }
    // Похожие материалы (145, пара v3 fulfillment-reminder:similar): днём, раз на заказ, до 50 за проход.
    let similar = 0;
    for (const botId of deps.botIds) {
      if (!on(botId, "winback")) continue;
      const q = (
        await deps.db.call("queue_similar", {
          p_bot_id: botId,
          ...(deps.now ? { p_now: new Date(deps.now()).toISOString() } : {}),
        })
      )[0]?.queue_similar;
      if (q === undefined) throw serverFailure("v4.queue_similar: пустой ответ");
      similar += Number(q);
    }
    // «Акция кончается завтра» (144, пара v3 fulfillment-reminder:saleEnding): тем, кого звали.
    let offerReminders = 0;
    for (const botId of deps.botIds) {
      if (!on(botId, "limited_offers")) continue;
      const q = (
        await deps.db.call("queue_offer_reminders", {
          p_bot_id: botId,
          ...(deps.now ? { p_now: new Date(deps.now()).toISOString() } : {}),
        })
      )[0]?.queue_offer_reminders;
      if (q === undefined) throw serverFailure("v4.queue_offer_reminders: пустой ответ");
      offerReminders += Number(q);
    }
    // События заказов в CRM продавца (128, пара v3 outbox crm_webhook): до 10 на магазин за проход.
    let crmSent = 0;
    let crmFailed = 0;
    if (deps.crm) {
      const { sendCrmEvents } = await import("./crm-send");
      const clock = deps.now ?? Date.now;
      const deadline = clock() + Math.min(40_000, (deps.budgetMs ?? 80_000) / 2);
      for (const botId of deps.botIds) {
        if (!on(botId, "crm_integration")) continue;
        const c = await sendCrmEvents(deps.db, botId, deps.crm, { deadline, now: clock });
        crmSent += c.sent;
        crmFailed += c.failed;
      }
    }
    // Заказ с сайта без оплаты 3 часа (155): одно письмо на заказ, общий срок прохода.
    let webMailed = 0;
    let webMailFailed = 0;
    if (deps.webMail) {
      const { remindV4WebOrders } = await import("./web-remind");
      const clock = deps.now ?? Date.now;
      const deadline = clock() + Math.min(30_000, (deps.budgetMs ?? 80_000) / 3);
      for (const botId of deps.botIds) {
        if (clock() > deadline) break;
        const shop = await deps.webMail(botId);
        if (!shop) continue;
        const m = await remindV4WebOrders(deps.db, botId, shop, {
          now: new Date(clock()),
          deadline,
          clock,
        });
        webMailed += m.sent;
        webMailFailed += m.failed;
      }
    }
    const waits = await runDueWaits(
      deps.db,
      deps.botIds.filter((b) => on(b, "funnel")),
      new Date(deps.now ? deps.now() : Date.now()),
      waitPoster(deps),
    );
    // Розыгрыши по сроку (пара крона v3 `giveaways`).
    const giveaways = deps.giveawayStaff
      ? await runDueGiveaways(
          deps.db,
          deps.botIds.filter((b) => on(b, "giveaways")),
          new Date(deps.now ? deps.now() : Date.now()),
          deps.giveawayStaff,
        )
      : { drawn: 0, failed: 0 };
    return {
      shops: deps.botIds.length,
      ...r,
      giveawaysDrawn: giveaways.drawn,
      giveawaysFailed: giveaways.failed,
      walletDrift,
      reminded,
      waitlist,
      studentsNudged,
      lessonsOpened,
      livesReminded,
      cartNudged,
      renewals,
      reviewAsks,
      winback,
      birthdays,
      offerReminders,
      similar,
      ticketsOverdue,
      offersStopped,
      watched,
      watchFailing,
      crmSent,
      crmFailed,
      webMailed,
      webMailFailed,
      funnelWaits: waits.sent,
      funnelWaitsUnknown: waits.unknown,
      funnelWaitsFailed: waits.failed,
      funnelWaitsWindow: waits.window,
    };
  }

  const shops = new Map((await deps.shops()).map((s) => [s.botId, s]));
  if (job === "vip-count") {
    // Раз в сутки: людей в VIP-группе по Telegram (#230). Сбой Telegram — прошлое значение.
    const { refreshVipCount } = await import("../channels/vip");
    const { vipSummary } = await import("../core/platform");
    let counted = 0;
    let missed = 0;
    const on = deps.moduleOn ?? (() => true);
    for (const shop of await deps.shops()) {
      if (!shop.telegram || !on(shop.botId, "vip")) continue;
      const vip = await vipSummary(deps.db, shop.botId);
      if (!vip) continue;
      const n = await refreshVipCount(deps.db, shop.telegram, {
        botId: shop.botId,
        chatId: vip.chatId,
      });
      if (n == null) missed++;
      else counted++;
    }
    return { shops: deps.botIds.length, counted, missed };
  }
  if (job === "inbox") {
    if (!deps.pollInbox) return { shops: deps.botIds.length, skipped: "no poller" };
    return { shops: deps.botIds.length, ...(await deps.pollInbox()) };
  }
  if (job === "comments") {
    // Comment-to-DM (006/008): ответ под комментарием и первое сообщение в Direct.
    // Магазин не в списке v4 или без аккаунта (ни у комментария, ни единственного
    // у магазина) — отправки нет («failed»), а не «могло дойти».
    const { runCommentSends } = await import("../channels/comments");
    const { zernioInstagram } = await import("../channels/zernio.server");
    const stats = await runCommentSends(
      deps.db,
      (botId, recorded) => {
        // Аккаунт комментария (108), иначе единственный аккаунт магазина (5.11).
        if (!shops.has(botId)) return null;
        const account = recorded ?? shops.get(botId)?.zernio.instagram;
        if (!account) return null;
        return deps.instagram ? deps.instagram(account) : zernioInstagram(account);
      },
      { ...(deps.now ? { now: () => new Date(deps.now!()) } : {}), budgetMs: deps.budgetMs },
    );
    return { shops: shops.size, ...stats };
  }
  if (job === "morning") {
    // Утренняя сводка продавцу (056): после 9:00 по поясу магазина, раз в день.
    const { runMorning } = await import("./morning");
    const report = await runMorning({
      db: deps.db,
      botIds: deps.botIds,
      target: (botId) => {
        const shop = shops.get(botId);
        return shop
          ? v4SellerTarget({
              telegram: shop.telegram,
              chatIds: shop.sellerChatIds,
              lang: shop.sellerLang,
            })
          : null;
      },
      panelUrl: `${base}/admin/v4-today`,
      budgetMs: deps.budgetMs,
      now: deps.now,
    });
    return { shops: shops.size, ...report };
  }
  if (job === "jobs") {
    const handler = (botId: string | null) => {
      const shop = botId ? shops.get(botId) : undefined;
      return deliverHandler({
        db: deps.db,
        // Магазина нет в списке v4 — сюда не попадём (фильтр в claim_jobs); на всякий
        // случай «не отправлено», а не «могло дойти».
        send: shop ? senderOf(shop, deps) : async () => "failed",
        cabinetUrl: (bot, token) => `${base}/c/${bot}/${token}`,
        outsideWindow: (to, accessId) => {
          const template = shop?.waTemplate ?? null;
          const account = to.accountId ?? shop?.zernio.whatsapp ?? null;
          const phone = whatsappPhone(to.externalId);
          const viaTemplate = deps.whatsappTemplate;
          if (!template || !account || !phone || !viaTemplate) return null;
          return (text) =>
            viaTemplate({
              accountId: account,
              phone,
              template,
              text,
              scope: `v4-deliver:${accessId}`,
            });
        },
        now: deps.now,
      });
    };
    const club = {
      db: deps.db,
      telegram: (botId: string) => shops.get(botId)?.telegram ?? null,
      clubTelegram: (botId: string) => shops.get(botId)?.clubTelegram ?? null,
      now: deps.now,
    };
    const report = await runJobs(
      deps.db,
      {
        deliver: (j, signal) => handler(j.botId)(j, signal),
        ...(deps.inbound ? { [ZERNIO_IN]: zernioHandler(deps.inbound) } : {}),
        ...(deps.telegramInbound ? { [TELEGRAM_IN]: telegramHandler(deps.telegramInbound) } : {}),
        [OFFER_CARD]: offerCardHandler(deps.db, waitPoster(deps), deps.now),
        [CLUB_INVITE]: clubInviteHandler(club),
        [CLUB_REMOVE]: clubRemoveHandler(club),
      },
      { botIds: deps.botIds, budgetMs: deps.budgetMs, now: deps.now },
    );
    return { shops: shops.size, ...report };
  }

  const resolve = async (n: QueuedNotification): Promise<NotifyTarget | null> => {
    const shop = shops.get(n.botId);
    if (!shop) return null;
    if (n.audience === "seller")
      return v4SellerTarget({
        telegram: shop.telegram,
        chatIds: shop.sellerChatIds,
        lang: shop.sellerLang,
      });
    if (n.audience === "operator") {
      const op = deps.operator;
      return op ? { lang: "ru", send: (text) => op(text) } : null;
    }
    const buyerId = typeof n.params.buyer_id === "string" ? n.params.buyer_id : null;
    if (!buyerId) return null;
    const addr = (
      await deps.db.call("buyer_address", { p_bot_id: n.botId, p_buyer_id: buyerId })
    )[0]?.buyer_address as Record<string, unknown> | null | undefined;
    if (!addr?.channel) return null;
    // Instagram и WhatsApp без шаблона пишут только в течение суток после сообщения
    // покупателя. Окно закрыто: WhatsApp — одобренным шаблоном продавца (7.6), иначе
    // не шлём вслепую — «некуда отправить», без повтора.
    if (addr.channel !== "telegram") {
      const win = await deps.db.call("chat_address", {
        p_bot_id: n.botId,
        p_channel: addr.channel,
        p_external_id: String(addr.external_id),
        ...(deps.now ? { p_now: new Date(deps.now()).toISOString() } : {}),
      });
      if (win[0]?.window_open !== true) {
        const template = addr.channel === "whatsapp" ? (shop.waTemplate ?? null) : null;
        const account = (addr.account_id as string | null) ?? shop.zernio.whatsapp;
        const phone = whatsappPhone(addr.external_id);
        const viaTemplate = deps.whatsappTemplate;
        if (template && account && phone && viaTemplate) {
          return {
            lang: langOf(addr.language),
            // Кнопки шаблон не несёт: у Meta они часть одобренного шаблона.
            send: (text) =>
              viaTemplate({
                accountId: account,
                phone,
                template,
                text,
                scope: `v4-notify:${n.id}`,
              }),
          };
        }
        // Продавцу одно дело на покупателя (7.6): «напишите ему сами». Пока оно
        // открыто, следующие напоминания тому же покупателю новых дел не заводят.
        const opened = await openCase(deps.db, {
          botId: n.botId,
          kind: "seller_request",
          dedupeKey: `window_closed:b${buyerId}`,
          by: "notify",
          buyerId,
          ...(n.orderId ? { orderId: n.orderId } : {}),
          detail: { reason: "window_closed", channel: addr.channel, notification: n.kind },
        });
        if (!opened.ok) throw serverFailure(`v4.open_case: ${opened.code}`);
        return null;
      }
    }
    const main = senderOf(shop, deps);
    // Клуб: участник мог писать только VIP-боту — основной точно не принят, шлём VIP-ботом.
    // VIP-бот в v4 не продаёт и на кнопки отвечает «перейдите в основной бот»:
    // без кнопок, со ссылкой в основной бот.
    const lang = langOf(addr.language);
    const club =
      addr.channel === "telegram" && n.kind.startsWith("club_") && shop.clubTelegram
        ? v4BuyerSender({ telegram: shop.clubTelegram, zernioAccount: {} })
        : null;
    const viaMain = (text: string) =>
      shop.mainBot && /^[A-Za-z0-9_]{5,32}$/.test(shop.mainBot)
        ? `${text}\n\n${NOTIFY_JOB_TEXTS.T.clubViaMain[lang].replace(
            "{link}",
            `https://t.me/${shop.mainBot}?start=src_vip`,
          )}`
        : text;
    const send: typeof main = club
      ? async (channel, to, text, signal, buttons, photoUrl) => {
          const first = await main(channel, to, text, signal, buttons, photoUrl);
          return first === "failed"
            ? club(channel, to, viaMain(text), signal, [], photoUrl)
            : first;
        }
      : main;
    return {
      lang,
      send: (text, signal, buttons, photoUrl) =>
        send(
          addr.channel as Exclude<DeliveryChannel, "email">,
          {
            externalId: String(addr.external_id),
            conversationId: (addr.conversation_id as string | null) ?? null,
            accountId: (addr.account_id as string | null) ?? null,
          },
          text,
          signal,
          buttons,
          photoUrl,
        ),
    };
  };
  const report = await runNotifications(
    {
      db: deps.db,
      resolve,
      panelUrl: () => `${base}/admin/v4-today`,
      imageUrl: (botId, path) => `${base}${imagePath(botId, path)}`,
      shopBase: (botId) => shops.get(botId)?.shopBase ?? null,
      botIds: deps.botIds,
      budgetMs: deps.budgetMs,
      now: deps.now,
    },
    job === "notify-now" ? "now" : "digest",
  );
  return { shops: shops.size, ...report };
}
