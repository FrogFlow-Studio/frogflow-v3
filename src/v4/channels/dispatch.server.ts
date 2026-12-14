import type { ModuleKey } from "@/core/modules/registry";
import { reportError } from "@/lib/errors";
import { readCapped } from "@/lib/read-capped";
import { telegramApi, type TelegramApi } from "@/channels/telegram/api";
import { serverFailure } from "@/lib/server-failure";
import { env } from "@/config/env";
import { serviceDb, tenantDb } from "@/core/db/client.server";
import { adminRecipients } from "@/core/notify/recipients";
import { storefrontBase } from "@/core/tenant/custom-domain";
import type { TenantContext } from "@/core/tenant/resolve.server";
import type { Tenant } from "@/core/tenant/types";
import { parkedAgentModel } from "../agent/model";
import { postgrestV4Db, V4_NOT_READY } from "../core/db";
import { adaptComment, zernioIntent } from "./adapt";
import { v4PayLinker } from "./pay-link.server";
import {
  preCheckoutOk,
  recordStarsPayment,
  staleText,
  STARS_KIND,
  type PreCheckoutQuery,
  type SuccessfulPayment,
} from "./stars";
import { sellerChatTurn, sellerOnce } from "./seller-chat";
import { sellerLessonTurn } from "./lesson-by-bot";
import { zernioInstagram } from "./zernio.server";
import { secondStepOf } from "./zernio-second-step";
import { sendOnce, type Outbound } from "./reply";
import type { ShopReferral } from "./shop-turn";
import {
  buttonShop,
  runShopHook,
  telegramShopEvent,
  liveMethods,
  v4ShopFacts,
  zernioAttachment,
  zernioAutomationEvent,
  zernioOutgoing,
  zernioSellerEvent,
  zernioShopEvent,
  type CardPost,
  type V4ShopFacts,
} from "./shop-hook";
import { handoverFacts, legalLinks } from "./shop-config.server";
import {
  postTelegramCard,
  postZernioCard,
  sendTelegramCard,
  sendTelegramCircle,
} from "./senders.server";
import { rememberCircle } from "../seller/media-rates";

/**
 * Ветка вебхука для магазина с served_by = v4. Модель припаркована: текст
 * не уходит в API. База — роль арендатора этого магазина. Схема v4 не
 * открыта — ошибка «не подключена», маршрут отвечает 503. Заявку v3 этот
 * файл не ставит. Отправка одна: unknown не повторяется.
 */

const SCHEMA = V4_NOT_READY;

function db(botId: string) {
  return postgrestV4Db(tenantDb(botId));
}

function walletDb() {
  return postgrestV4Db(serviceDb());
}

/**
 * Чаты продавца. Сбой чтения — сбой хода (Telegram повторит), а не «продавцов нет»:
 * иначе продавец стал бы покупателем и получил каталог в чате уведомлений.
 */
function sellerChats(ctx: TenantContext): Promise<string[]> {
  return adminRecipients(ctx);
}

/** Магазин карточки из настроек: оплаты и страны — схема v4, выдача, зоны и даты — настройки магазина. */
async function shopOf(ctx: TenantContext, tenant: Tenant, botId: string, telegram = false) {
  const { v4GatewayReady } = await import("./pay-link.server");
  const [v4, handover, legal] = await Promise.all([
    v4ShopFacts(db(botId), botId).then((f) =>
      liveMethods(
        withStars(f, telegram && tenant.modules.telegram_stars === true),
        v4GatewayReady(ctx),
      ),
    ),
    handoverFacts(ctx),
    legalLinks(ctx),
  ]);
  const shop = buttonShop(tenant, v4, handover);
  const shopName = typeof tenant?.name === "string" ? tenant.name.trim() : "";
  const named = { ...shop, ...(shopName ? { name: shopName } : {}) };
  return legal ? { ...named, legal } : named;
}

/**
 * Звёзды Telegram — способ без страны, только в чате Telegram и только с модулем
 * telegram_stars (114). Курс проверяет liveMethods: без курса кнопки нет.
 */
export function withStars(facts: V4ShopFacts, on: boolean): V4ShopFacts {
  if (!on || facts.methods.some((m) => m.kind === STARS_KIND)) return facts;
  return { ...facts, methods: [...facts.methods, { kind: STARS_KIND, country: null }] };
}

/** «Пригласи друга»: имя бота для ссылки и процент продавца (как v3, core/referrals). */
function referralOf(ctx: TenantContext, tenant: Tenant): ShopReferral {
  const botUsername = tenant.settings.telegram?.username;
  return {
    ...(botUsername ? { botUsername } : {}),
    percent: async () => {
      const { getSettingStrict } = await import("@/core/settings/settings");
      return Number(await getSettingStrict(ctx, "referral_discount_percent"));
    },
  };
}

function telegramSend(
  ctx: TenantContext,
): ((message: Outbound) => Promise<"sent" | "failed" | "unknown">) | null {
  let token = "";
  try {
    token = ctx.secrets.telegramToken();
  } catch {
    return null;
  }
  if (!token) return null;
  const api = telegramApi(token, env().TELEGRAM_API_BASE);
  return async (message) => sendTelegramCard(api, message);
}

export async function dispatchV4Telegram(botId: string, update: unknown, tenant: Tenant) {
  const id = (update as { update_id?: number }).update_id;
  if (id == null) return { kind: "ignore" as const };
  const { tenantContext } = await import("@/core/tenant/resolve.server");
  const ctx = tenantContext(tenant);
  const chats = await sellerChats(ctx);
  const send = telegramSend(ctx);
  const { downloadTelegramFile } = await import("@/channels/telegram/update/payments");
  let token = "";
  try {
    token = ctx.secrets.telegramToken();
  } catch {
    token = "";
  }
  const api = token ? telegramApi(token, env().TELEGRAM_API_BASE) : null;
  try {
    // Звёзды Telegram (114): проверка перед списанием и запись платежа — до чата
    // продавца и хода покупателя, это не реплика.
    const stars = await starsUpdate(ctx, botId, update, api);
    if (stars) return stars;
    // Вход в закрытый чат клуба (170): по чужой ссылке — исключить, продавцу сказать.
    const joined = (update as { chat_member?: unknown }).chat_member;
    if (joined) {
      await guardV4ClubJoin(tenant, joined, "main");
      return { kind: "silent" as const, reason: "club_join" };
    }
    const photoId = (update as { message?: { photo?: { file_id?: string }[] } }).message?.photo?.at(
      -1,
    )?.file_id;
    // Фото качается только после отметки апдейта (runShopHook → claimInbound):
    // повтор того же апдейта Telegram файл второй раз не тянет.
    const loadPhoto =
      photoId && api ? async () => (await downloadTelegramFile(api, photoId))?.bytes : undefined;
    // Продавец пишет боту из своего чата уведомлений: он не покупатель — ни каталога,
    // ни заказа, ни эха его текста. Ответ на уведомление о деле или «reply:<дело> текст»
    // уходит покупателю, иначе — помощнику или подсказка.
    const from = chatOf(update);
    const said = (update as { message?: { text?: string } }).message?.text?.trim() ?? "";
    // Проверка покупки (4.13): /buyer — чат продавца идёт ходом покупателя до /seller.
    let asBuyer = false;
    if (from && chats.includes(from)) {
      const { buyerMode, setBuyerMode } = await import("./shop-hook");
      const { SELLER_CHAT_TEXTS } = await import("./seller-chat");
      const mode = said === "/buyer" ? "on" : said === "/seller" ? "off" : null;
      if (mode) {
        const { getSettings } = await import("@/core/settings/settings");
        const st = await getSettings(ctx, ["admin_locale"]).catch(() => ({ admin_locale: "ru" }));
        const l = String(st.admin_locale ?? "ru") as keyof typeof SELLER_CHAT_TEXTS.buyerOn;
        const lang = l in SELLER_CHAT_TEXTS.buyerOn ? l : "ru";
        await sellerOnce(db(botId), botId, String(id), async () => {
          await setBuyerMode(db(botId), botId, from, mode === "on");
          if (send)
            await sendOnce(send, {
              chatId: from,
              text: SELLER_CHAT_TEXTS[mode === "on" ? "buyerOn" : "sellerOn"][lang],
              buttons: [],
            }).catch((e: unknown) => reportError(e, { where: "v4:seller-chat:send", botId }));
        });
        return { kind: "silent" as const, reason: "seller" };
      }
      asBuyer = await buyerMode(db(botId), botId, from);
    }
    if (from && chats.includes(from) && !asBuyer) {
      const { getSettings } = await import("@/core/settings/settings");
      const st = await getSettings(ctx, ["admin_locale"]).catch(() => ({ admin_locale: "ru" }));
      const u = update as {
        message?: {
          text?: string;
          caption?: string;
          chat?: { type?: string };
          video?: unknown;
          document?: { mime_type?: string };
          reply_to_message?: { text?: string; caption?: string };
        };
        callback_query?: { data?: string; message?: { text?: string } };
      };
      const repliedTo = u.message?.reply_to_message;
      // Кнопки «Да» / «Нет» под предложением помощника — тот же ответ словом.
      const tap = assistantTap(u.callback_query?.data);
      const text = tap ? tap.text : (u.message?.text ?? null);
      const lang = String(st.admin_locale ?? "ru");
      // Повтор того же апдейта — ни второй подсказки, ни второго вызова помощника (4.11).
      await sellerOnce(db(botId), botId, String(id), async () => {
        // Урок сообщением боту (172): ссылка с подписью в личке — урок в курс.
        if (tenant.modules.courses) {
          const lesson = await sellerLessonTurn(db(botId), {
            botId,
            lang,
            input: u.callback_query
              ? {
                  kind: "tap",
                  data: u.callback_query.data ?? "",
                  question: u.callback_query.message?.text ?? null,
                }
              : {
                  kind: "message",
                  text: u.message?.text ?? u.message?.caption ?? null,
                  private: u.message?.chat?.type === "private",
                  replied: Boolean(repliedTo),
                  video:
                    Boolean(u.message?.video) ||
                    Boolean(u.message?.document?.mime_type?.startsWith("video/")),
                },
          });
          if (lesson) {
            if (send)
              await sendOnce(send, { chatId: from, ...lesson }).catch((e: unknown) =>
                reportError(e, { where: "v4:seller-chat:send", botId }),
              );
            return;
          }
        }
        let confirm: number | null = null;
        const answer = await sellerChatTurn(db(botId), {
          botId,
          text,
          lang,
          shopName: typeof tenant?.name === "string" ? tenant.name : "",
          replyTo: repliedTo?.text ?? repliedTo?.caption ?? null,
          assistant: (asked) =>
            sellerAssistant({
              botId,
              text: asked,
              lang,
              chat: from,
              owner: sellerChatRole(update, tenant.ownerTelegramId) === "owner",
              modules: tenant.modules ?? {},
              ...(tap?.id !== undefined ? { proposalId: tap.id } : {}),
            }).then((r) => {
              confirm = r?.confirm ?? null;
              return r?.text ?? null;
            }),
        });
        // Обрыв отправки мог дойти: отметку апдейта не снимаем, только в журнал.
        if (send)
          await sendOnce(send, {
            chatId: from,
            text: answer,
            buttons: confirm !== null ? assistantButtons(lang, confirm) : [],
          }).catch((e: unknown) => reportError(e, { where: "v4:seller-chat:send", botId }));
      });
      return { kind: "silent" as const, reason: "seller" };
    }
    const event = telegramShopEvent(update as Parameters<typeof telegramShopEvent>[0]);
    // Чат продавца вернулся выше (sellerChatTurn): сюда приходят только покупатели (2.6).
    if (event && chatOf(update)) {
      const shopBase =
        tenant.modules.telegram_mini_app && tenant.modules.shop
          ? storefrontBase(tenant, ctx.appUrl)
          : undefined;
      await runShopHook(db(botId), {
        botId,
        event,
        shop: await shopOf(ctx, tenant, botId, true),
        ...(shopBase ? { shopBase } : {}),
        appUrl: ctx.appUrl,
        payLink: await v4PayLinker(ctx, event.chatId),
        ...(loadPhoto ? { loadPhoto } : {}),
        saveProof: savePaymentProof,
        ...(tenant.modules.referral ? { referral: referralOf(ctx, tenant) } : {}),
        ...(api
          ? {
              send: async (message: CardPost) => {
                const posted = await postTelegramCard(api, {
                  chatId: message.chatId,
                  text: message.text,
                  buttons: message.buttons,
                  ...(message.photoUrl ? { photoUrl: message.photoUrl } : {}),
                  ...(message.editMessageId ? { editMessageId: message.editMessageId } : {}),
                });
                // Кружок товара (139) — только под дошедшей карточкой.
                const note = message.videoNote;
                if (posted.outcome === "sent" && note)
                  await sendTelegramCircle(api, message.chatId, note, {
                    download: downloadCircle,
                    remember: (fileId) =>
                      rememberCircle(db(botId), {
                        botId,
                        productId: note.productId,
                        path: note.path,
                        fileId,
                      }),
                  }).catch((e: unknown) => reportError(e, { where: "v4:circle", botId }));
                return posted;
              },
            }
          : {}),
      });
      return { kind: "silent" as const, reason: "shop" };
    }
    // Всё остальное (служебные апдейты, стикеры, файлы без текста) — не ход покупателя.
    // Второго обработчика «на потом, когда включат модель» нет (разбор 4.3, 4.7):
    // модель войдёт в тот же ход магазина, а не в обходной путь.
    return { kind: "ignore" as const };
  } catch (e) {
    if (e instanceof Error && SCHEMA.test(e.message))
      throw new Error("v4 not connected", { cause: e });
    throw e;
  }
}

/**
 * Помощник продавца в его чате уведомлений (2А). Владелец (его Telegram) — роль
 * владельца, другой чат уведомлений — менеджер. Пока живая модель на стоянке,
 * помощник не отвечает и продавец видит прежнюю подсказку.
 */
async function sellerAssistant(a: {
  botId: string;
  text: string;
  lang: string;
  chat: string;
  owner: boolean;
  modules: Partial<Record<ModuleKey, boolean>>;
  proposalId?: number;
}): Promise<{ text: string; confirm: number | null } | null> {
  const { runAssistant } = await import("../assistant/run");
  const { shopMarkupBp } = await import("./adapt");
  const r = await runAssistant({
    db: db(a.botId),
    walletDb: walletDb(),
    model: parkedAgentModel,
    markupBp: () => shopMarkupBp(db(a.botId), a.botId),
    botId: a.botId,
    actor: `tg:${a.chat}`,
    role: a.owner ? "owner" : "manager",
    channel: "telegram",
    text: a.text,
    lang: (["ru", "kk", "en", "uz"] as const).find((l) => l === a.lang) ?? "ru",
    modules: a.modules,
    ...(a.proposalId !== undefined ? { proposalId: a.proposalId } : {}),
  });
  if (r.kind === "parked" || r.kind === "no_access") return null;
  // Номер предложения — в кнопку (098, 21.8); 0 — предложение без номера (старый ответ базы).
  return { text: r.text, confirm: r.kind === "reply" && r.confirm ? (r.confirm.id ?? 0) : null };
}

/** Файл кружка из хранилища фото товаров (ключ под префиксом магазина). */
async function downloadCircle(path: string): Promise<Blob | null> {
  const { data, error } = await serviceDb().storage.from("product-images").download(path);
  if (error) {
    console.error(`[v4:circle] файл не прочитан: ${error.message}`);
    return null;
  }
  return data;
}

/** Чек в общий бакет payment-proofs. Повтор того же файла перезаписывает ключ, не плодит второй. */
async function savePaymentProof(path: string, bytes: Uint8Array): Promise<void> {
  const up = await serviceDb()
    .storage.from("payment-proofs")
    .upload(path, bytes, { contentType: "application/octet-stream", upsert: true });
  if (up.error) throw serverFailure(up.error.message);
}

const ASSISTANT_YES = "v4a:yes";
const ASSISTANT_NO = "v4a:no";
const YES_NO: Record<string, [string, string]> = {
  ru: ["Да", "Нет"],
  kk: ["Иә", "Жоқ"],
  en: ["Yes", "No"],
  uz: ["Ha", "Yo'q"],
};

/** Кнопки под предложением помощника несут его номер: старая кнопка не решит новое (21.8). */
export function assistantButtons(lang: string, id: number) {
  const [yes, no] = YES_NO[lang] ?? YES_NO.ru!;
  const tail = id > 0 ? `:${id}` : "";
  return [
    { label: yes, data: `${ASSISTANT_YES}${tail}` },
    { label: no, data: `${ASSISTANT_NO}${tail}` },
  ];
}

/** Нажатие «Да»/«Нет» помощника: слово и номер предложения (если кнопка его несёт). */
export function assistantTap(data: string | undefined): { text: string; id?: number } | null {
  const m = /^v4a:(yes|no)(?::(\d{1,15}))?$/.exec(data ?? "");
  if (!m) return null;
  return { text: m[1]!, ...(m[2] ? { id: Number(m[2]) } : {}) };
}

/**
 * Роль в чате уведомлений (21.9): владелец — тот, кто пишет или жмёт кнопку
 * со своего Telegram, а не сам чат. В группе уведомлений id чата — группа:
 * владелец там — владелец, другие участники — менеджеры.
 */
export function sellerChatRole(
  update: unknown,
  ownerTelegramId: string | number | null | undefined,
): "owner" | "manager" {
  const u = update as {
    message?: { from?: { id?: number | string } };
    callback_query?: { from?: { id?: number | string } };
  };
  const sender = u.callback_query?.from?.id ?? u.message?.from?.id;
  const owner = ownerTelegramId == null ? "" : String(ownerTelegramId).trim();
  return owner !== "" && sender != null && String(sender) === owner ? "owner" : "manager";
}

/**
 * pre_checkout_query — ответ Telegram за 10 секунд: можно ли списать звёзды.
 * successful_payment — запись в книгу; выдачу и «оплачено» дальше ведёт база,
 * как после шлюза. Не про звёзды — null, апдейт идёт обычным путём.
 */
async function starsUpdate(
  ctx: TenantContext,
  botId: string,
  update: unknown,
  api: ReturnType<typeof telegramApi> | null,
): Promise<{ kind: "silent"; reason: "stars" } | null> {
  const u = update as {
    pre_checkout_query?: PreCheckoutQuery;
    message?: { from?: { id?: number }; successful_payment?: SuccessfulPayment };
  };
  if (u.pre_checkout_query) {
    const q = u.pre_checkout_query;
    const { v4StarsFor } = await import("./pay-link.server");
    let ok = false;
    try {
      ok = await preCheckoutOk(db(botId), botId, q, v4StarsFor(ctx));
    } catch (e) {
      // Сбой чтения — отказ: списать звёзды по заказу, который не прочитали, нельзя.
      await reportError(e, { where: "v4:stars:pre-checkout", botId });
    }
    if (api)
      await api.call(
        "answerPreCheckoutQuery",
        ok
          ? { pre_checkout_query_id: q.id, ok: true }
          : {
              pre_checkout_query_id: q.id,
              ok: false,
              error_message: staleText(q.from?.language_code),
            },
      );
    return { kind: "silent", reason: "stars" };
  }
  const pay = u.message?.successful_payment;
  if (pay) {
    await recordStarsPayment(db(botId), botId, u.message?.from?.id, pay);
    return { kind: "silent", reason: "stars" };
  }
  return null;
}

function chatOf(update: unknown): string | null {
  const u = update as {
    message?: { chat?: { id?: number | string } };
    callback_query?: { message?: { chat?: { id?: number | string } } };
  };
  const id = u.callback_query?.message?.chat?.id ?? u.message?.chat?.id;
  return id == null ? null : String(id);
}

/** Фото чека из Direct/WhatsApp: ссылка Zernio, тайм-аут 15 с, картинка не больше 10 МБ. Сбой — пустое фото (ход промолчит). */
export async function fetchPhoto(url: string): Promise<Uint8Array | undefined> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return undefined;
    // Только картинка: страница ошибки или файл другого вида чеком не становится.
    const type = (res.headers.get("content-type") ?? "").toLowerCase();
    if (type && !type.startsWith("image/")) {
      await res.body?.cancel().catch(() => undefined);
      return undefined;
    }
    // Размер — по Content-Length и по счётчику при чтении (без длины тоже): большое
    // фото не ложится в память целиком (разбор 06.12, 5.3).
    const buf = await readCapped(res, 10 * 1024 * 1024);
    return buf && buf.byteLength > 0 ? buf : undefined;
  } catch {
    return undefined;
  }
}

export async function dispatchV4Zernio(botId: string, payload: unknown, tenant: Tenant) {
  const body = payload as Parameters<typeof zernioIntent>[0] & {
    message?: { conversationId?: string; text?: string };
    account?: { accountId?: string; id?: string };
  };
  // Продавец ответил руками: бот этого покупателя на время замолкает (ничего не шлёт).
  // Остальное исходящее (наши ответы, сценарии Zernio) пропускаем.
  if (zernioOutgoing(body)) {
    // Сообщение правила Zernio по комментарию — запоминаем правило («+» получит
    // его вторую ступень); ответ продавца руками — бот замолкает.
    const seller = zernioAutomationEvent(body) ?? zernioSellerEvent(body);
    if (!seller) return { kind: "ignore" as const };
    if (tenant.id !== botId) throw new Error("v4 not connected");
    const { tenantContext } = await import("@/core/tenant/resolve.server");
    const ctx = tenantContext(tenant);
    try {
      await runShopHook(db(botId), {
        botId,
        event: seller,
        shop: await shopOf(ctx, tenant, botId),
      });
    } catch (e) {
      if (e instanceof Error && SCHEMA.test(e.message))
        throw new Error("v4 not connected", { cause: e });
      throw e;
    }
    return { kind: "silent" as const, reason: "seller" };
  }
  const intent = zernioIntent(body);
  if (intent.type === "ignore") return { kind: "ignore" as const };
  const claimId =
    body.id ??
    (intent.type === "comment"
      ? `comment:${intent.externalId}`
      : `${intent.type}:${intent.externalId}`);
  if (tenant.id !== botId) throw new Error("v4 not connected");
  const shopEvent = zernioShopEvent(body);
  try {
    if (shopEvent) {
      const { tenantContext } = await import("@/core/tenant/resolve.server");
      const ctx = tenantContext(tenant);
      const conversationId = body.message?.conversationId;
      const accountId = body.account?.accountId || body.account?.id;
      const att = zernioAttachment(
        (body.message as { attachments?: Parameters<typeof zernioAttachment>[0] } | undefined)
          ?.attachments,
      );
      const photoUrl = att?.kind === "photo" ? att.url : null;
      await runShopHook(db(botId), {
        botId,
        event: shopEvent,
        shop: await shopOf(ctx, tenant, botId),
        appUrl: ctx.appUrl,
        payLink: await v4PayLinker(ctx),
        conversation: { conversationId: conversationId ?? null, accountId: accountId ?? null },
        ...(photoUrl ? { loadPhoto: () => fetchPhoto(photoUrl) } : {}),
        saveProof: savePaymentProof,
        ...(shopEvent.channel === "instagram" && accountId
          ? { direct: zernioInstagram(accountId) }
          : {}),
        ...(shopEvent.channel === "instagram"
          ? {
              secondStep: async (automationId: string) => {
                const { getAutomationsMeta } = await import("@/channels/zernio/automations.server");
                return secondStepOf((await getAutomationsMeta(ctx))[automationId]);
              },
            }
          : {}),
        ...(conversationId && accountId
          ? {
              send: (message: CardPost) =>
                postZernioCard(
                  {
                    conversationId,
                    accountId,
                    channel: shopEvent.channel === "whatsapp" ? "whatsapp" : "instagram",
                  },
                  message,
                ),
            }
          : {}),
      });
      return { kind: "silent" as const, reason: "shop" };
    }
    // Сообщение покупателя забрал ход магазина выше (zernioShopEvent): сюда доходит
    // только комментарий Instagram. Обходного ответа в Direct больше нет (разбор 5.5):
    // карточка уходит одним отправителем — postZernioCard.
    if (intent.type !== "comment") return { kind: "ignore" as const };
    const result = await adaptComment(db(botId), {
      botId,
      claimId,
      externalId: intent.externalId,
      postId: intent.postId,
      commenterId: intent.commenterId,
      text: intent.text,
      commentedAt: new Date(),
      accountId: body.account?.accountId || body.account?.id || null,
    });
    return result;
  } catch (e) {
    if (e instanceof Error && SCHEMA.test(e.message))
      throw new Error("v4 not connected", { cause: e });
    throw e;
  }
}

/**
 * Вебхук Zernio для магазина v4: поставить событие в очередь и вернуть ход для фона.
 * null — повтор доставки или событие без id (делать нечего). Схема v4 не открыта —
 * «v4 not connected» (вебхук ответит 503, Zernio повторит).
 */
export async function queueV4Zernio(
  tenant: Tenant,
  payload: unknown,
): Promise<{ run: () => Promise<void> } | null> {
  const { enqueueZernio, drainZernio } = await import("./zernio-queue");
  const jobs = walletDb();
  let fresh: boolean | null;
  try {
    fresh = await enqueueZernio(jobs, tenant.id, payload);
  } catch (e) {
    if (e instanceof Error && SCHEMA.test(e.message))
      throw new Error("v4 not connected", { cause: e });
    throw e;
  }
  if (!fresh) return null;
  return {
    run: async () => {
      await drainZernio(jobs, tenant.id, (botId, p) => dispatchV4Zernio(botId, p, tenant));
    },
  };
}

/**
 * Вебхук Telegram для магазина v4: поставить апдейт в очередь и вернуть ход для фона
 * (разбор 4.6). null — повтор доставки или апдейт без update_id (делать нечего: ход
 * без update_id и раньше молчал). Схема v4 не открыта — «v4 not connected» (вебхук
 * ответит 503).
 */
/**
 * Вход в чат клуба (170): решает и исключает основной бот и VIP-бот магазина —
 * первым тот, кто получил обновление; второй — если первый точно не смог
 * (не админ чата, club-chat.ts).
 */
export async function guardV4ClubJoin(tenant: Tenant, joined: unknown, via: "main" | "vip") {
  const { tenantContext } = await import("@/core/tenant/resolve.server");
  const ctx = tenantContext(tenant);
  const bot = (token: () => string): TelegramApi | null => {
    try {
      return telegramApi(token(), env().TELEGRAM_API_BASE);
    } catch {
      return null;
    }
  };
  const main = bot(() => ctx.secrets.telegramToken());
  const vip =
    tenant.modules.vip && tenant.settings.vip?.token_enc ? bot(() => ctx.secrets.vipToken()) : null;
  const bots = (via === "vip" ? [vip, main] : [main, vip]).filter(
    (b): b is TelegramApi => b !== null,
  );
  const { guardClubJoin } = await import("../jobs/club-join");
  return guardClubJoin({ db: walletDb(), botId: tenant.id, bots }, joined as never);
}

export async function queueV4Telegram(
  tenant: Tenant,
  update: unknown,
): Promise<{ run: () => Promise<void> } | null> {
  const { enqueueTelegram, drainTelegram } = await import("./telegram-queue");
  const jobs = walletDb();
  let fresh: boolean | null;
  try {
    fresh = await enqueueTelegram(jobs, tenant.id, update);
  } catch (e) {
    if (e instanceof Error && SCHEMA.test(e.message))
      throw new Error("v4 not connected", { cause: e });
    throw e;
  }
  if (!fresh) return null;
  return {
    run: async () => {
      await drainTelegram(jobs, tenant.id, (botId, u) => dispatchV4Telegram(botId, u, tenant));
    },
  };
}
