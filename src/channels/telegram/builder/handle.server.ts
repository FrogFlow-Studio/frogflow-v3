import { utcOffset } from "@/core/builder/engine/clock";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { sellerLocale } from "@/core/catalog/low-stock";
import { isBlocked } from "@/core/customers/customers";
import { adminRecipients, shopAdminIds } from "@/core/notify/recipients";
import {
  createEngine,
  type BotStore,
  type Inbound,
  type Invoice,
  type Outbox,
} from "@/core/builder/engine";
import { channelOf } from "@/core/builder/chat-id";
import { SUB_OFF } from "@/core/builder/engine/engine";
import { markGone } from "@/core/builder/clients.server";
import { parseMailButton, type Mail } from "@/core/builder/mail";
import { SYSTEM } from "@/core/builder/engine/i18n";
import { money } from "@/core/builder/engine/money";
import { OWNER, type OwnerTexts } from "@/core/builder/engine/owner-texts";
import { loadSpec } from "@/core/builder/live.server";
import {
  activeTest,
  enterTest,
  inTest,
  leaveTest,
  TEST_ARG,
  testBot,
} from "@/core/builder/test-chat.server";
import type { Lang, Media } from "@/core/builder/spec";
import { builderStore } from "@/core/builder/store.server";
import { reportError } from "@/lib/errors";
import { rejectedForSure, type TelegramApi } from "../api";
import { escapeHtml } from "../copy";
import { notifyAdminsHtml } from "../notify";
import { DEFAULT_PAUSED } from "../update/bot";
import type { TelegramMessage, TelegramUpdate } from "../types";
import type { ZernioTransport } from "@/channels/zernio/api.server";
import { MetaSendError } from "@/channels/zernio/builder/outbox";
import { OnlyTelegram } from "@/channels/zernio/builder/only-telegram";
import { builderOutbox, TelegramSendError } from "./outbox";
import { chatRecorder, clientLine, lineOf } from "./chat-log";
import { clientOf, parseBuilderUpdate, pressedLabel, type PreCheckout } from "./update";

/** Сколько секунд минутный крон тратит на задачи одного бота; остальные — в следующий раз. */
const JOBS_BUDGET_MS = 20_000;

/** Язык записок продавцу. Сбой чтения настройки не должен остановить оплату или ответ. */
const ownerLang = (ctx: TenantContext) =>
  sellerLocale(ctx).catch(() => ctx.tenant.settings.default_locale ?? "ru");

const SELLER_FILES = ["photo", "document", "voice", "video_note", "video", "audio"] as const;

/** Какой бот отвечает: запущенная версия или черновик в пробе. */
type Which = number | "test";

async function partsFor(
  ctx: TenantContext,
  api: TelegramApi,
  version: Which,
  meta: { transport?: ZernioTransport; answering?: boolean } = {},
) {
  const lang = await ownerLang(ctx);
  const trial = version === "test" ? await testBot(ctx) : null;
  if (version === "test" && !trial) throw new Error("Конструктор: проба без черновика");
  const store = trial ? trial.store : builderStore(ctx);
  const { metaParts } = await import("@/channels/zernio/builder/parts.server");
  const { signedUpload } = await import("@/channels/zernio/builder/files.server");
  const chats = chatRecorder(ctx);
  const payLinks = async (inv: Invoice) =>
    (await import("@/core/builder/acquirers.server")).payLinks(ctx, inv, (e) =>
      reportError(e, { where: "builder.payLink", botId: ctx.tenant.id }),
    );
  const other = metaParts(ctx, { ...meta, store, payLinks });
  const log = {
    ...chats,
    flush: async () => {
      await chats.flush();
      await other.flush();
    },
  };
  const telegram = builderOutbox({
    api,
    files: (await import("./files.server")).ownFiles(ctx),
    notify: async (html, o) => {
      // Файл клиента Instagram или WhatsApp лежит у нас: Telegram берёт его по ссылке.
      const links = async (urls?: string[]) =>
        (
          await Promise.all(
            (urls ?? []).map((u) => (u.startsWith("upload:") ? signedUpload(ctx, u) : u)),
          )
        ).filter((u) => u !== null);
      return notifyAdminsHtml(ctx, html, {
        ...o,
        photos: await links(o.photos),
        documents: await links(o.documents),
      });
    },
    replyHint: OWNER[lang].replyHint,
    payLinks,
    ...(trial ? { test: OWNER[lang] } : {}),
    service: async (call) => {
      const { sendToService } = await import("@/core/builder/service.server");
      const { linkKey } = await import("@/core/builder/link-key.server");
      return sendToService(call, {
        bot: ctx.tenant.settings.telegram?.username ?? ctx.tenant.name,
        key: linkKey(ctx),
        test: Boolean(trial),
      });
    },
    ai: async (ask) => {
      const { askAi } = await import("@/core/builder/ai/ask.server");
      const { readClientFile } = await import("./client-file.server");
      return askAi(ctx, ask, { voice: (file) => readClientFile(ctx, api, file) });
    },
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
  const plain = other.route(telegram);
  // Проба в переписку не пишется: клиентов в ней нет.
  const outbox = trial ? plain : log.wrap(plain);
  const engine = createEngine({
    spec: trial ? trial.spec : await loadSpec(ctx, version as number),
    store,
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
      if (e instanceof MetaSendError) return undelivered(ctx, store, telegram, OWNER[lang], e);
      if (e instanceof OnlyTelegram) return;
      return reportError(e, { where: "builder.send", botId: ctx.tenant.id });
    },
  });
  return { engine, store, outbox: plain, log, trial: Boolean(trial) };
}

/**
 * Instagram или WhatsApp не приняли ответ. Прошли сутки — продавец узнаёт об этом с текстом,
 * один раз в день на клиента. Отправку, которая могла дойти, не повторяем.
 */
async function undelivered(
  ctx: TenantContext,
  store: BotStore,
  telegram: Outbox,
  texts: OwnerTexts,
  e: MetaSendError,
): Promise<void> {
  if (e.kind === "unreachable") return;
  if (e.kind !== "window_closed")
    return void (await reportError(e, { where: "builder.meta.send", botId: ctx.tenant.id }));
  const day = new Date().toISOString().slice(0, 10);
  if ((await store.claim(`window:${e.chat}:${day}`, e.chat)) !== "claimed") return;
  const name = (await store.getConversation(e.chat))?.vars.user;
  await telegram.notifyOwner({
    text: texts.windowClosed(clientName(name, e.chat), e.text.slice(0, 1000)),
    about: "trouble",
  });
}

const clientName = (user: unknown, chat: string) => {
  const name = typeof user === "object" && user && "name" in user ? user.name : null;
  return typeof name === "string" && name ? name : chat;
};

/** Отправка без разговора и переписки: записи в канал. */
export const plainOutbox = async (ctx: TenantContext, api: TelegramApi, version: number) =>
  (await partsFor(ctx, api, version)).outbox;

const engineFor = async (ctx: TenantContext, api: TelegramApi, version: Which) => {
  const { engine, log } = await partsFor(ctx, api, version);
  return { ...engine, flush: log.flush };
};

/** Обновление для бота из конструктора «Свой бот». Ошибки ловит handleTelegramUpdate. */
export async function handleBuilderUpdate(
  ctx: TenantContext,
  api: TelegramApi,
  update: TelegramUpdate,
  version: Which,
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

  if (
    parsed.type === "group_join" ||
    parsed.type === "group_text" ||
    parsed.type === "group_press"
  ) {
    if (!active || version === "test") return;
    const { groupEvent } = await import("./group-live.server");
    return groupEvent(ctx, api, await loadSpec(ctx, version), parsed);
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
      text = await engine.ownerAction(parsed.data.replace(/^own:t:/, "own:"), String(parsed.from));
      await engine.flush();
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
  const { engine, log, trial } = await partsFor(ctx, api, version);
  const line = trial ? null : clientLine(inbound, pressedLabel(update));
  if (line) log.add(inbound.chatId, line);
  try {
    const r = await engine.process(await fromMail(ctx, inbound));
    if (r.status === "conflict") throw new Error("Конструктор: разговор всё время занят");
  } finally {
    await log.flush();
  }
}

/** Кнопка рассылки ведёт в шаг, который записан в самой рассылке, а не в данных кнопки. */
async function fromMail(ctx: TenantContext, e: Inbound): Promise<Inbound> {
  const hit = e.kind === "callback" ? parseMailButton(e.data) : null;
  if (!hit) return e;
  const { getMail, mailHitKey } = await import("@/core/builder/mail.server");
  if (hit.n === "off") return { ...e, kind: "callback", data: SUB_OFF };
  const mail = await getMail(ctx, hit.id);
  if (mail)
    await builderStore(ctx)
      .claim(mailHitKey(hit.id, e.chatId), e.chatId)
      .catch((err: unknown) =>
        reportError(err, { where: "builder.mail.hit", botId: ctx.tenant.id }),
      );
  const { chatId, languageCode, userName } = e;
  return {
    kind: "jump",
    chatId,
    // Рассылку или кнопку убрали: клиент попадёт в начало, а не в пустоту.
    step: mail?.buttons?.[hit.n]?.go ?? "",
    ...(languageCode ? { languageCode } : {}),
    ...(userName ? { userName } : {}),
  };
}

/**
 * Проба черновика по проверочной ссылке. true — событие разобрано здесь: вошедший по ссылке
 * говорит с черновиком, кнопки и ответы продавца под записками пробы тоже относятся к ней.
 */
export async function handleTestUpdate(
  ctx: TenantContext,
  api: TelegramApi,
  update: TelegramUpdate,
): Promise<boolean> {
  const test = activeTest(ctx.tenant.settings);
  const parsed = parseBuilderUpdate(update);
  // Записка пробы осталась в чате продавца, а ссылка уже не действует: чужое не трогаем.
  if (parsed?.type === "owner" && parsed.data.startsWith("own:t:")) {
    if (test) await handleBuilderUpdate(ctx, api, update, "test");
    else
      await api.call("answerCallbackQuery", {
        callback_query_id: parsed.callbackQueryId,
        text: OWNER[await ownerLang(ctx)].testOver,
        show_alert: true,
      });
    return true;
  }
  const chat =
    parsed?.type === "event"
      ? parsed.inbound.chatId
      : parsed?.type === "pre_checkout"
        ? parsed.query.chatId
        : null;
  if (!test || !chat || !parsed) return false;
  const note = update.message?.reply_to_message;
  if (note?.from?.is_bot && clientOf(note.text ?? note.caption, true) && update.message)
    if (await sellerReply(ctx, api, update.message, "test")) return true;
  // Заплатить по-настоящему в пробе нельзя, а прежний настоящий счёт пробы не касается.
  if (parsed.type !== "event" || parsed.inbound.kind === "payment") return false;

  const { inbound, callbackQueryId } = parsed;
  const lang = botLang(inbound.languageCode, ctx.tenant.settings.default_locale);
  const say = (text: string) => api.call("sendMessage", { chat_id: chat, text });
  if (inbound.kind === "command" && inbound.command === "start" && inbound.arg) {
    if (inbound.arg.startsWith(TEST_ARG)) {
      if (inbound.arg !== `${TEST_ARG}${test.token}`)
        return (await say(SYSTEM.testOld[lang]), true);
      if (ctx.tenant.status !== "active") return false;
      await enterTest(ctx, chat, test.token);
      await say(SYSTEM.testOn[lang]);
      const { arg: _, ...start } = inbound;
      await runTest(ctx, api, start);
      return true;
    }
  }
  if (!(await inTest(ctx, chat))) return false;
  if (inbound.kind === "command" && inbound.command === "exit") {
    await leaveTest(ctx, chat, test.token);
    await say(SYSTEM.testOff[lang]);
    return true;
  }
  if (ctx.tenant.status !== "active") return false;
  if (inbound.kind === "callback") {
    const pay = /^tpay:(\w{1,40}):(\d{1,12}):([A-Z]{3})$/.exec(inbound.data);
    if (pay) {
      await api.call("answerCallbackQuery", { callback_query_id: callbackQueryId });
      await runTest(ctx, api, {
        kind: "payment",
        chatId: chat,
        paymentId: `test-${pay[1]}`,
        invoiceId: pay[1]!,
        amount: Number(pay[2]),
        currency: pay[3]!,
        provider: "stars",
        ...(inbound.languageCode ? { languageCode: inbound.languageCode } : {}),
        ...(inbound.userName ? { userName: inbound.userName } : {}),
      });
      return true;
    }
  }
  await handleBuilderUpdate(ctx, api, update, "test");
  return true;
}

async function runTest(ctx: TenantContext, api: TelegramApi, event: Inbound): Promise<void> {
  const r = await (await engineFor(ctx, api, "test")).process(event);
  if (r.status === "conflict") throw new Error("Конструктор: разговор пробы всё время занят");
}

const botLang = (code: string | undefined, fallback: string | undefined): Lang => {
  const lang = (code ?? fallback ?? "ru").slice(0, 2);
  return Object.hasOwn(SYSTEM.testOn, lang) ? (lang as Lang) : "ru";
};

/**
 * Продавец ответил свайпом на записку о клиенте: ответ (текст, фото, голос) уходит клиенту
 * копией, а дальше клиент пишет продавцу, пока один из них не вернёт бота. true — это был
 * ответ клиенту.
 */
async function sellerReply(
  ctx: TenantContext,
  api: TelegramApi,
  msg: TelegramMessage,
  version: Which,
): Promise<boolean> {
  const note = msg.reply_to_message;
  const chat = note?.from?.is_bot
    ? clientOf(note.text ?? note.caption, version === "test")
    : undefined;
  if (!chat || !msg.from || msg.message_id === undefined) return false;
  if (!(await shopAdminIds(ctx)).includes(String(msg.from.id))) return false;
  const texts = OWNER[await ownerLang(ctx)];
  const tell = (text: string) => api.call("sendMessage", { chat_id: msg.chat.id, text });
  // Номер из записки сверяем со своими клиентами: бот пишет только тем, кто уже писал ему.
  const store = version === "test" ? (await testBot(ctx))?.store : builderStore(ctx);
  if (!(await store?.getConversation(chat))) return (await tell(texts.noClient), true);
  // Сначала разговор переходит к человеку: ответ клиента не должен попасть в прежний вопрос бота.
  const { engine, log, outbox } = await partsFor(ctx, api, version);
  const r = await engine.process({ kind: "seller_reply", chatId: chat });
  if (r.status === "conflict") return (await tell(texts.tryAgain), true);
  if (channelOf(chat) !== "telegram") {
    if (!msg.text) return (await tell(texts.replyText), true);
    const result = await sellerSend(
      ctx,
      { store: store!, outbox, log },
      chat,
      { text: msg.text },
      {
        by: msg.from.first_name?.slice(0, 64) ?? "",
      },
    );
    await tell(
      {
        sent: texts.replySent,
        window: texts.replyWindow,
        unknown: texts.replyUnknown,
        stopped: texts.replyNotSent,
        rejected: texts.replyNotSent,
      }[result],
    );
    return true;
  }
  const sent = await api.call("copyMessage", {
    chat_id: chat,
    from_chat_id: msg.chat.id,
    message_id: msg.message_id,
  });
  if (sent.ok && version !== "test") {
    const kind = SELLER_FILES.find((k) => msg[k]);
    log.add(chat, {
      from: "seller",
      text: msg.text ?? msg.caption ?? "",
      ...(kind ? { kind } : {}),
      ...(msg.from.first_name ? { by: msg.from.first_name.slice(0, 64) } : {}),
    });
  }
  await log.flush();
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

/** Что вышло с ответом клиенту из админки. */
export type ReplyResult = "no_client" | "busy" | SendOutcome;
/** window — прошли сутки с последнего сообщения клиента в Instagram или WhatsApp. */
type SendOutcome = "sent" | "stopped" | "rejected" | "unknown" | "window";

/** Сообщение человека клиенту: уходит в его канал и остаётся в переписке. */
async function sellerSend(
  ctx: TenantContext,
  { outbox, log }: Pick<Awaited<ReturnType<typeof partsFor>>, "outbox" | "log" | "store">,
  chat: string,
  msg: { text: string; media?: Media | undefined },
  { by }: { by: string },
): Promise<SendOutcome> {
  const out = { chatId: chat, text: msg.text, ...(msg.media ? { media: msg.media } : {}) };
  try {
    await outbox.send(out);
    log.add(chat, { ...lineOf(out, "seller"), ...(by ? { by } : {}) });
    return "sent";
  } catch (e) {
    if (e instanceof MetaSendError)
      return e.kind === "window_closed"
        ? "window"
        : e.kind === "ambiguous"
          ? "unknown"
          : "rejected";
    if (!(e instanceof TelegramSendError)) throw e;
    if (e.result.error_code === 403) {
      await markGone(ctx, chat);
      return "stopped";
    }
    // Могло дойти: второй экземпляр хуже, решает продавец.
    return rejectedForSure(e.result) ? "rejected" : "unknown";
  } finally {
    await log.flush();
  }
}

/**
 * Ответ клиенту из админки: как ответ свайпом в Telegram. Дальше клиент говорит с человеком,
 * пока его не вернут боту.
 */
export async function builderReply(
  ctx: TenantContext,
  api: TelegramApi,
  version: number,
  chat: string,
  msg: { text: string; media?: Media | undefined },
  by: string,
): Promise<ReplyResult> {
  const { engine, store, outbox, log } = await partsFor(ctx, api, version);
  if (!(await store.getConversation(chat))) return "no_client";
  const r = await engine.process({ kind: "seller_reply", chatId: chat });
  if (r.status === "conflict") return "busy";
  return sellerSend(ctx, { store, outbox, log }, chat, msg, { by });
}

/** События клиента Instagram или WhatsApp: тот же бот, что и в Telegram. */
export async function builderEvents(
  ctx: TenantContext,
  api: TelegramApi,
  version: number,
  events: Array<{ event: Inbound; label: string | null }>,
  transport: ZernioTransport,
): Promise<void> {
  const { engine, log } = await partsFor(ctx, api, version, { transport, answering: true });
  try {
    for (const { event, label } of events) {
      const line =
        clientLine(event, label) ??
        (label ? ({ from: "client", text: label, kind: "button" } as const) : null);
      if (line && "chatId" in event) log.add(event.chatId, line);
      const r = await engine.process(event);
      if (r.status === "conflict") throw new Error("Конструктор: разговор всё время занят");
    }
  } finally {
    await log.flush();
  }
}

/** Продавец ответил клиенту в самом Instagram или WhatsApp: бот замолкает. */
export async function sellerWroteOutside(
  ctx: TenantContext,
  api: TelegramApi,
  version: number,
  chat: string,
  text: string,
): Promise<boolean> {
  const { engine, store, log } = await partsFor(ctx, api, version);
  if (!(await store.getConversation(chat))) return false;
  const r = await engine.process({ kind: "seller_reply", chatId: chat });
  if (r.status === "conflict") throw new Error("Конструктор: разговор всё время занят");
  if (text) log.add(chat, { from: "seller", text });
  await log.flush();
  return true;
}

/** Рассылка на пробу: себе и другим администраторам магазина, кто уже писал боту. */
export async function sendMailTest(
  ctx: TenantContext,
  api: TelegramApi,
  version: number,
  mail: Mail,
): Promise<{ sent: number; asked: number }> {
  const { engine, store, outbox } = await partsFor(ctx, api, version);
  const { mailMessage } = await import("./mail.server");
  let sent = 0;
  const admins = await shopAdminIds(ctx);
  for (const chat of admins) {
    const conv = await store.getConversation(chat);
    if (!conv) continue;
    try {
      await outbox.send(mailMessage(engine, mail, conv));
      sent++;
    } catch (e) {
      if (!(e instanceof TelegramSendError)) throw e;
    }
  }
  return { sent, asked: admins.length };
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
  const engine = await engineFor(ctx, api, version);
  try {
    return await engine.ownerAction(data, by);
  } finally {
    await engine.flush();
  }
}

/** Продавец поменял статус строки в панели: клиент узнаёт об этом от бота. */
export async function builderRowSet(
  ctx: TenantContext,
  api: TelegramApi,
  version: number,
  change: Omit<Extract<Inbound, { kind: "row_set" }>, "kind">,
): Promise<{ status: "ok" | "conflict"; changed: boolean }> {
  const engine = await engineFor(ctx, api, version);
  try {
    const r = await engine.process({ kind: "row_set", ...change });
    return { status: r.status, changed: r.status === "ok" && r.changed === true };
  } finally {
    await engine.flush();
  }
}

async function preCheckout(
  ctx: TenantContext,
  api: TelegramApi,
  version: Which,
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
  version: Which,
  event: Extract<Inbound, { kind: "payment" }>,
): Promise<void> {
  try {
    const engine = await engineFor(ctx, api, version);
    const r = await engine.process(event);
    await engine.flush();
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

/** Оплата или возврат, о которых сообщила касса. Не записалось — ошибка: касса повторит. */
export async function builderMoney(
  ctx: TenantContext,
  api: TelegramApi,
  version: number,
  event: Extract<Inbound, { kind: "payment" | "refund" }>,
): Promise<boolean> {
  const engine = await engineFor(ctx, api, version);
  const r = await engine.process(event);
  await engine.flush();
  if (r.status === "conflict") throw new Error("Конструктор: оплата не записана, разговор занят");
  // false — записывать было нечего: это уже учтено.
  return !(r.status === "ok" && r.changed === false);
}

/** Событие чужого сервиса. known: false — такой клиент боту ещё не писал. */
export async function builderSignal(
  ctx: TenantContext,
  api: TelegramApi,
  version: number,
  event: Omit<Extract<Inbound, { kind: "signal" }>, "kind">,
): Promise<{ status: "ok"; sent: number; known: boolean } | { status: "conflict" }> {
  const engine = await engineFor(ctx, api, version);
  try {
    const r = await engine.process({ kind: "signal", ...event });
    return r.status === "ok" ? { status: "ok", sent: r.sent, known: r.known !== false } : r;
  } finally {
    await engine.flush();
  }
}

/** Созревшие напоминания и окончания доступа одного бота (минутный крон). */
export async function runBuilderJobsFor(
  ctx: TenantContext,
  api: TelegramApi,
  version: Which,
): Promise<{ done: number }> {
  const { engine, store, outbox, log, trial } = await partsFor(ctx, api, version);
  const until = Date.now() + JOBS_BUDGET_MS;
  const done = await engine.runDueJobs(100, {
    until,
    onError: (e, job) =>
      reportError(e, {
        where: "builder.job",
        botId: ctx.tenant.id,
        extra: { step: job.step, key: job.key },
      }),
  });
  await log.flush();
  if (trial) return { done };
  // Напоминания важнее: рассылка берёт время, которое от них осталось.
  const { runMails } = await import("./mail.server");
  const { sent } = await runMails(ctx, { engine, outbox, store, until });
  return { done: done + sent };
}

/** То же для пробы: напоминания черновика приходят тем, кто вошёл по проверочной ссылке. */
export async function runTestJobsFor(
  ctx: TenantContext,
  api: TelegramApi,
): Promise<{ done: number }> {
  return (await testBot(ctx)) ? runBuilderJobsFor(ctx, api, "test") : { done: 0 };
}
