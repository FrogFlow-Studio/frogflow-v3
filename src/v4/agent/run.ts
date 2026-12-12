import type Anthropic from "@anthropic-ai/sdk";
import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "../core/db";
import { type CheckContext, type CheckLang, checkReply } from "./checks";
import {
  type AgentMode,
  conversationHistory,
  countAiReply,
  type DoneAction,
  type FallbackReason,
  type HistoryMessage,
  maskContacts,
  type MessageChannel,
  recordIncoming,
  recordReply,
  releaseTurn,
  setVoiceText,
  type ShownButton,
  takeTurn,
} from "./conversation";
import {
  imageBlock,
  type IncomingMedia,
  type Transcriber,
  voiceCostMicroUsd,
  voiceTooLong,
} from "./media";
import {
  type AgentModel,
  type AgentRequest,
  type AgentTurn,
  isModelBusy,
  type SystemBlock,
} from "./model";
import { type ModelRoute, routeTurn } from "./route";
import { aiHold, aiRelease, aiSettle, withMarkup } from "./wallet";

/**
 * Ядро ИИ-сотрудника v4 (этап 1 «Мозг магазина»; проект, раздел 12.2). Ядро не
 * знает слов «товар» и «заказ» — это знает роль (`AgentRole`): промпт,
 * инструменты, простой ответ без ИИ, данные для проверки. Порядок одного ответа:
 *
 *  1. Записать входящее; повтор вебхука — молчим (duplicate).
 *  2. Покупатель заблокирован — молчим; диалог у продавца — молчим.
 *  3. ИИ у магазина выключен — молчим (ai_off): канал ведёт себя как v3.
 *  3а. Голосовое — расшифровка с баланса ИИ (до хода: ход держит текст, а не файл);
 *     не разобрали — просьба написать текстом без модели. Фото — картинкой модели.
 *  4. Взять ход; занят — молчим (queued): держатель хода ответит за оба сообщения.
 *  5. Предел ответов ИИ покупателю в день → простой ответ без ИИ.
 *  6. Бронь в кошельке (не в тени) → не хватило или дневной предел → простой ответ.
 *  6а. Модель: простое («спасибо», «где заказ») — быстрая, остальное и фото — сильная
 *     (route.ts). Ответ быстрой не прошёл проверку — исправляет сильная.
 *  7. Модель до 4 кругов; текст всех кругов собирается (ошибка 1 от 05.11);
 *     последний круг и круг после передачи продавцу — tool_choice none (ошибка 3).
 *     429/529 — один повтор в пределах бюджета.
 *  8. Проверка ответа; не прошла — одна попытка исправить с замечанием, потом
 *     простой ответ и передача продавцу (check_failed).
 *  9. Расчёт брони по факту с наценкой; ответ в журнал с кнопками; отпустить ход.
 *     Пришли новые сообщения за время хода — ещё один ответ, за них.
 *
 * Режимы: live — настоящий ответ; shadow — тень (за счёт платформы, без брони и
 * без памяти); test — окно проверки продавца и экзамен (с баланса, пометка «тест»).
 */

export type TurnArgs = {
  botId: string;
  buyerId: string;
  mode: AgentMode;
  channel: MessageChannel;
  now?: Date;
  /** Откуда пришёл покупатель (пост, реклама): «Цена?» под постом про палитру — про палитру (C01). */
  context?: string;
  /** Сообщение — расшифровка голосового (сам канал или ядро по media). */
  voice?: boolean;
  /** Покупатель прислал фото; photoFailed — фото не открылось (размер, формат). */
  photo?: boolean;
  photoFailed?: boolean;
};

/** Изменяемое состояние одного ответа: что инструменты показали и сделали. */
export type RoleSession = {
  buttons: ShownButton[];
  actions: DoneAction[];
  /** Строки, которые бот может цитировать как есть (названия товаров). */
  quoted: string[];
  /** Числа из результатов инструментов этого хода — проверка цен их знает. */
  allowedNumbers: number[];
  allowedContacts: string[];
  handedOff: boolean;
  /** Метки источников («K3» → id знания): модель ставит [K3] — журнал хранит id (Р10). */
  sources: Record<string, string>;
};

export const newSession = (): RoleSession => ({
  buttons: [],
  actions: [],
  quoted: [],
  allowedNumbers: [],
  allowedContacts: [],
  handedOff: false,
  sources: {},
});

const isoNow = (now?: Date) => (now ? { p_now: now.toISOString() } : {});

// [K1], [k1], [К1], [K1, K3], [K1;3] — одна скобка, одна или несколько меток.
const SOURCE_MARK = /\s*\[\s*[KkКк]\s*\d{1,3}(?:\s*[,;]\s*(?:[KkКк]\s*)?\d{1,3})*\s*\]/gu;

/**
 * Метки источников [K3] из ответа модели: покупатель их не видит, id знаний
 * уходят в журнал действием {kind: "knowledge", ids} (Р10). Неизвестная метка
 * тоже вырезается — служебный текст покупателю не уходит.
 */
export function takeSources(text: string, s: RoleSession): string {
  const ids: string[] = [];
  const clean = text.replace(SOURCE_MARK, (m: string) => {
    for (const n of m.match(/\d{1,3}/gu) ?? []) {
      const id = s.sources[`K${Number(n)}`];
      if (id && !ids.includes(id)) ids.push(id);
    }
    return "";
  });
  s.actions = s.actions.filter((a) => a.kind !== "knowledge");
  if (ids.length) s.actions.push({ kind: "knowledge", ids });
  return clean.replace(/[ \t]+\n/gu, "\n").trim();
}

export type RoleContext = {
  aiEnabled: boolean;
  /** Язык ответа на этот ход (по последнему сообщению покупателя, иначе карточка). */
  lang: CheckLang;
  system: SystemBlock[];
  dailyCapMicroUsd: number | null;
  maxChars?: number;
  promptVariant?: string | null;
  /** Метки знаний в подсказке: «K1» → id (Р10). */
  sources?: Record<string, string>;
  check: Pick<
    CheckContext,
    "prices" | "allowedNumbers" | "shopText" | "deliveryTerms" | "quoted" | "allowedContacts"
  >;
};

export type AgentRole = {
  /** Назначение в журнале токенов (ai_usage.purpose). */
  purpose: "seller";
  tools: Anthropic.Tool[];
  loadContext(db: V4Db, a: TurnArgs & { text: string }): Promise<RoleContext>;
  runTool(
    db: V4Db,
    s: RoleSession,
    a: TurnArgs,
    name: string,
    input: Record<string, unknown>,
  ): Promise<unknown>;
  /**
   * Ответ без модели, когда смысл однозначен («+» на предложение — заказ, C14).
   * null — дальше обычный путь. Вызывается под ходом, до брони.
   */
  shortcut?(
    db: V4Db,
    s: RoleSession,
    a: TurnArgs & { text: string; lang: CheckLang },
  ): Promise<{ text: string } | null>;
  /** Модель показала кнопку и не написала текста — заготовка на языке покупателя (G01). */
  buttonOnlyText?(lang: CheckLang): string;
  /** Простой ответ без ИИ (кнопки кладёт в s.buttons). check_failed — роль передаёт продавцу. */
  fallback(
    db: V4Db,
    s: RoleSession,
    a: TurnArgs & { text: string; lang: CheckLang },
    reason: FallbackReason,
  ): Promise<{ text: string }>;
};

export type AgentInput = TurnArgs & {
  db: V4Db;
  /** Расчёт и возврат брони. Арендатор цену не передаёт: только сервисная роль. */
  walletDb?: V4Db;
  role: AgentRole;
  model: AgentModel;
  /** Наценка в базисных пунктах (wallet.markupBp поверх настройки оператора). */
  markupBp: () => Promise<number>;
  externalId: string | null;
  text: string;
  /** Общий бюджет ответа, мс (меньше 120 с — CLAUDE.md). */
  budgetMs?: number;
  /** Пауза перед повтором при 429/529 (в тестах — без ожидания). */
  sleep?: (ms: number) => Promise<void>;
  /** id хода (в тестах — постоянный). */
  turnId?: string;
  /** Голосовое или фото: файл грузит канал, ядро получает байты (media.ts). */
  media?: IncomingMedia;
  /** Расшифровка голосовых; нет — голосовое считается неразобранным. */
  transcribe?: Transcriber;
  /** Быстрая дешёвая модель на простое; нет — всё отвечает model. */
  fastModel?: AgentModel;
};

export type AgentReply = {
  text: string;
  buttons: ShownButton[];
  actions: DoneAction[];
  source: "model" | "fallback";
  reason: FallbackReason | null;
  /** Списано с наценкой (в тени — сколько стоило платформе). */
  costMicroUsd: number;
  checkResult: string | null;
  messageId: number;
  /** Какая модель написала итог: fast, strong; простой ответ без модели — null. */
  route: ModelRoute | null;
};

export type AgentResult =
  | {
      kind: "silent";
      reason: "duplicate" | "blocked" | "handoff" | "ai_off" | "queued" | "unknown_buyer" | "emoji";
    }
  | { kind: "reply"; replies: AgentReply[] };

const MAX_ROUNDS = 4;
/** Длинное сообщение покупателя уходит модели обрезанным (G10); в журнале — целиком. */
export const MODEL_MESSAGE_MAX = 4_000;
const MAX_PASSES = 3;
const DEFAULT_BUDGET_MS = 35_000;
const BUSY_RETRY_MS = 1_500;

export async function runAgent(input: AgentInput): Promise<AgentResult> {
  const { db, botId, buyerId, mode } = input;
  const media = input.media;
  const isVoice = media?.kind === "voice" || input.voice === true;
  const args: TurnArgs = {
    botId,
    buyerId,
    mode,
    channel: input.channel,
    ...(input.now ? { now: input.now } : {}),
    ...(input.context ? { context: input.context } : {}),
    ...(isVoice ? { voice: true } : {}),
    ...(media?.kind === "photo" ? { photo: true } : {}),
  };
  // Голосовое пишется до расшифровки с пустым текстом: повтор вебхука — тот же
  // duplicate и без второй платы за расшифровку.
  const incoming = await recordIncoming(db, {
    ...args,
    externalId: input.externalId,
    text: media?.kind === "voice" ? "" : input.text,
    kind: media?.kind ?? (isVoice ? "voice" : "text"),
  });
  if (incoming.duplicate) return { kind: "silent", reason: "duplicate" };

  const state = (await db.call("agent_buyer_state", { p_bot_id: botId, p_buyer_id: buyerId }))[0]
    ?.agent_buyer_state as { found: boolean; blocked: boolean; handoff: boolean } | null;
  if (!state?.found) return { kind: "silent", reason: "unknown_buyer" };
  if (state.blocked) return { kind: "silent", reason: "blocked" };
  if (state.handoff) return { kind: "silent", reason: "handoff" };
  // Реакция или одни смайлики (❤️, 👍) — не вопрос и не «да»: молчим, модель не зовём (C13).
  // «+» — согласие (решение по Direct), его разбирает роль.
  if (!media && !/[\p{L}\p{N}]/u.test(input.text) && input.text.trim() !== "+")
    return { kind: "silent", reason: "emoji" };

  let text = input.text;
  let ctx = await input.role.loadContext(db, {
    ...args,
    text: media?.kind === "voice" ? "" : text,
  });
  if (!ctx.aiEnabled) return { kind: "silent", reason: "ai_off" };

  // Голосовое: расшифровать до хода — держатель хода читает журнал, а не файл.
  const first: FirstPass = {};
  if (media?.kind === "voice") {
    const heard = await transcribeVoice(input, media, ctx.dailyCapMicroUsd);
    first.voiceCost = heard.cost;
    if (heard.text) {
      text = heard.text;
      await setVoiceText(db, { botId, messageId: incoming.messageId, text });
      ctx = await input.role.loadContext(db, { ...args, text });
    } else if (heard.unclear) first.voiceUnclear = true;
  }
  if (media?.kind === "photo") {
    try {
      const img = imageBlock(await media.load());
      if (img.ok) first.image = img.block;
      else args.photoFailed = true;
    } catch (e) {
      console.warn(`[v4 agent] фото не загрузилось: ${e instanceof Error ? e.name : "ошибка"}`);
      args.photoFailed = true;
    }
    if (args.photoFailed) ctx = await input.role.loadContext(db, { ...args, text });
  }

  const turnId = input.turnId ?? crypto.randomUUID();
  if (!(await takeTurn(db, { botId, buyerId, turnId, ...(input.now ? { now: input.now } : {}) })))
    return { kind: "silent", reason: "queued" };

  const replies: AgentReply[] = [];
  const deadline = Date.now() + (input.budgetMs ?? DEFAULT_BUDGET_MS);
  // Последнее входящее, на которое уже ответили: модель видит весь журнал, так что
  // сообщения, пришедшие до чтения истории, отвечены этим же ответом (D08).
  const seen = { id: incoming.messageId };
  try {
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      const passArgs: TurnArgs =
        pass === 0 ? args : { ...args, voice: false, photo: false, photoFailed: false };
      const passCtx = pass === 0 ? ctx : await input.role.loadContext(db, { ...passArgs, text });
      replies.push(
        await answerOnce(input, passArgs, passCtx, text, deadline, seen, pass === 0 ? first : {}),
      );
      const pending = await releaseTurn(db, {
        botId,
        buyerId,
        turnId,
        afterMessageId: seen.id,
        mode,
      });
      if (pending === 0) break;
      // За время хода пришли новые сообщения — отвечаем за них тем же ходом.
      const hist = await conversationHistory(db, { botId, buyerId, mode, limit: 20 });
      const fresh = hist.filter((m) => m.direction === "in" && m.id > seen.id);
      if (!fresh.length) break;
      seen.id = fresh.at(-1)!.id;
      text = fresh.map((m) => m.text).join("\n");
      if (Date.now() > deadline - 5_000) break;
    }
  } finally {
    // Ход отпускается и при сбое, но только если отвечать больше не на что.
    // Номер больше всех входящих обнулял очередь, и новые сообщения терялись.
    await releaseTurn(db, {
      botId,
      buyerId,
      turnId,
      afterMessageId: seen.id,
      mode,
    }).catch(() => undefined);
  }
  return { kind: "reply", replies };
}

/** Что относится только к первому ответу хода: картинка, голосовое. */
type FirstPass = {
  image?: Anthropic.ImageBlockParam;
  voiceUnclear?: boolean;
  /** Расшифровка, списанная с баланса (с наценкой): входит в расход ответа. */
  voiceCost?: number;
};

/**
 * Расшифровка с баланса ИИ: бронь по длительности, расчёт с наценкой. Тень платит
 * платформа. Нет денег — расшифровки нет, а простой ответ даст обычный путь
 * (пустой кошелёк). Не разобрали или слишком длинное — unclear, бронь возвращена.
 */
async function transcribeVoice(
  input: AgentInput,
  media: Extract<IncomingMedia, { kind: "voice" }>,
  dailyCapMicroUsd: number | null,
): Promise<{ text: string | null; unclear: boolean; cost: number }> {
  const { db, botId, buyerId, mode } = input;
  const wallet = input.walletDb ?? db;
  const nowArg = input.now ? { now: input.now } : {};
  if (!input.transcribe || voiceTooLong(media.durationSec))
    return { text: null, unclear: true, cost: 0 };
  const api = voiceCostMicroUsd(media.durationSec);
  let holdId: number | null = null;
  if (mode !== "shadow") {
    const hold = await aiHold(db, {
      botId,
      buyerId,
      purpose: "voice",
      amountMicroUsd: api,
      dailyCapMicroUsd,
      mode,
      ...nowArg,
    });
    if (!hold.ok) return { text: null, unclear: false, cost: 0 };
    holdId = hold.holdId;
  }
  try {
    let heard: string | null = null;
    try {
      heard = await input.transcribe(await media.load());
    } catch (e) {
      console.warn(
        `[v4 agent] голосовое не загрузилось: ${e instanceof Error ? e.name : "ошибка"}`,
      );
    }
    if (!heard?.trim()) return { text: null, unclear: true, cost: 0 };
    if (holdId === null) return { text: heard.trim(), unclear: false, cost: withMarkup(api, 0) };
    const id = holdId;
    holdId = null;
    const cost = await aiSettle(wallet, {
      botId,
      holdId: id,
      apiMicroUsd: api,
      markupBp: await input.markupBp(),
      ...nowArg,
    });
    return { text: heard.trim(), unclear: false, cost };
  } finally {
    // Не разобрали или сбой — бронь вернуть: за пустую расшифровку не платят.
    if (holdId !== null)
      await aiRelease(wallet, { botId, holdId, ...nowArg }).catch(() => undefined);
  }
}

async function answerOnce(
  input: AgentInput,
  args: TurnArgs,
  ctx: RoleContext,
  text: string,
  deadline: number,
  seen: { id: number },
  first: FirstPass,
): Promise<AgentReply> {
  const { db, role, botId, buyerId, mode } = input;
  const wallet = input.walletDb ?? db;
  const s = newSession();
  Object.assign(s.sources, ctx.sources ?? {});
  const nowArg = input.now ? { now: input.now } : {};

  const voiceCost = first.voiceCost ?? 0;
  const simple = async (reason: FallbackReason, cost = 0, checkResult: string | null = null) => {
    s.buttons = [];
    // Простой ответ не опирается на знания, которые называл отвергнутый черновик.
    s.actions = s.actions.filter((x) => x.kind !== "knowledge");
    const fb = await role.fallback(db, s, { ...args, text, lang: ctx.lang }, reason);
    const saved = await save({
      text: fb.text,
      source: "fallback",
      reason,
      cost: cost + voiceCost,
      checkResult,
      route: null,
    });
    // Сигналы оператору (доля простых ответов, сбои модели, кошелёк): дело ai_health.
    // Ответ уже записан — сбой проверки его не отменяет.
    if (mode === "live")
      await db
        .call("ai_signals", { p_bot_id: botId, ...isoNow(input.now) })
        .catch((e: unknown) =>
          console.error(
            `[v4 agent] сигналы оператору: ${e instanceof Error ? e.message : String(e)}`,
          ),
        );
    return saved;
  };

  const save = async (r: {
    text: string;
    source: "model" | "fallback";
    reason: FallbackReason | null;
    cost: number;
    checkResult: string | null;
    route: ModelRoute | null;
  }): Promise<AgentReply> => {
    const messageId = await recordReply(db, {
      botId,
      buyerId,
      channel: args.channel,
      text: r.text,
      buttons: s.buttons,
      actions: s.actions,
      mode,
      source: r.source,
      reason: r.reason,
      costMicroUsd: r.cost,
      promptVariant: ctx.promptVariant ?? null,
      checkResult: r.checkResult,
      ...nowArg,
    });
    return {
      text: r.text,
      buttons: s.buttons,
      actions: s.actions,
      source: r.source,
      reason: r.reason,
      costMicroUsd: r.cost,
      checkResult: r.checkResult,
      messageId,
      route: r.route,
    };
  };

  // 3а. Голосовое не разобрали — просьба написать текстом, модель не зовём.
  if (first.voiceUnclear) return simple("voice_unclear");

  // 4а. Однозначный ответ без модели («+» на предложение).
  if (role.shortcut) {
    const quick = await role.shortcut(db, s, { ...args, text, lang: ctx.lang });
    if (quick)
      return save({
        text: quick.text,
        source: "fallback",
        reason: null,
        cost: voiceCost,
        checkResult: null,
        route: null,
      });
  }

  // 5. Предел ответов ИИ покупателю в день (в тени не считаем: покупатель её не видит).
  if (mode !== "shadow" && !(await countAiReply(db, { botId, buyerId, ...nowArg })))
    return simple("limit_buyer");

  // 6. Бронь. Тень платит платформа — без брони.
  let holdId: number | null = null;
  if (mode !== "shadow") {
    const hold = await aiHold(db, {
      botId,
      buyerId,
      purpose: role.purpose,
      dailyCapMicroUsd: ctx.dailyCapMicroUsd,
      mode,
      ...nowArg,
    });
    if (!hold.ok) return simple(hold.reason === "limit_day" ? "limit_day" : "wallet_empty");
    holdId = hold.holdId;
  }

  let apiCost = 0;
  const finishMoney = async (): Promise<number> => {
    if (holdId === null) return withMarkup(apiCost, 0);
    if (apiCost === 0) {
      await aiRelease(wallet, { botId, holdId, ...nowArg });
      return 0;
    }
    const bp = await input.markupBp();
    return aiSettle(wallet, { botId, holdId, apiMicroUsd: apiCost, markupBp: bp, ...nowArg });
  };

  try {
    const history = await conversationHistory(db, { botId, buyerId, mode, limit: 20 });
    for (const m of history) if (m.direction === "in" && m.id > seen.id) seen.id = m.id;
    const messages = toModelMessages(history);
    if (first.image) attachImage(messages, first.image);
    const recentReplies = history.filter((m) => m.direction === "out").map((m) => m.text);
    const signal = AbortSignal.timeout(Math.max(1_000, deadline - Date.now()));
    const lastOut = history.filter((m) => m.direction === "out").at(-1);
    let route: ModelRoute =
      input.fastModel &&
      routeTurn({
        text,
        photo: Boolean(args.photo),
        lastReplyHadButtons: Boolean(lastOut?.buttons.length),
        lastReplyText: lastOut?.text ?? "",
      }) === "fast"
        ? "fast"
        : "strong";
    const modelFor = (r: ModelRoute) => (r === "fast" && input.fastModel) || input.model;

    const call = async (toolChoice: "auto" | "none"): Promise<AgentTurn> => {
      const model = modelFor(route);
      const req: AgentRequest = {
        system: ctx.system,
        messages,
        tools: role.tools,
        toolChoice,
        signal,
      };
      let turn: AgentTurn;
      try {
        turn = await model.turn(req);
      } catch (e) {
        if (!isModelBusy(e) || deadline - Date.now() < BUSY_RETRY_MS + 5_000) throw e;
        await (input.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))))(BUSY_RETRY_MS);
        turn = await model.turn(req);
      }
      apiCost += turn.costMicroUsd;
      await db.call("ai_log_usage", {
        p_bot_id: botId,
        p_purpose: role.purpose,
        p_model: turn.model,
        p_input: turn.inputTokens,
        p_output: turn.outputTokens,
        p_cost_micro_usd: turn.costMicroUsd,
        p_buyer_id: buyerId,
        ...(input.now ? { p_now: input.now.toISOString() } : {}),
      });
      return turn;
    };

    const texts: string[] = [];
    let modelFailed = false;
    try {
      for (let round = 1; round <= MAX_ROUNDS; round++) {
        const choice = round === MAX_ROUNDS || s.handedOff ? "none" : "auto";
        const turn = await call(choice);
        if (turn.text.trim()) texts.push(turn.text.trim());
        if (choice === "none" || turn.toolCalls.length === 0) {
          if (turn.text.trim()) messages.push({ role: "assistant", content: turn.text.trim() });
          break;
        }
        const assistant: Anthropic.ContentBlockParam[] = [];
        if (turn.text.trim()) assistant.push({ type: "text", text: turn.text.trim() });
        const results: Anthropic.ToolResultBlockParam[] = [];
        for (const tc of turn.toolCalls) {
          assistant.push({ type: "tool_use", id: tc.id, name: tc.name, input: tc.input });
          const out = await role.runTool(db, s, args, tc.name, tc.input);
          results.push({ type: "tool_result", tool_use_id: tc.id, content: JSON.stringify(out) });
        }
        messages.push(
          { role: "assistant", content: assistant },
          { role: "user", content: results },
        );
      }
    } catch (e) {
      console.error(`[v4 agent] модель не ответила: ${e instanceof Error ? e.message : String(e)}`);
      modelFailed = true;
    }
    if (modelFailed) {
      const cost = await finishMoney();
      holdId = null;
      return simple("model_failed", cost);
    }

    const checkCtx = (): CheckContext => ({
      ...ctx.check,
      lang: ctx.lang,
      allowedNumbers: [...ctx.check.allowedNumbers, ...s.allowedNumbers],
      quoted: [...ctx.check.quoted, ...s.quoted],
      allowedContacts: [...ctx.check.allowedContacts, ...s.allowedContacts],
      toolNames: role.tools.map((t) => t.name),
      offerShown: s.buttons.length > 0,
      recentReplies,
      ...(ctx.maxChars ? { maxChars: ctx.maxChars } : {}),
    });

    let draft = takeSources(texts.join("\n\n"), s);
    if (!draft && s.buttons.length && role.buttonOnlyText) draft = role.buttonOnlyText(ctx.lang);
    let failure = checkReply(draft, checkCtx());
    if (failure) {
      // Одна попытка исправить: модель видит своё и конкретное замечание.
      if (messages.at(-1)?.role === "user")
        messages.push({ role: "assistant", content: draft || "…" });
      messages.push({
        role: "user",
        content: `[Проверка: ответ не отправлен — ${failure.hint}. Напиши ответ покупателю заново, коротко, без инструментов.]`,
      });
      // Быструю модель исправляет сильная.
      route = "strong";
      try {
        const again = await call("none");
        draft = takeSources(again.text, s);
        failure = checkReply(draft, checkCtx());
      } catch {
        modelFailed = true;
      }
      if (modelFailed || failure) {
        const cost = await finishMoney();
        holdId = null;
        return simple(modelFailed ? "model_failed" : "check_failed", cost, failure?.code ?? null);
      }
    }
    const cost = await finishMoney();
    holdId = null;
    return save({
      text: draft,
      source: "model",
      reason: null,
      cost: cost + voiceCost,
      checkResult: "ok",
      route,
    });
  } finally {
    // Непредвиденный сбой между бронью и расчётом — бронь вернуть, а не ждать тика.
    if (holdId !== null)
      await aiRelease(wallet, { botId, holdId, ...nowArg }).catch(() => undefined);
  }
}

/**
 * Журнал → сообщения для модели. Ответ бота несёт показанные кнопки и действия
 * (ошибка 2 от 05.11: модель не знала, что кнопка уже была). Контакты покупателя
 * маскируются. Подряд идущие сообщения одной стороны склеиваются; начало — покупатель.
 */
export function toModelMessages(history: HistoryMessage[]): Anthropic.MessageParam[] {
  const out: Array<{ role: "user" | "assistant"; content: string }> = [];
  for (const m of history) {
    const role = m.direction === "in" ? "user" : "assistant";
    let content = m.direction === "in" ? maskContacts(m.text) : m.text;
    if (m.direction === "in" && content.length > MODEL_MESSAGE_MAX)
      content = `${content.slice(0, MODEL_MESSAGE_MAX)} [обрезано: сообщение длиннее ${MODEL_MESSAGE_MAX} знаков]`;
    // Файлы в журнале не хранятся: модель видит пометку, текущее фото — картинкой.
    if (m.direction === "in" && m.kind === "photo") content = `[фото покупателя] ${content}`;
    if (m.direction === "in" && m.kind === "voice")
      content = content ? `[голосовое] ${content}` : "[голосовое, не разобрано]";
    if (m.direction === "out") {
      if (m.author === "seller") content = `[ответ продавца] ${content}`;
      if (m.buttons.length)
        content += `\n[показаны кнопки: ${m.buttons.map((b) => b.label).join("; ")}]`;
      // «knowledge» — служебная пометка журнала (Р10), не действие: модели не показываем.
      const acts = m.actions.map((a) => a.kind).filter((k) => k && k !== "knowledge");
      if (acts.length) content += `\n[сделано: ${acts.join(", ")}]`;
    }
    content = content.trim();
    if (!content) continue;
    const last = out.at(-1);
    if (last && last.role === role) last.content += `\n${content}`;
    else out.push({ role, content });
  }
  while (out[0]?.role === "assistant") out.shift();
  if (!out.length) throw serverFailure("v4 agent: в журнале нет сообщения покупателя");
  return out;
}

/** Картинка — в последнее сообщение покупателя (оно и есть это фото с подписью). */
export function attachImage(
  messages: Anthropic.MessageParam[],
  image: Anthropic.ImageBlockParam,
): void {
  const last = messages.at(-1);
  if (!last || last.role !== "user") return;
  const text = typeof last.content === "string" ? last.content : "";
  last.content = [image, { type: "text", text: text || "[фото покупателя]" }];
}

/**
 * Язык ответа по последнему сообщению покупателя (ошибка 5 от 05.11: казахский
 * вопрос — русский ответ, потому что язык брался из карточки). Короткое или
 * неясное сообщение — язык карточки.
 */
export function detectLang(text: string, fallback: CheckLang): CheckLang {
  const letters = text.match(/\p{L}/gu) ?? [];
  if (letters.length < 4) return fallback;
  // Узбекский кириллицей: ў, ҳ или узбекские слова («нархи», «қанча»); қ без ў — казахский (F05).
  if (/[ўҳ]/iu.test(text) || /(^|[^\p{L}])(нарх|қанча|керакми|борми|рахмат)/iu.test(text))
    return "uz";
  if (/[әғқңөұүһі]/iu.test(text)) return "kk";
  const cyr = letters.filter((c) => /\p{Script=Cyrillic}/u.test(c)).length / letters.length;
  // Казахский без казахских букв (с телефона без раскладки): «сатасызба», «керек», «саламатсыз» (F02).
  if (
    cyr > 0.5 &&
    /(сатасыз|саламатсыз|сәлеметсіз|керек|бар ма|барма|қалай|рахмет|жиберіңіз|жибериз)/iu.test(text)
  )
    return "kk";
  if (cyr > 0.5) return fallback === "kk" && letters.length < 12 ? "kk" : "ru";
  if (
    /[oOgG]['ʻ’‘`]|\b(salom|assalomu|narx|qancha|kerak|rahmat|qanday|bormi|sotib|kitob|nima|siz\b|\w+misiz\b)\w*/iu.test(
      text,
    )
  )
    return "uz";
  return "en";
}
