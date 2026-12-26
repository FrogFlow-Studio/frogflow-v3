import { utcOffset } from "@/core/builder/engine/clock";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { sellerLocale } from "@/core/catalog/low-stock";
import { isBlocked } from "@/core/customers/customers";
import { adminRecipients, shopAdminIds } from "@/core/notify/recipients";
import { createEngine, type Inbound } from "@/core/builder/engine";
import { SYSTEM } from "@/core/builder/engine/i18n";
import { money } from "@/core/builder/engine/money";
import { OWNER } from "@/core/builder/engine/owner-texts";
import { loadSpec } from "@/core/builder/live.server";
import type { Lang } from "@/core/builder/spec";
import { builderStore } from "@/core/builder/store.server";
import { reportError } from "@/lib/errors";
import { rejectedForSure, type TelegramApi } from "../api";
import { escapeHtml } from "../copy";
import { notifyAdminsHtml } from "../notify";
import { DEFAULT_PAUSED } from "../update/bot";
import type { TelegramMessage, TelegramUpdate } from "../types";
import { builderOutbox, TelegramSendError } from "./outbox";
import { clientOf, parseBuilderUpdate, type PreCheckout } from "./update";

/** Сколько секунд минутный крон тратит на задачи одного бота; остальные — в следующий раз. */
const JOBS_BUDGET_MS = 20_000;

/** Язык записок продавцу. Сбой чтения настройки не должен остановить оплату или ответ. */
const ownerLang = (ctx: TenantContext) =>
  sellerLocale(ctx).catch(() => ctx.tenant.settings.default_locale ?? "ru");

async function engineFor(ctx: TenantContext, api: TelegramApi, version: number) {
  const lang = await ownerLang(ctx);
  const outbox = builderOutbox({
    api,
    files: (await import("./files.server")).ownFiles(ctx),
    notify: (html, o) => notifyAdminsHtml(ctx, html, o),
    replyHint: OWNER[lang].replyHint,
    forward: async (chat, messageId) => {
      // Без звука: сразу следом идёт сама записка, она и подчиняется тихим часам.
      for (const to of await adminRecipients(ctx))
        await api.call("copyMessage", {
          chat_id: to,
          from_chat_id: chat,
          message_id: messageId,
          disable_notification: true,
        });
    },
  });
  return createEngine({
    spec: await loadSpec(ctx, version),
    store: builderStore(ctx),
    outbox,
    ownerLang: lang,
    utcOffset: utcOffset(ctx.timezone),
    appBase: `${(await import("@/config/env")).env().APP_URL}/app/${ctx.tenant.id}`,
    ...(ctx.tenant.settings.telegram?.username
      ? { botUsername: ctx.tenant.settings.telegram.username.replace(/^@/, "") }
      : {}),
    onSendError: (e) => {
      // Клиент остановил бота — это не поломка.
      if (e instanceof TelegramSendError && e.result.error_code === 403) return;
      return reportError(e, { where: "builder.send", botId: ctx.tenant.id });
    },
  });
}

/** Обновление для бота из конструктора «Свой бот». Ошибки ловит handleTelegramUpdate. */
export async function handleBuilderUpdate(
  ctx: TenantContext,
  api: TelegramApi,
  update: TelegramUpdate,
  version: number,
): Promise<void> {
  if (update.message && (await sellerReply(ctx, api, update.message, version))) return;
  const parsed = parseBuilderUpdate(update);
  if (!parsed) return;
  const active = ctx.tenant.status === "active";

  if (parsed.type === "pre_checkout") return preCheckout(ctx, api, version, parsed.query);

  if (parsed.type === "group_command") {
    // Приостановленный бот и заблокированный участник в группе молчат.
    if (!active || (await isBlocked(ctx, parsed.from))) return;
    const { groupReply } = await import("./group");
    const payload = groupReply({ ...parsed, username: ctx.tenant.settings.telegram?.username });
    if (payload) await api.call("sendMessage", payload);
    return;
  }

  if (parsed.type === "owner") {
    const answer = (text?: string) =>
      api.call("answerCallbackQuery", {
        callback_query_id: parsed.callbackQueryId,
        ...(text ? { text: text.slice(0, 200), show_alert: true } : {}),
      });
    if (!(await shopAdminIds(ctx)).includes(String(parsed.from))) return void (await answer("⛔"));
    // «Деньги пришли» работает и у приостановленного бота: клиент уже заплатил.
    let text: string | null;
    try {
      const engine = await engineFor(ctx, api, version);
      text = await engine.ownerAction(parsed.data, String(parsed.from));
    } catch (e) {
      await answer(OWNER[await ownerLang(ctx)].tryAgain);
      throw e;
    }
    await answer(text ?? undefined);
    return;
  }

  const { inbound, from, callbackQueryId } = parsed;
  if (callbackQueryId)
    // Сразу, иначе у клиента крутятся часики, пока бот думает.
    await api.call("answerCallbackQuery", { callback_query_id: callbackQueryId });

  if (inbound.kind === "payment") return payment(ctx, api, version, inbound);

  if (update.message && (update.message.photo || update.message.document)) {
    // Чек владельца по счёту за FrogFlow: тот же путь, что у магазинного бота.
    const { ownerInvoiceProof } = await import("../update/payments");
    if (await ownerInvoiceProof(ctx, api, update.message)) return;
  }
  if (await isBlocked(ctx, from)) return;
  // /scan от администратора магазина — сканер билетов на входе. Клиенту /scan уходит в движок.
  if (
    inbound.kind === "command" &&
    inbound.command === "scan" &&
    (await sendScanner(ctx, api, inbound.chatId, from))
  )
    return;
  // Сообщить об уже сделанном переводе можно и у приостановленного бота.
  if (!active && !(inbound.kind === "callback" && inbound.data.startsWith("k:"))) {
    await api.call("sendMessage", {
      chat_id: inbound.chatId,
      text: ctx.tenant.pausedMessage?.trim() || DEFAULT_PAUSED,
    });
    return;
  }
  const engine = await engineFor(ctx, api, version);
  const r = await engine.process(inbound);
  if (r.status === "conflict") throw new Error("Конструктор: разговор всё время занят");
}

/**
 * Продавец ответил свайпом на записку о клиенте: ответ (текст, фото, голос) уходит клиенту
 * копией, а дальше клиент пишет продавцу, пока один из них не вернёт бота. true — это был
 * ответ клиенту.
 */
async function sellerReply(
  ctx: TenantContext,
  api: TelegramApi,
  msg: TelegramMessage,
  version: number,
): Promise<boolean> {
  const note = msg.reply_to_message;
  const chat = note?.from?.is_bot ? clientOf(note.text ?? note.caption) : undefined;
  if (!chat || !msg.from || msg.message_id === undefined) return false;
  if (!(await shopAdminIds(ctx)).includes(String(msg.from.id))) return false;
  const texts = OWNER[await ownerLang(ctx)];
  const tell = (text: string) => api.call("sendMessage", { chat_id: msg.chat.id, text });
  // Номер из записки сверяем со своими клиентами: бот пишет только тем, кто уже писал ему.
  if (!(await builderStore(ctx).getConversation(chat))) return (await tell(texts.noClient), true);
  // Сначала разговор переходит к человеку: ответ клиента не должен попасть в прежний вопрос бота.
  const engine = await engineFor(ctx, api, version);
  const r = await engine.process({ kind: "seller_reply", chatId: chat });
  if (r.status === "conflict") return (await tell(texts.tryAgain), true);
  const sent = await api.call("copyMessage", {
    chat_id: chat,
    from_chat_id: msg.chat.id,
    message_id: msg.message_id,
  });
  await tell(
    sent.ok
      ? texts.replySent
      : rejectedForSure(sent)
        ? texts.replyNotSent
        : // Могло дойти: второй экземпляр хуже, пусть решает продавец.
          texts.replyUnknown,
  );
  return true;
}

/** Кнопка сканера билетов: только администраторам магазина и только при билетах в боте. */
async function sendScanner(
  ctx: TenantContext,
  api: TelegramApi,
  chatId: string,
  from: string | number,
): Promise<boolean> {
  if (!(await shopAdminIds(ctx)).includes(String(from))) return false;
  const { env } = await import("@/config/env");
  const texts = OWNER[await ownerLang(ctx)];
  await api.call("sendMessage", {
    chat_id: chatId,
    text: texts.scanIntro,
    reply_markup: {
      inline_keyboard: [
        [{ text: texts.scanButton, web_app: { url: `${env().APP_URL}/scan/${ctx.tenant.id}` } }],
      ],
    },
  });
  return true;
}

/** «Деньги пришли» и «Не пришли» из админки: то же действие, что кнопкой в Telegram. */
export async function builderOwnerAction(
  ctx: TenantContext,
  api: TelegramApi,
  version: number,
  data: string,
  by: string,
): Promise<string | null> {
  return (await engineFor(ctx, api, version)).ownerAction(data, by);
}

async function preCheckout(
  ctx: TenantContext,
  api: TelegramApi,
  version: number,
  q: PreCheckout,
): Promise<void> {
  let ok = false;
  let failure: unknown;
  try {
    // Приостановленный бот новых денег не берёт.
    if (ctx.tenant.status === "active" && q.invoiceId) {
      const engine = await engineFor(ctx, api, version);
      ok = await engine.checkInvoice(q.chatId, q.invoiceId, q.amount, q.currency);
    }
  } catch (e) {
    failure = e;
  }
  const lang = (q.languageCode?.slice(0, 2) ?? "ru") as Lang;
  const text = Object.hasOwn(SYSTEM.invoiceStale, lang)
    ? SYSTEM.invoiceStale[lang]
    : SYSTEM.invoiceStale.ru;
  await api.call("answerPreCheckoutQuery", {
    pre_checkout_query_id: q.queryId,
    ok,
    ...(ok ? {} : { error_message: text }),
  });
  if (failure) throw failure;
}

/** Деньги уже списаны: если бот не справился, продавец узнаёт сразу, с суммой и номером. */
async function payment(
  ctx: TenantContext,
  api: TelegramApi,
  version: number,
  event: Extract<Inbound, { kind: "payment" }>,
): Promise<void> {
  try {
    const engine = await engineFor(ctx, api, version);
    const r = await engine.process(event);
    if (r.status === "conflict") throw new Error("Конструктор: оплата не записана, разговор занят");
  } catch (e) {
    const who = event.userName ? `${event.userName} (${event.chatId})` : event.chatId;
    const text = OWNER[await ownerLang(ctx)].paymentLost(
      money(event.amount, event.currency),
      who,
      event.paymentId,
    );
    try {
      await notifyAdminsHtml(ctx, escapeHtml(text), { kind: "delivery_failure" });
    } finally {
      // Первую ошибку не теряем, даже если не ушла и записка.
      await reportError(e, {
        where: "builder.payment",
        botId: ctx.tenant.id,
        extra: { paymentId: event.paymentId },
      });
    }
  }
}

/** Созревшие напоминания и окончания доступа одного бота (минутный крон). */
export async function runBuilderJobsFor(
  ctx: TenantContext,
  api: TelegramApi,
  version: number,
): Promise<{ done: number }> {
  const engine = await engineFor(ctx, api, version);
  const done = await engine.runDueJobs(100, {
    until: Date.now() + JOBS_BUDGET_MS,
    onError: (e, job) =>
      reportError(e, {
        where: "builder.job",
        botId: ctx.tenant.id,
        extra: { step: job.step, key: job.key },
      }),
  });
  return { done };
}
