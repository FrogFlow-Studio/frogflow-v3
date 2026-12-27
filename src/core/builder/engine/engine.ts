import { ASKS_A_DAY, QUESTION_MAX, routeOptions, type AiReply, type AskJob } from "../ai/ask";
import type { BotSpec, Button, Condition, Lang, LocalText, Step } from "@/core/builder/spec";
import { channelOf } from "@/core/builder/chat-id";
import { buttonRows, flatRows } from "@/core/builder/spec/buttons";
import { SYSTEM } from "./i18n";
import { money } from "./money";
import { OWNER } from "./owner-texts";
import { parseDate, parseNumber, parsePhone } from "./input";
import {
  acceptsFile,
  checkMany,
  checkPage,
  checkPeriod,
  checkText,
  countLimits,
  formSteps,
  humanDate,
  humanPeriod,
  type AskStep,
  type Checked,
} from "@/core/builder/spec/answers";
import { calendar, firstMonth, issueText, ratingButtons, timeButtons } from "./questions";
import { render } from "./template";
import { clockAfter, isoToday, localDay, nextRepeat, nowVar } from "./clock";
import { findWord } from "./words";
import { FRIEND_LINK, stepTargets } from "@/core/builder/spec";
import { cellCode, firstStatus, rowWords, withCalc } from "@/core/builder/spec/cells";
import { runFormula } from "@/core/builder/spec/formula";
import { parseMarkup, shield } from "@/core/builder/spec/markup";
import { builtinBlocks } from "./blocks/index";
import { BOOKED, WAITS, cancelBooking, freedResource, waitsOf } from "./blocks/booking";
import { JOIN } from "./blocks/channel";
import { INVITED_BY } from "./blocks/invite";
import { CODES, freeCodes, spendCodes, stopChasing } from "./blocks/codes";
import { dropOrder } from "./blocks/orders";
import { INVOICES, UNPAID, billKey, transferButton } from "./blocks/pay";
import { unitsOf } from "./blocks/stock";
import { seatsBack, seatsReported } from "./blocks/seats";
import { answerRow, dataLines, hostOf, saveAsOf, SENT, SERVICE_WAIT_MS } from "./blocks/web";
import { jobsOf, keepLater, noteJobs, overlay, savedVar, takeLater } from "./snapshot";
import type {
  Block,
  BotStore,
  Conversation,
  Effects,
  Job,
  Inbound,
  Invoice,
  InFile,
  OutButton,
  OutMenu,
  OutMessage,
  OwnerNote,
  Outbox,
  Row,
  StoredRow,
  Value,
  Vars,
} from "./types";

export { INVOICES };

/** Сколько строк показывает выбор из таблицы за раз: у клавиатуры Telegram есть предел. */
const PICK_PAGE = 20;

/** Задача «удалить сообщения»: вместо шага в ней номера сообщений. */
const ERASE = "!erase:";
/** Страховка: чужой сервис так и не ответил. !service:<шаг>:<номер отправки>. */
const SERVICE = "!service:";
/** Страховка: ИИ так и не ответил. !ai:<о чём>:<шаг>:<номер вопроса>. */
const AI = "!ai:";
/** Вопрос, на который ИИ сейчас отвечает: {id, step, q}. Новое сообщение клиента его сменяет. */
const ASK = "_ask";
/** Сколько раз сегодня спрашивали ИИ для этого клиента: 2026-12-31:5. */
const AI_DAY = "_aiday";
/** Задача «освободилось время»: !wait:<номер ожидания>. */
const WAIT = "!wait:";

/** По сколько строк таблицы читаем для карточек. */
const CARDS_PAGE = 200;

/** Какое меню стоит у клиента под полем ввода. */
const MENU = "_menu";
/** Где клиент был: сообщения с кнопками по порядку, для кнопки «Назад». */
const TRAIL = "_trail";
const TRAIL_MAX = 10;
/** Шаги call, из которых клиент сейчас в общем куске: куда вернуться, когда кусок кончится. */
const RETURN = "_ret";
const RETURN_MAX = 10;
/** Шаг, на котором клиента ждёт напоминание «вы ещё здесь?». */
const NUDGE = "_nudge";
/** Код ссылки, по которой клиент пришёл впервые. */
export const SOURCE = "_src";
/** Когда клиент пришёл впервые и когда писал в последний раз, ISO UTC. */
export const SINCE = "_since";
export const SEEN = "_seen";
/** Шаги, до которых клиент доходил: по ним строится воронка. Каждый шаг один раз. */
export const PATH = "_path";
const PATH_MAX = 300;
/** Отписан от рассылок; остановил бота; закреплён за сотрудником; сколько и чего заплатил. */
export const OFF = "_off";
export const GONE = "_gone";
export const ASSIGNED = "_to";
export const PAID = "_paid";
/** Имя того же в условиях: buyer.n — сколько раз клиент заплатил. */
export const BUYER = "buyer";
/** Номера последних событий чужого сервиса через пробел: повтор запроса клиенту не пишет. */
const SIGNALS = "_signals";
const SIGNALS_MAX = 50;
/** Кнопки «Отписаться» и «Подписаться снова». */
export const SUB_OFF = "sub:off";
export const SUB_ON = "sub:on";
/** События, которые начал не клиент: время, оплата, продавец. */
const NOT_CLIENT = new Set<Inbound["kind"]>([
  "timer",
  "payment",
  "transfer_missing",
  "booking_cancel",
  "row_set",
  "refund",
  "seller_reply",
  "release",
  "service",
  "ai",
  "signal",
]);
/** Столько знаков Telegram принимает в кнопку «Скопировать» и в подсказку поля ввода. */
const COPY_MAX = 256;
const HINT_MAX = 64;

/**
 * Что переживает /start: сроки доступа, выданные ссылки и билеты, брони мест, отложенные
 * задачи и перевод, который ждёт продавца. Без этого клиент, начавший заново, терял бы
 * оплаченное, а его неоплаченная бронь держала бы места вечно.
 */
const KEEP_ON_START = [
  "user",
  "_acc",
  "_granted",
  "_tickets",
  "_hold",
  "_later",
  WAITS,
  "_transfer",
  CODES,
  "_kb",
  MENU,
  BOOKED,
  INVITED_BY,
  NUDGE,
  SOURCE,
  SINCE,
  SEEN,
  PATH,
  OFF,
  GONE,
  ASSIGNED,
  PAID,
  SIGNALS,
  AI_DAY,
  JOIN,
  "tags",
  "calc",
];

/**
 * Анкета, которую клиент сейчас проходит: вопросы по порядку («шаг@кусок.кусок» — из каких общих
 * кусков он задан), что отмечено в текущем вопросе, что исправляют из итога и что уже пришло
 * со страницы.
 */
const ASKS = "_asks";
const PICK = "_pick";
const FIX = "_fix";
const GIVEN = "_given";
const ASKS_MAX = 60;

/** Сколько шагов подряд можно пройти за одно событие: защита от зацикливания. */
export const MAX_STEPS_PER_EVENT = 50;

export interface EngineOptions {
  spec: BotSpec;
  store: BotStore;
  outbox: Outbox;
  blocks?: Record<string, Block>;
  now?: () => Date;
  /** Язык записок продавцу, по умолчанию русский. */
  ownerLang?: Lang;
  /** Пауза перед повтором, если разговор менялся параллельно (подменяется в тестах). */
  sleep?: (ms: number) => Promise<void>;
  /** Случайная ветка: число от 0 до 1 (подменяется в тестах). */
  random?: () => number;
  /** Отправка не удалась. Разговор уже сохранён, остальное отправляется дальше. */
  onSendError?: (e: unknown) => unknown;
  /** Адрес приложений бота внутри чата: места в зале и другие страницы. */
  appBase?: string;
  /** Часовой пояс владельца вида «+05:00»: дата и время в текстах и условиях. */
  utcOffset?: string;
  /** @username бота без «@»: ссылка «позвать друга». */
  botUsername?: string;
}

export type HandleResult =
  | {
      status: "ok";
      sent: number;
      failed: number;
      transfer?: "paid" | "already" | "asked" | "unknown";
      /** Отменила ли запись кнопка продавца. */
      cancelled?: boolean;
      changed?: boolean;
      /** Событие чужого сервиса: знает ли бот этого клиента. */
      known?: boolean;
    }
  /** Разговор успел измениться параллельно (повтор события, двойное нажатие): ничего не отправлено. */
  | { status: "conflict" };

export class EngineError extends Error {}

/** Фраза движка на любом языке бота: клиент мог сменить язык после того, как кнопка появилась. */
/** Подписку на канал и приглашения друзей видит только Telegram. */
const TELEGRAM_ONLY = new Set(["channel.member", "invite.link"]);

const saysLabel = (text: string, label: LocalText) =>
  Object.values(label).some((x) => x === text.trim());

const isRow = (v: Value | Row | undefined): v is Row => typeof v === "object" && v !== null;

export function createEngine(opts: EngineOptions) {
  const { spec, store, outbox } = opts;
  const blocks = { ...builtinBlocks, ...opts.blocks };
  const now = opts.now ?? (() => new Date());
  const owner = OWNER[opts.ownerLang ?? "ru"];
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));

  // Шаги, в которые можно попасть кнопкой: только они принимаются из callback "g:".
  const buttonTargets = new Set<string>();
  for (const step of Object.values(spec.steps))
    if (step.type === "message") step.buttons?.forEach((b) => b.go && buttonTargets.add(b.go));

  /** Карточка в тексте: её первая строка, без оформления. */
  const cardTitle = (text: LocalText): LocalText =>
    Object.fromEntries(
      Object.entries(text).map(([lang, v]) => [lang, parseMarkup(v).text.trim().split("\n")[0]!]),
    );

  // Ответ кнопкой хранится кодом: его сравнивают развилки. Люди видят вариант словами.
  const options = new Map<string, Array<{ value: string; text: LocalText }>>();
  /** Ответы с датами: в базе 2026-12-31, клиенту 31.12.2026. */
  const dates = new Set<string>();
  const periods = new Set<string>();
  /** Известное не спрашиваем и после нового /start. */
  const known = new Set<string>();
  /** Переменные, где лежит строка таблицы: её статусы и списки людям показываем словами. */
  const rowsOf = new Map<string, string>();
  const option = (name: string, ...list: Array<{ value: string; text: LocalText }>) =>
    options.set(name, [...(options.get(name) ?? []), ...list]);
  for (const step of Object.values(spec.steps)) {
    const list = step.type === "poll" ? step.options : step.type === "ask" ? step.choices : null;
    if (list && "saveAs" in step) option(step.saveAs, ...list);
    if (step.type === "ask") {
      if (step.input === "date") dates.add(step.saveAs);
      if (step.input === "period") periods.add(step.saveAs);
      if (step.known) known.add(step.saveAs);
    }
    if ((step.type === "pick" || step.type === "cards") && step.from)
      rowsOf.set(step.saveAs, step.from);
    if (step.type === "block" && step.block === "table.find")
      rowsOf.set(String(step.params?.saveAs), String(step.params?.table));
    if (step.type === "cards")
      option(
        step.saveAs,
        ...(step.items ?? []).map((c) => ({ value: c.value, text: cardTitle(c.text) })),
      );
    if (step.type === "message")
      for (const b of step.buttons ?? [])
        if (b.set) option(b.set.as, { value: b.set.value, text: b.text });
  }
  /** human — для людей: даты словами, а не так, как они лежат в таблице. */
  function worded(vars: Vars, lang: Lang, human = false): Vars {
    const out: Vars = { now: nowVar(now(), opts.utcOffset, lang), ...vars };
    // Счётчик, который ещё не трогали, это ноль, а не пустое место в тексте.
    if (spec.counters)
      out.calc = {
        ...Object.fromEntries(Object.keys(spec.counters).map((k) => [k, 0])),
        ...rowOf(vars, "calc"),
      };
    for (const [name, list] of options) {
      const said = vars[name];
      if (isRow(said)) {
        const picked = list.filter((o) => said[o.value] === true);
        if (picked.length) out[name] = picked.map((o) => translate(o.text, lang)).join(", ");
        continue;
      }
      const found = list.find((o) => o.value === said);
      if (found) out[name] = translate(found.text, lang);
    }
    for (const name of periods) {
      const p = vars[name];
      if (!isRow(p) || typeof p.from !== "string" || typeof p.to !== "string") continue;
      const { from, to } = p;
      out[name] = {
        ...p,
        ...(human ? { from: humanDate(from), to: humanDate(to) } : {}),
        _text: humanPeriod({ from, to }),
      };
    }
    for (const [name, table] of human ? rowsOf : []) {
      const row = vars[name];
      if (isRow(row)) out[name] = rowWords(spec.tables[table], row, lang);
    }
    for (const name of human ? dates : []) {
      const d = vars[name];
      if (typeof d === "string" && /^\d{4}-\d\d-\d\d$/.test(d)) out[name] = humanDate(d);
    }
    return out;
  }
  /** Записка продавцу: на его языке, если бот на нём говорит. */
  const noteLang =
    opts.ownerLang && spec.bot.languages.includes(opts.ownerLang)
      ? opts.ownerLang
      : spec.bot.defaultLanguage;

  function pickLang(code?: string): Lang {
    const short = code?.slice(0, 2) as Lang | undefined;
    return short && spec.bot.languages.includes(short) ? short : spec.bot.defaultLanguage;
  }

  /** Таблицы, в которые пишет готовый блок. */
  const tablesOf = (block: string, param: string, usual: string): Set<string> =>
    new Set(
      Object.values(spec.steps).flatMap((s) => {
        if (s.type !== "block" || s.block !== block) return [];
        const own = s.params?.[param];
        return [typeof own === "string" ? own : usual];
      }),
    );

  const orderTables = [...tablesOf("shop.cart", "ordersTable", "orders")];

  function translate(text: LocalText, lang: Lang): string {
    return text[lang] ?? text[spec.bot.defaultLanguage] ?? Object.values(text)[0] ?? "";
  }

  function menuFor(lang: Lang): OutMenu | null {
    if (!spec.menu) return null;
    const { buttons, hint } = spec.menu;
    return {
      rows: buttonRows(buttons).map((row) => row.map((b) => translate(b.text, lang))),
      ...(hint ? { hint: translate(hint, lang).slice(0, HINT_MAX) } : {}),
    };
  }

  /** Кнопка постоянного меню приходит обычным текстом. Язык клиент мог сменить: ищем во всех. */
  function menuTarget(text: string, lang: Lang): string | undefined {
    const said = text.trim();
    const buttons = spec.menu?.buttons ?? [];
    return (
      buttons.find((b) => translate(b.text, lang).trim() === said) ??
      buttons.find((b) => Object.values(b.text).some((x) => x.trim() === said))
    )?.go;
  }

  const rowOf = (vars: Vars, name: string): Row => {
    const v = vars[name];
    return typeof v === "object" && v !== null ? v : {};
  };

  function conditionValue(c: Condition, conv: Conversation): Value | Row | undefined {
    if (!c.field) return conv.vars[c.var];
    const row =
      c.var === "now"
        ? nowVar(now(), opts.utcOffset, conv.lang)
        : rowOf(conv.vars, c.var === BUYER ? PAID : c.var);
    return row[c.field] ?? (c.var === "calc" ? 0 : undefined);
  }

  function evalCondition(c: Condition, conv: Conversation): boolean {
    const v = conditionValue(c, conv);
    const scalar = v !== null && typeof v === "object" ? null : (v ?? null);
    switch (c.op) {
      case "set":
        return v !== undefined && v !== null && v !== "";
      case "unset":
        return v === undefined || v === null || v === "";
      case "eq":
        return scalar === c.value;
      case "ne":
        return scalar !== c.value;
      case "has":
        return (
          scalar !== null &&
          !!c.value &&
          String(scalar).toLowerCase().includes(String(c.value).toLowerCase())
        );
      default: {
        // Даты храним как 2026-12-31: такие строки сравниваются по порядку.
        const [a, b] =
          typeof c.value === "number"
            ? [typeof scalar === "string" ? parseNumber(scalar) : scalar, c.value]
            : [parseDate(String(scalar ?? "")), parseDate(String(c.value ?? ""))];
        if (a === null || b === null || typeof a !== typeof b) return false;
        if (c.op === "gt") return a > b;
        if (c.op === "gte") return a >= b;
        if (c.op === "lt") return a < b;
        return a <= b;
      }
    }
  }

  /** Шаги общего куска, который начинается с run. */
  const pieces = new Map<string, Set<string>>();
  function piece(run: string): Set<string> {
    const known = pieces.get(run);
    if (known) return known;
    const seen = new Set<string>();
    const queue = [run];
    while (queue.length) {
      const id = queue.pop()!;
      if (seen.has(id) || !Object.hasOwn(spec.steps, id)) continue;
      seen.add(id);
      queue.push(...stepTargets(spec.steps[id]!));
    }
    pieces.set(run, seen);
    return seen;
  }

  async function handle(event: Inbound): Promise<HandleResult> {
    const loaded = await store.getConversation(event.chatId);
    const conv: Conversation = loaded
      ? structuredClone(loaded)
      : {
          chatId: event.chatId,
          lang: pickLang(event.languageCode),
          waiting: null,
          mode: "bot",
          vars: {},
          rev: 0,
        };
    if (event.userName) conv.vars.user = { name: event.userName };
    if (!loaded) conv.vars[SINCE] = now().toISOString();
    if (!NOT_CLIENT.has(event.kind)) {
      conv.vars[SEEN] = now().toISOString();
      // Раз пишет, значит, бота он не останавливал или включил снова.
      delete conv.vars[GONE];
    }

    // Клиент написал ещё раз, не дождавшись ИИ: прежний ответ уже не нужен, вопрос пригодится.
    const prior = conv.vars[ASK] as Row | undefined;
    const said = !NOT_CLIENT.has(event.kind) || (event.kind === "ai" && event.job === "hear");
    if (said) delete conv.vars[ASK];
    const asking = said && prior && prior.step === (conv.waiting ?? "") ? String(prior.q) : "";
    /** С чем клиент попал в шаг «Ответ ИИ»: бот не понял фразу, а это и был вопрос. */
    let asked: string | null = null;

    const nudgeKey = `${event.chatId}:nudge`;
    const fx: Effects = {
      messages: [],
      ownerNotes: [],
      rows: [],
      updates: [],
      jobs: [],
      invites: [],
      invoices: [],
      calls: [],
      asks: [],
      kicks: [],
      joins: [],
      free: [],
      claimed: [],
    };
    const t = (text: LocalText) =>
      render(translate(text, conv.lang), worded(conv.vars, conv.lang, true));
    /** Текст шага с оформлением. Ответы клиента подставляются как есть, без разметки. */
    const rich = (text: LocalText) => compose(conv, text);
    /** Значение для таблицы: одно и то же, на каком бы языке ни говорил клиент. */
    const stored = (tpl: string) => render(tpl, worded(conv.vars, spec.bot.defaultLanguage));
    let noted = 0;
    /** Новым задачам — переменные, какими они были в момент постановки. */
    const note = () => {
      noteJobs(conv, fx.jobs.slice(noted), now());
      noted = fx.jobs.length;
    };
    /** О разговоре с человеком продавцу нужна и кнопка, которая вернёт клиента боту. */
    const toBot = () => ({ buttons: [{ text: owner.toBot, data: `own:bot:${conv.chatId}` }] });
    // За кем закреплён клиент, видно в каждой записке о нём: остальные не отвечают вдвоём.
    const kept = conv.vars[ASSIGNED];
    const keeper = typeof kept === "string" && kept ? `\n${owner.keeper(kept)}` : "";
    const tell = (text: string, about: OwnerNote["about"]) =>
      fx.ownerNotes.push({
        text: about === "chat" ? text + keeper : text,
        about,
        ...(about === "chat" ? toBot() : {}),
      });
    const backToBot = (): OutButton => ({ text: t(SYSTEM.backToBot), data: "home" });
    const user = conv.vars.user;
    const name = user && typeof user === "object" ? user.name : null;
    const who = name ? `${name} (${conv.chatId})` : conv.chatId;
    let cancelled: boolean | undefined;
    /** Поменялась ли строка по просьбе продавца. */
    let changed: boolean | undefined;
    let transfer: "paid" | "already" | "asked" | "unknown" | undefined;
    const say = (text: string, buttons?: OutButton[]) =>
      fx.messages.push({ chatId: conv.chatId, text, ...(buttons?.length ? { buttons } : {}) });

    /** Фраза с суммой: {sum} своё, переменной с таким именем в разговоре нет. */
    const withSum = (text: LocalText, sum: string) =>
      translate(text, conv.lang).replaceAll("{sum}", sum);

    const returns = () =>
      (typeof conv.vars[RETURN] === "string" ? conv.vars[RETURN].split(",") : []).filter(
        (id) => spec.steps[id]?.type === "call",
      );
    function setReturns(list: string[]): void {
      if (list.length) conv.vars[RETURN] = list.slice(-RETURN_MAX).join(",");
      else delete conv.vars[RETURN];
    }
    /** Клиент ушёл из общего куска (в меню, по старой кнопке): возвращать его уже некуда. */
    function leavePieces(id: string): void {
      if (conv.vars[RETURN] === undefined) return;
      const list = id === spec.start ? [] : returns();
      while (list.length) {
        const call = spec.steps[list.at(-1)!];
        if (call?.type === "call" && piece(call.run).has(id)) break;
        list.pop();
      }
      setReturns(list);
    }
    /** Кусок кончился: следующий шаг того, кто его позвал. */
    function comeBack(): string | undefined {
      const list = returns();
      const call = spec.steps[list.pop() ?? ""];
      setReturns(list);
      return call?.type === "call" ? call.next : undefined;
    }

    /** Отметить шаг в пути клиента: воронка считает людей, а не проходы. */
    function passed(id: string): void {
      const path = typeof conv.vars[PATH] === "string" ? conv.vars[PATH].split(",") : [];
      if (path.includes(id) || path.length >= PATH_MAX) return;
      conv.vars[PATH] = [...path, id].join(",");
    }

    async function advance(from: string): Promise<void> {
      let id: string | undefined = from;
      for (let n = 0; id !== undefined; n++) {
        if (n >= MAX_STEPS_PER_EVENT)
          throw new EngineError(`Слишком много шагов подряд, последний «${id}»`);
        const step: Step | undefined = spec.steps[id];
        if (!step) throw new EngineError(`Нет шага «${id}»`);
        conv.waiting = null;
        leavePieces(id);
        passed(id);
        id = await runStep(id, step);
        note();
      }
    }

    /**
     * Цепочка со стороны: пришла оплата или подошло время. Идёт с теми данными, с которыми её
     * поставили, и не ломает разговор, который клиент ведёт сейчас.
     */
    async function runApart(from: string, saved: unknown): Promise<void> {
      const before = conv.waiting;
      const ret = conv.vars[RETURN];
      delete conv.vars[RETURN];
      const back = overlay(conv, saved);
      await advance(from);
      const stopped = conv.waiting ? spec.steps[conv.waiting] : undefined;
      // Вопрос цепочки важнее: клиент ответит на него с данными этого заказа.
      if (stopped && stopped.type !== "message") return;
      if (before === null) return;
      conv.waiting = before;
      if (ret === undefined) delete conv.vars[RETURN];
      else conv.vars[RETURN] = ret;
      back();
    }

    /** Кнопка сообщения для этого клиента. null — делать ей сейчас нечего. */
    function outButton(id: string, b: Button): OutButton | null {
      const copy = b.copy && t(b.copy).trim().slice(0, COPY_MAX);
      if (b.copy && !copy) return null;
      if (b.share && !opts.botUsername) return null;
      const url = b.share
        ? `https://t.me/share/url?${new URLSearchParams({ url: `https://t.me/${opts.botUsername}`, text: t(b.share) })}`
        : b.url;
      const data = b.back ? `back:${id}` : b.set ? `s:${id}:${b.set.value}` : b.go && `g:${b.go}`;
      return {
        text: t(b.text),
        ...(data ? { data } : {}),
        ...(url ? { url } : {}),
        ...(b.app ? { app: b.app } : {}),
        ...(copy ? { copy } : {}),
        ...(b.style ? { style: b.style } : {}),
        ...(b.icon ? { icon: b.icon } : {}),
        ...(b.join === undefined ? {} : { join: b.join }),
      };
    }

    function shownButtons(id: string, step: Extract<Step, { type: "message" }>): OutButton[] {
      const show = (list: Button[]) =>
        list.flatMap((b) => {
          const out = !b.when || evalCondition(b.when, conv) ? outButton(id, b) : null;
          return out ? [out] : [];
        });
      const all = step.buttons ?? [];
      // Ряды считаем по всем кнопкам: скрытая не должна перекинуть соседей в чужой ряд.
      return all.some((b) => b.join !== undefined)
        ? flatRows(buttonRows(all).map(show))
        : show(all);
    }

    const trail = () => (typeof conv.vars[TRAIL] === "string" ? conv.vars[TRAIL].split(",") : []);
    /** Клиент остановился у сообщения с кнопками. Вернулся в пройденное — дальнейший путь забыт. */
    function visit(id: string): void {
      const past = trail();
      const seen = past.indexOf(id);
      const next = seen < 0 ? [...past, id].slice(-TRAIL_MAX) : past.slice(0, seen + 1);
      conv.vars[TRAIL] = next.join(",");
    }
    function goBack(from: string): Promise<void> {
      const past = trail().filter((id) => Object.hasOwn(spec.steps, id));
      const at = past.indexOf(from);
      return advance((at < 0 ? past.at(-1) : past[at - 1]) ?? spec.start);
    }

    /** Поправить нажатое сообщение можно, если ответ на нажатие первый и той же природы. */
    function editing(step: Extract<Step, { type: "message" }>): OutMessage["edit"] {
      const from = event.kind === "callback" ? event.message : undefined;
      if (!step.replace || !from || fx.messages.length || step.album) return undefined;
      // Фото в текст Telegram не превращает.
      return from.media && !step.media ? undefined : { id: from.id };
    }

    const today = isoToday(now(), opts.utcOffset);
    const pressedAt = event.kind === "callback" ? event.message : undefined;

    type Asked = { id: string; ret: string[] };
    const asks = (): Asked[] =>
      (typeof conv.vars[ASKS] === "string" ? conv.vars[ASKS].split(",") : []).flatMap((x) => {
        const [id = "", ret] = x.split("@");
        return spec.steps[id]?.type === "ask" ? [{ id, ret: ret ? ret.split(".") : [] }] : [];
      });
    function setAsks(list: Asked[]): void {
      if (list.length)
        conv.vars[ASKS] = list
          .slice(-ASKS_MAX)
          .map((a) => (a.ret.length ? `${a.id}@${a.ret.join(".")}` : a.id))
          .join(",");
      else delete conv.vars[ASKS];
    }
    /** Клиент начал другое: прошлая анкета, её итог и отметки больше ни при чём. */
    function leaveForm(): void {
      for (const k of [ASKS, PICK, FIX, GIVEN]) delete conv.vars[k];
    }
    const fixing = (): { to: string; done: string[] } | null => {
      const f = conv.vars[FIX];
      return isRow(f) && typeof f.to === "string" && spec.steps[f.to]?.type === "review"
        ? {
            to: f.to,
            done: String(f.done ?? "")
              .split(",")
              .filter(Boolean),
          }
        : null;
    };
    const askOf = (id: string): AskStep | null => {
      const step = Object.hasOwn(spec.steps, id) ? spec.steps[id] : undefined;
      return step?.type === "ask" ? step : null;
    };

    /** Вопрос задан или уже отвечен: встаёт в конец пути. Дошли до него снова — хвост забыт. */
    function record(id: string): void {
      const list = asks();
      const seen = list.findIndex((a) => a.id === id);
      setAsks([...(seen < 0 ? list : list.slice(0, seen)), { id, ret: returns() }]);
    }

    /** Задать вопрос, даже если ответ известен: его исправляют или вернулись к нему. */
    let force: string | null = null;
    function askAt(a: Asked): Promise<void> {
      force = a.id;
      setReturns(a.ret);
      return advance(a.id);
    }

    const answered = (v: Value | Row | undefined) => v !== undefined && v !== null && v !== "";

    async function accept(id: string, step: AskStep, value: Value | Row): Promise<void> {
      conv.vars[step.saveAs] = value;
      delete conv.vars[PICK];
      const fix = fixing();
      if (!fix) return advance(step.next);
      const done = fix.done.includes(id) ? fix.done : [...fix.done, id];
      conv.vars[FIX] = { to: fix.to, done: done.join(",") };
      return catchUp(fix.to, new Set(done));
    }

    /**
     * Ответ исправлен из итога. Идём от первого вопроса молча: отвеченное не спрашиваем, новое
     * (исправление увело в другую ветку) спросим, а из итога пропадёт то, чего на пути больше нет.
     */
    async function catchUp(to: string, done: Set<string>): Promise<void> {
      const old = asks();
      const path: Asked[] = [];
      const inside = [...(old[0]?.ret ?? [])];
      let id: string | undefined = old[0]?.id;
      for (let n = 0; id !== undefined && n < MAX_STEPS_PER_EVENT; n++) {
        const step: Step | undefined = spec.steps[id];
        if (!step) break;
        if (step.type === "review") {
          setAsks(path);
          setReturns(inside);
          return advance(id);
        }
        if (step.type === "ask") {
          if (!done.has(id) && !(step.known && answered(conv.vars[step.saveAs]))) {
            setAsks(path);
            setReturns(inside);
            return advance(id);
          }
          if (path.some((a) => a.id === id)) break;
          path.push({ id, ret: [...inside] });
          id = step.next;
          continue;
        }
        id = await passBy(id, step, inside);
      }
      // Пути по ответам не нашлось: показываем итог с тем, что есть.
      setAsks(old);
      return advance(to);
    }

    /** Куда ведёт уже пройденный шаг. Ничего не отправляет и второй раз не записывает. */
    async function passBy(id: string, step: Step, inside: string[]): Promise<string | undefined> {
      switch (step.type) {
        case "branch":
        case "choose":
        case "tag":
          return runStep(id, step);
        case "calc":
          // Сумму по новым ответам пересчитываем, а счётчик «плюс один» второй раз не растёт.
          return step.expr.includes(`calc.${step.set}`) ? step.next : runStep(id, step);
        case "call":
          inside.push(id);
          return step.run;
        case "end": {
          const call = spec.steps[inside.pop() ?? ""];
          return call?.type === "call" ? call.next : undefined;
        }
        case "message": {
          if (step.next) return step.next;
          return step.buttons?.find((b) => b.set && conv.vars[b.set.as] === b.set.value)?.go;
        }
        case "cards":
        case "pick":
        case "poll":
          return answered(conv.vars[step.saveAs]) ? step.next : undefined;
        case "random":
          return undefined;
        default:
          return "next" in step ? step.next : undefined;
      }
    }

    /** «Назад» под вопросом. */
    async function askBack(id: string): Promise<void> {
      delete conv.vars[PICK];
      const list = asks();
      const at = list.findIndex((a) => a.id === id);
      const fix = fixing();
      if (fix?.done.includes(id)) return advance(fix.to);
      const prev = at < 0 ? list.at(-1) : list[at - 1];
      if (prev) return askAt(prev);
      if (fix) return advance(fix.to);
      leaveForm();
      return goBack(id);
    }

    /** Отмеченное в вопросе, который ещё не закончен. */
    const picked = (id: string): Row => {
      const p = conv.vars[PICK];
      return isRow(p) && p._step === id ? p : { _step: id };
    };

    const phrase = (text: LocalText) => translate(text, conv.lang);
    const canBack = (id: string, step: AskStep) =>
      !!step.back && (asks()[0]?.id !== id || trail().length > 0 || !!fixing());
    /** «Назад» и «Пропустить» под вопросом. */
    function extras(id: string, step: AskStep): OutButton[] {
      const list: OutButton[] = [
        ...(canBack(id, step) ? [{ text: phrase(SYSTEM.back), data: `c:${id}:back` }] : []),
        ...(step.skip ? [{ text: phrase(SYSTEM.skip), data: `c:${id}:skip` }] : []),
      ];
      return list.map((b, i) => ({ ...b, join: i > 0 }));
    }

    /** Кнопки вопроса. month — какой месяц открыт в календаре. */
    function askButtons(id: string, step: AskStep, month?: string): OutButton[] {
      const data = (x: string) => `c:${id}:${x}`;
      const own = (): OutButton[] => {
        switch (step.input) {
          case "choice":
            return (step.choices ?? []).map((c, i) => ({ text: t(c.text), data: data(String(i)) }));
          case "many": {
            const on = picked(id);
            return [
              ...(step.choices ?? []).map((c, i) => ({
                text: `${on[c.value] ? "✅ " : ""}${t(c.text)}`,
                data: data(String(i)),
              })),
              { text: phrase(SYSTEM.done), data: data("ok"), style: "primary" as const },
            ];
          }
          case "rating":
            return ratingButtons(step, data);
          case "time":
            return timeButtons(step, data);
          case "date":
          case "period": {
            if (step.input === "date" && !step.calendar) return [];
            const from = picked(id).from;
            return calendar(step, {
              month:
                month ?? (typeof from === "string" ? from.slice(0, 7) : firstMonth(step, today)),
              today,
              lang: conv.lang,
              data,
              ...(typeof from === "string" ? { from } : {}),
            });
          }
          default:
            return [];
        }
      };
      const main = own();
      const more = extras(id, step);
      // Свои ряды только там, где они нужны: обычный выбор остаётся по одной кнопке.
      return main.some((b) => b.join !== undefined) || more.length > 1
        ? [...main.map((b) => ({ ...b, join: b.join ?? false })), ...more]
        : [...main, ...more.map(({ join: _, ...b }) => b)];
    }

    /** Кнопка под полем ввода у вопросов о номере и месте. */
    /** Свой номер подтверждает только Telegram: в других каналах клиент его пишет. */
    const ownPhone = (step: AskStep) =>
      step.input === "phone" && !!step.own && channelOf(conv.chatId) === "telegram";

    function requestOf(id: string, step: AskStep): OutMessage["request"] {
      if (step.input !== "phone" && step.input !== "location") return undefined;
      const more = extras(id, step).map((b) => b.text);
      return {
        ...(step.input === "phone"
          ? { kind: "contact", text: phrase(SYSTEM.sharePhone) }
          : { kind: "location", text: phrase(SYSTEM.shareLocation) }),
        ...(more.length ? { more } : {}),
      };
    }

    function showAsk(
      id: string,
      step: AskStep,
      how: { month?: string; edit?: boolean } = {},
    ): void {
      const request = requestOf(id, step);
      const buttons = request ? [] : askButtons(id, step, how.month);
      const body = rich(step.text);
      const from = step.input === "period" ? picked(id).from : undefined;
      fx.messages.push({
        chatId: conv.chatId,
        ...body,
        ...(typeof from === "string"
          ? { text: `${body.text}\n\n${humanDate(from)} – …\n${phrase(SYSTEM.lastDay)}` }
          : {}),
        ...(buttons.length ? { buttons } : {}),
        ...(request ? { request } : {}),
        ...(how.edit && pressedAt ? { edit: { id: pressedAt.id } } : {}),
      });
    }

    /** Ответ не подошёл: словами владельца, а без них своими. */
    function refuse(id: string, step: AskStep, why: Extract<Checked<unknown>, { ok: false }>) {
      const request = requestOf(id, step);
      const own = ownPhone(step) ? phrase(SYSTEM.ownPhoneOnly) : null;
      fx.messages.push({
        chatId: conv.chatId,
        text: step.error ? t(step.error) : (own ?? issueText(why.issue, conv.lang, why.n)),
        ...(request ? { request } : {}),
      });
    }

    /** Нажата кнопка под вопросом, который ждёт ответа. */
    async function onAskButton(id: string, step: AskStep, code: string): Promise<void> {
      if (code === "back") return step.back ? askBack(id) : undefined;
      if (code === "skip") return step.skip ? accept(id, step, null) : undefined;
      const month = /^m(\d{4}-\d\d)$/.exec(code)?.[1];
      const day = /^d(\d{4}-\d\d-\d\d)$/.exec(code)?.[1];
      const time = /^t(\d\d)(\d\d)$/.exec(code);
      const n = /^\d{1,3}$/.test(code) ? Number(code) : null;
      if (month && (step.input === "date" || step.input === "period"))
        return showAsk(id, step, { month, edit: true });
      if (day && step.input === "period") {
        const from = picked(id).from;
        if (typeof from !== "string") {
          const r = checkPeriod(step, day, day, today);
          if (!r.ok) return refuse(id, step, r);
          conv.vars[PICK] = { _step: id, from: day };
          return showAsk(id, step, { month: day.slice(0, 7), edit: true });
        }
        const r = checkPeriod(step, from <= day ? from : day, from <= day ? day : from, today);
        return r.ok ? accept(id, step, r.value) : refuse(id, step, r);
      }
      if (step.input === "photos" && code === "ok") {
        const { _step, ...got } = picked(id);
        const { min } = countLimits(step);
        return Number(got.count ?? 0) < min
          ? refuse(id, step, { ok: false, issue: "tooFew", n: min })
          : accept(id, step, got);
      }
      if (step.input === "many") {
        const on = picked(id);
        if (code === "ok") {
          const r = checkMany(step, Object.keys(on));
          return r.ok ? accept(id, step, r.value) : refuse(id, step, r);
        }
        const choice = n === null ? undefined : step.choices?.[n];
        if (!choice) return;
        const next = { ...on };
        if (next[choice.value]) delete next[choice.value];
        else {
          const { max } = countLimits(step);
          if (Object.keys(on).length - 1 >= max)
            return refuse(id, step, { ok: false, issue: "tooMany", n: max });
          next[choice.value] = true;
        }
        conv.vars[PICK] = next;
        return showAsk(id, step, { edit: true });
      }
      if (step.input === "choice") {
        const choice = n === null ? undefined : step.choices?.[n];
        return choice ? accept(id, step, choice.value) : undefined;
      }
      const said =
        step.input === "date" && day
          ? day
          : step.input === "time" && time
            ? `${time[1]}:${time[2]}`
            : step.input === "rating" && n !== null
              ? String(n)
              : null;
      if (said === null) return;
      const r = checkText(step, said, today);
      return r.ok ? accept(id, step, r.value) : refuse(id, step, r);
    }

    /** Как ответ выглядит в итоге анкеты. */
    function answerText(step: AskStep, vars: Vars): string {
      const v = vars[step.saveAs];
      if (!answered(v)) return "—";
      if (!isRow(v)) return String(v);
      if (typeof v._text === "string") return v._text;
      if (step.input === "photos")
        return phrase(SYSTEM.photosCount).replace("{n}", String(v.count));
      return typeof v.map === "string" ? v.map : "📎";
    }
    const question = (step: AskStep): string => {
      const line = rich(step.text).text.trim().split("\n")[0]!;
      return line.length > 60 ? `${line.slice(0, 59)}…` : line;
    };

    function showReview(id: string, step: Extract<Step, { type: "review" }>, edit = false): void {
      const list = asks().flatMap((a) => askOf(a.id) ?? []);
      const vars = worded(conv.vars, conv.lang, true);
      // Всё должно войти в одно сообщение: длинные ответы укорачиваем тем сильнее, чем их больше.
      const room = Math.max(30, Math.floor(3000 / Math.max(1, list.length)) - 65);
      const { text, marks = [] } = rich(step.text);
      let out = text;
      const bold: NonNullable<OutMessage["marks"]> = [];
      for (const q of list) {
        const said = answerText(q, vars);
        const title = question(q);
        out += "\n\n";
        bold.push({ type: "bold", offset: out.length, length: title.length });
        out += `${title}\n${said.length > room ? `${said.slice(0, room - 1)}…` : said}`;
      }
      fx.messages.push({
        chatId: conv.chatId,
        text: out,
        marks: [...marks, ...bold],
        buttons: [
          {
            text: step.ok ? t(step.ok) : phrase(SYSTEM.allRight),
            data: `r:${id}:ok`,
            style: "success",
          },
          ...(list.length ? [{ text: phrase(SYSTEM.change), data: `r:${id}:edit` }] : []),
        ],
        ...(edit && pressedAt ? { edit: { id: pressedAt.id } } : {}),
      });
      conv.waiting = id;
    }

    async function onReview(
      id: string,
      step: Extract<Step, { type: "review" }>,
      code: string,
    ): Promise<void> {
      const list = asks();
      if (code === "ok") {
        leaveForm();
        return advance(step.next);
      }
      if (code === "show") return showReview(id, step, true);
      if (code === "edit")
        return void fx.messages.push({
          chatId: conv.chatId,
          text: phrase(SYSTEM.whatToChange),
          buttons: [
            ...list.map((a, i) => ({ text: question(askOf(a.id)!), data: `r:${id}:${i}` })),
            { text: phrase(SYSTEM.back), data: `r:${id}:show` },
          ],
          ...(pressedAt ? { edit: { id: pressedAt.id } } : {}),
        });
      const a = /^\d{1,2}$/.test(code) ? list[Number(code)] : undefined;
      if (!a) return;
      conv.vars[FIX] = { to: id, done: list.map((x) => x.id).join(",") };
      return askAt(a);
    }

    function showForm(id: string, step: Extract<Step, { type: "form" }>): void {
      fx.messages.push({
        chatId: conv.chatId,
        ...rich(step.text),
        request: {
          kind: "web_app",
          text: step.button ? t(step.button) : phrase(SYSTEM.openForm),
          url: `${opts.appBase}/form?lang=${encodeURIComponent(conv.lang)}`,
          more: [phrase(SYSTEM.answerHere)],
        },
      });
      conv.waiting = id;
    }

    /** Ответы со страницы. Что не подошло, бот переспросит в чате; остальное второй раз не спросит. */
    async function onForm(id: string, data: string): Promise<void> {
      let said: Record<string, unknown> = {};
      try {
        const raw = (JSON.parse(data) as { answers?: unknown } | null)?.answers;
        if (typeof raw === "object" && raw) said = raw as Record<string, unknown>;
      } catch {
        // Страница такого не пришлёт: спросим всё в чате.
      }
      const given: string[] = [];
      for (const q of formSteps(spec, id)) {
        const empty = !Object.hasOwn(said, q.id) || said[q.id] === "" || said[q.id] === null;
        if (empty && !q.step.skip) continue;
        const r: Checked<Value | Row> = empty
          ? { ok: true, value: null }
          : checkPage(q.step, said[q.id], today);
        if (!r.ok) continue;
        conv.vars[q.step.saveAs] = r.value;
        given.push(q.id);
      }
      if (given.length) conv.vars[GIVEN] = given.join(",");
      const step = spec.steps[id];
      if (step?.type === "form") await advance(step.next);
    }

    /** Выполняет шаг. Возвращает следующий шаг или undefined, если надо остановиться. */
    async function runStep(id: string, step: Step): Promise<string | undefined> {
      switch (step.type) {
        case "message": {
          const buttons = shownButtons(id, step);
          const edit = editing(step);
          fx.messages.push({
            chatId: conv.chatId,
            ...rich(step.text),
            ...(buttons.length ? { buttons } : {}),
            ...(step.columns ? { columns: step.columns } : {}),
            ...(step.media ? { media: step.media } : {}),
            ...(step.album
              ? {
                  album: step.album.map(({ caption, ...m }) => ({
                    ...m,
                    ...(caption ? rich(caption) : {}),
                  })),
                }
              : {}),
            ...(edit ? { edit } : {}),
            ...(step.typing && !edit ? { typing: step.typing } : {}),
            ...(step.pin ? { pin: true } : {}),
            ...(step.deleteAfter
              ? { deleteAt: new Date(now().getTime() + step.deleteAfter * 60_000).toISOString() }
              : {}),
          });
          if (step.next) return step.next;
          if (buttons.some((b) => b.data)) {
            conv.waiting = id;
            visit(id);
          }
          return undefined;
        }
        case "place":
          fx.messages.push({
            chatId: conv.chatId,
            text: "",
            place: {
              lat: step.lat,
              lng: step.lng,
              ...(step.title && step.address
                ? { title: t(step.title), address: t(step.address) }
                : {}),
            },
          });
          return step.next;
        case "contact":
          fx.messages.push({
            chatId: conv.chatId,
            text: "",
            contact: { phone: step.phone, name: step.name },
          });
          return step.next;
        case "cards": {
          if (await showCard(id, step, 0)) return undefined;
          if (step.empty) return step.empty;
          say(translate(SYSTEM.emptyList, conv.lang));
          return undefined;
        }
        case "ask": {
          const again = force === id;
          force = null;
          record(id);
          const given = String(conv.vars[GIVEN] ?? "").split(",");
          if (!again && given.includes(id)) {
            const left = given.filter((x) => x !== id);
            if (left.length) conv.vars[GIVEN] = left.join(",");
            else delete conv.vars[GIVEN];
            return step.next;
          }
          const was = conv.vars[step.saveAs];
          if (!again && step.known && answered(was)) return step.next;
          delete conv.vars[PICK];
          // Галочки исправляют, а не ставят заново.
          if (again && step.input === "many" && isRow(was)) conv.vars[PICK] = { ...was, _step: id };
          showAsk(id, step);
          conv.waiting = id;
          return undefined;
        }
        case "review":
          delete conv.vars[FIX];
          showReview(id, step);
          return undefined;
        case "form":
          // Без страниц или когда на странице нечего спросить, спрашиваем в чате.
          if (!opts.appBase || !formSteps(spec, id).length) return step.next;
          showForm(id, step);
          return undefined;
        case "poll":
          fx.messages.push({
            chatId: conv.chatId,
            text: t(step.text),
            poll: {
              step: id,
              options: step.options.map((o) => t(o.text)),
              ...(step.correct !== undefined ? { correct: step.correct } : {}),
              ...(step.explanation ? { explanation: t(step.explanation) } : {}),
            },
          });
          conv.waiting = id;
          return undefined;
        case "pick": {
          if (await showPick(id, step, 0)) return undefined;
          if (step.empty) return step.empty;
          say(translate(SYSTEM.emptyList, conv.lang));
          return undefined;
        }
        case "branch":
          return evalCondition(step.if, conv) ? step.then : step.else;
        case "choose": {
          const hit = step.cases.find((c) =>
            c.mode === "any"
              ? c.if.some((x) => evalCondition(x, conv))
              : c.if.every((x) => evalCondition(x, conv)),
          );
          return hit?.go ?? step.else;
        }
        case "random": {
          let at = (opts.random ?? Math.random)() * step.options.reduce((n, o) => n + o.share, 0);
          return (step.options.find((o) => (at -= o.share) < 0) ?? step.options.at(-1)!).go;
        }
        case "tag": {
          const tags = { ...rowOf(conv.vars, "tags") };
          for (const x of step.remove ?? []) delete tags[x];
          for (const x of step.add ?? []) tags[x] = true;
          conv.vars.tags = tags;
          return step.next;
        }
        case "calc": {
          const value = runFormula(step.expr, worded(conv.vars, conv.lang));
          if (value === null) throw new EngineError(`Шаг «${id}»: формула не читается`);
          conv.vars.calc = { ...rowOf(conv.vars, "calc"), [step.set]: value };
          return step.next;
        }
        case "call": {
          const list = returns();
          // Кусок, позвавший сам себя, не копит возвраты.
          const seen = list.indexOf(id);
          setReturns([...(seen < 0 ? list : list.slice(0, seen)), id]);
          return step.run;
        }
        case "save": {
          const row: Row = {};
          for (const [field, tpl] of Object.entries(step.values))
            row[field] = cellCode(spec.tables[step.table]?.fields[field], stored(tpl));
          // Чья это строка: по ней её видно в карточке клиента, и ему можно написать о ней.
          row.chat_id ??= conv.chatId;
          // Номер нужен, чтобы строку потом могли поменять бот и продавец.
          row.id ??= `r${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;
          for (const [f, v] of Object.entries(firstStatus(spec.tables[step.table]))) row[f] ||= v;
          fx.rows.push({ table: step.table, row });
          return step.next;
        }
        case "notify_owner": {
          const sent = step.photo ? conv.vars[step.photo] : undefined;
          const file = isRow(sent) ? sent : {};
          const photos = Array.from({ length: Number(file.count ?? 0) }, (_, i) =>
            String(file[`f${i + 1}`] ?? ""),
          ).filter(Boolean);
          const media = file.kind === "document" ? ("document" as const) : ("photo" as const);
          fx.ownerNotes.push({
            text: render(translate(step.text, noteLang), worded(conv.vars, noteLang, true)),
            ...(photos.length
              ? { photos }
              : typeof file.msg === "number"
                ? { forward: file.msg }
                : typeof file.file_id === "string"
                  ? { media: { kind: media, url: file.file_id } }
                  : {}),
          });
          return step.next;
        }
        case "handoff":
          fx.messages.push({
            chatId: conv.chatId,
            ...rich(step.text),
            buttons: [backToBot()],
          });
          conv.mode = "operator";
          tell(owner.handoff(who), "chat");
          return undefined;
        case "block":
          return runBlock(id, step);
        case "schedule": {
          const base = step.at === "now" ? now().getTime() : Date.parse(render(step.at, conv.vars));
          if (Number.isNaN(base))
            throw new EngineError(`Шаг «${id}»: не удалось понять время «${step.at}»`);
          // Без своего ключа у каждой даты своё напоминание: вторая запись не снимает первое.
          const own = step.at === "now" ? id : `${id}:${base / 60_000}`;
          const key = `${conv.chatId}:${step.key ? render(step.key, conv.vars) : own}`;
          const first = clockAfter(
            new Date(base + step.offsetMinutes * 60_000),
            opts.utcOffset,
            step.time,
            step.weekday,
          );
          const day = localDay(first, opts.utcOffset);
          const soon = first.getTime() > now().getTime();
          const at =
            soon || !step.repeat
              ? first
              : nextRepeat(first, step.repeat, now(), opts.utcOffset, day);
          // Время уже прошло: напоминание за сутки до записи на сегодня не шлём.
          if (at.getTime() <= now().getTime()) return step.next;
          fx.jobs.push({
            op: "put",
            job: { key, chatId: conv.chatId, step: step.run, at: at.toISOString() },
          });
          if (step.repeat) {
            note();
            keepLater(conv, key, {
              every: { id, day, ...(step.times ? { left: step.times - 1 } : {}) },
            });
          }
          return step.next;
        }
        case "unschedule":
          for (const key of jobsOf(conv, `${conv.chatId}:${render(step.key, conv.vars)}`))
            fx.jobs.push({ op: "cancel", key });
          return step.next;
        case "end":
          if (step.text) fx.messages.push({ chatId: conv.chatId, ...rich(step.text) });
          return comeBack();
      }
    }

    /** Страница строк кнопками. false — показывать нечего. */
    async function showPick(
      id: string,
      step: Extract<Step, { type: "pick" }>,
      offset: number,
    ): Promise<boolean> {
      const found = await store.listRecords(step.from, { offset, limit: PICK_PAGE + 1 });
      if (!found.length) return false;
      const buttons: OutButton[] = found.slice(0, PICK_PAGE).map((r) => ({
        text: String(r.row[step.label] ?? ""),
        data: `p:${id}:${r.id}`,
      }));
      if (found.length > PICK_PAGE)
        buttons.push({ text: t(SYSTEM.more), data: `m:${id}:${offset + PICK_PAGE}` });
      fx.messages.push({ chatId: conv.chatId, ...rich(step.text), buttons });
      conv.waiting = id;
      return true;
    }

    /** Вопрос уйдёт к ИИ после сохранения разговора. false — на сегодня у клиента хватит. */
    function askAi(job: AskJob, step: string): boolean {
      const [day, n] = String(conv.vars[AI_DAY] ?? "").split(":");
      const used = day === today ? Number(n) : 0;
      if (used >= ASKS_A_DAY) return false;
      conv.vars[AI_DAY] = `${today}:${used + 1}`;
      const id = `${conv.chatId}-${(loaded?.rev ?? 0) + 1}-a${fx.asks.length}`;
      fx.asks.push({ ...job, id, chatId: conv.chatId, step });
      if (job.job !== "hear") conv.vars[ASK] = { id, step, q: job.question };
      return true;
    }

    async function runBlock(
      id: string,
      step: Extract<Step, { type: "block" }>,
      input?: Inbound,
    ): Promise<string | undefined> {
      const block = blocks[step.block];
      if (!block) throw new EngineError(`Неизвестный блок «${step.block}»`);
      if (TELEGRAM_ONLY.has(step.block) && channelOf(conv.chatId) !== "telegram") {
        if (opts.botUsername)
          say(t(SYSTEM.onlyTelegram).replace("{link}", `https://t.me/${opts.botUsername}`));
        return step.onFail;
      }
      const outcome = await block.run(
        {
          conv,
          store,
          effects: fx,
          owner,
          askAi: (job) => askAi(job, id),
          asking,
          keepAsk: () => {
            if (!prior) return false;
            conv.vars[ASK] = prior;
            return true;
          },
          asked: input ? null : asked,
          params: step.params ?? {},
          tables: spec.tables,
          step: id,
          blockParams: (other) => {
            const s = Object.hasOwn(spec.steps, other) ? spec.steps[other] : undefined;
            return s?.type === "block" ? (s.params ?? {}) : null;
          },
          findRow: async (name, fits) => {
            const table = rowsOf.get(name);
            for (let offset = 0; table; offset += 200) {
              const page = await store.listRecords(table, { offset, limit: 200 });
              const found = page.find((r) => fits(r.row));
              if (found) return found.row;
              if (page.length < 200) break;
            }
            return null;
          },
          t: (x) => t(x),
          stored,
          now: now(),
          today,
          orderTables,
          callback: (payload) => `b:${id}:${payload}`,
          hop: event.kind === "service" ? event.hop : 0,
          isMember: (channel, userId) => outbox.isMember(channel, userId),
          who,
          appBase: opts.appBase ?? null,
          botLink: opts.botUsername ? `https://t.me/${opts.botUsername}` : null,
        },
        input,
      );
      note();
      if (outcome === "wait") {
        conv.waiting = id;
        return undefined;
      }
      if (outcome === "stop") return undefined;
      if (outcome === "fail") return step.onFail;
      if (outcome === "paid") return settledByCode(step);
      return step.next;
    }

    /**
     * Продавец правит строку клиента. Строку читаем заново под версией разговора: повторное
     * нажатие видит уже новый статус и второго сообщения не шлёт.
     */
    async function setRow(ev: Extract<Inbound, { kind: "row_set" }>): Promise<boolean> {
      const row = (await store.findRows(ev.table, ev.id))[0];
      if (!row) return false;
      const set = Object.fromEntries(
        Object.entries(ev.set).filter(([k, v]) => (row[k] ?? null) !== v),
      );
      if (!Object.keys(set).length) return false;
      const units = unitsOf(row);
      // Отмена записи из таблицы: то же, что кнопка «Отменить», время снова свободно.
      const booked = set.status === "cancelled" && cancelBooking(conv, fx, ev.id, "seller", now());
      const slot = String(row.key ?? "").startsWith("booking:");
      // Товар и время отменённого уже свободны для других: вернуть такую строку в работу нельзя.
      if ((units.length || slot) && "status" in set && row.status === "cancelled") return false;
      if (units.length && "status" in set) {
        if (set.status === "cancelled") fx.free.push(...units);
      }
      const table = spec.tables[ev.table];
      fx.updates.push({ table: ev.table, id: ev.id, set });
      const now_ = rowWords(table, withCalc(table, { ...row, ...set }), conv.lang);
      for (const [key, v] of Object.entries(set)) {
        const to = table?.fields[key]?.options?.find((o) => o.value === v);
        if (table?.fields[key]?.type !== "status" || !to?.say) continue;
        const src = render(
          translate(to.say, conv.lang),
          { ...worded(conv.vars, conv.lang, true), row: now_ },
          shield,
        );
        const { text, marks } = parseMarkup(src);
        fx.messages.push({ chatId: conv.chatId, text, ...(marks.length ? { marks } : {}) });
      }
      if (booked && !fx.messages.length) say(`${t(SYSTEM.bookingCancelled)}: ${booked}.`);
      return true;
    }

    /** Счёт целиком покрыл код или сертификат: в журнале ноль, а выдача такая же, как после денег. */
    async function settledByCode(step: Extract<Step, { type: "block" }>) {
      const row = fx.rows.filter((r) => r.table === INVOICES).at(-1)!.row;
      if (!spec.payments) throw new EngineError("В спецификации нет раздела payments");
      const id = String(row.id);
      const payment: Row = {
        id: `code-${id}`,
        amount: 0,
        currency: row.currency ?? null,
        provider: "code",
        product: row.product ?? null,
        invoice_id: id,
        status: "paid",
      };
      await settle(row, 0);
      conv.vars.payment = payment;
      fx.rows.push({
        table: spec.payments.table,
        row: {
          ...payment,
          code: row.code ?? null,
          gift: row.gift ?? 0,
          chat_id: conv.chatId,
          at: now().toISOString(),
        },
      });
      countPaid(String(row.currency), 0);
      tell(owner.paidByCode(who, String(row.title), String(row.code)), "money");
      const own = step.params?.onPaid;
      return typeof own === "string" && Object.hasOwn(spec.steps, own) ? own : spec.payments.onPaid;
    }

    /** Счёт оплачен: код потрачен, у сертификата новый остаток, заказ сменил статус. */
    async function settle(inv: Row, rest: number): Promise<void> {
      const id = String(inv.id);
      stopChasing({ conv, effects: fx }, id);
      const left = Number(inv.gift_left ?? 0);
      if (inv.gift && typeof inv.gift_table === "string")
        fx.updates.push({
          table: inv.gift_table,
          id: String(inv.code),
          set: { left, status: left > 0 ? "active" : "used" },
        });
      spendCodes({ conv, effects: fx }, id, left > 0);
      if (typeof inv.order_id !== "string") return;
      for (const table of orderTables)
        if ((await store.findRows(table, inv.order_id)).length)
          fx.updates.push({
            table,
            id: inv.order_id,
            set: rest > 0 ? { status: "prepaid", rest } : { status: "paid" },
          });
    }

    function countPaid(currency: string, amount: number, by = 1): void {
      const { n, ...sums } = rowOf(conv.vars, PAID);
      const times = Math.max(0, Number(n ?? 0) + by);
      conv.vars[PAID] = {
        ...sums,
        ...(times ? { n: times } : {}),
        [currency]: Number(sums[currency] ?? 0) + amount,
        ...(by > 0 ? { at: now().toISOString() } : {}),
      };
    }

    /** Срок неоплаченного счёта: напомнить или отменить. Оплаченный и закрытый не трогаем. */
    async function onUnpaid(what: string, id: string): Promise<void> {
      const inv = (await store.findRows(INVOICES, id))[0];
      if (!inv || inv.chat_id !== conv.chatId || !["open", "missing"].includes(String(inv.status)))
        return;
      const sum = money(Number(inv.amount), String(inv.currency));
      if (what === "remind") {
        const text = withSum(SYSTEM.unpaidRemind, sum);
        if (inv.method === "transfer") say(`${text}\n${String(inv.to)}`, [transferButton(t, id)]);
        else {
          say(text);
          fx.invoices.push(invoiceOf(inv));
        }
        return;
      }
      fx.updates.push({ table: INVOICES, id, set: { status: "expired" } });
      if (typeof inv.order_id === "string")
        await dropOrder({ store, effects: fx, orderTables }, inv.order_id);
      freeCodes({ conv, effects: fx }, id);
      if (conv.vars._transfer === id) delete conv.vars._transfer;
      // Стоял на этом же счёте: ждать оплаты больше нечего.
      const step = conv.waiting ? spec.steps[conv.waiting] : undefined;
      if (step?.type === "block" && step.block === "pay.transfer") conv.waiting = null;
      say(withSum(SYSTEM.unpaidOver, sum));
    }

    const invoiceOf = (inv: Row): Invoice => ({
      id: String(inv.id),
      chatId: conv.chatId,
      product: String(inv.product),
      title: String(inv.title ?? inv.product),
      description: String(inv.description ?? inv.title ?? inv.product),
      amount: Number(inv.amount),
      currency: String(inv.currency),
      provider: String(inv.provider),
      ...(inv.monthly === true ? { monthly: true as const } : {}),
    });

    /** Продавец получил остаток после предоплаты: заказ оплачен целиком. */
    async function recordRest(ev: Extract<Inbound, { kind: "payment" }>): Promise<boolean> {
      const id = String(ev.invoiceId);
      const inv = (await store.findRows(INVOICES, id))[0];
      if (!spec.payments || !inv || inv.chat_id !== conv.chatId || inv.status !== "paid")
        return false;
      if (Number(inv.rest ?? 0) !== ev.amount || !(ev.amount > 0)) return false;
      fx.updates.push({ table: INVOICES, id, set: { rest: 0 } });
      if (typeof inv.order_id === "string")
        for (const table of orderTables)
          if ((await store.findRows(table, inv.order_id))[0]?.status !== "cancelled")
            fx.updates.push({ table, id: inv.order_id, set: { status: "paid", rest: 0 } });
      fx.rows.push({
        table: spec.payments.table,
        row: {
          id: ev.paymentId,
          amount: ev.amount,
          currency: ev.currency,
          provider: ev.provider,
          product: inv.product ?? null,
          invoice_id: id,
          status: "paid",
          chat_id: conv.chatId,
          at: now().toISOString(),
          ...(ev.confirmedBy ? { confirmed_by: ev.confirmedBy } : {}),
        },
      });
      countPaid(ev.currency, ev.amount, 0);
      say(withSum(SYSTEM.restPaid, money(ev.amount, ev.currency)));
      return true;
    }

    /** Возврат денег: строка в журнале с минусом, оплата и заказ помечены, клиент знает. */
    async function onRefund(ev: Extract<Inbound, { kind: "refund" }>): Promise<boolean> {
      if (!spec.payments) return false;
      const table = spec.payments.table;
      const pay = (await store.findRows(table, ev.paymentId)).find(
        (r) => r.provider === ev.provider && r.chat_id === conv.chatId,
      );
      const got = Number(pay?.amount ?? 0);
      const before = Number(pay?.refunded ?? 0);
      if (!pay || pay.status === "refund" || before !== ev.was) return false;
      if (!(ev.amount > 0) || before + ev.amount > got) return false;
      const total = Math.round((before + ev.amount) * 100) / 100;
      const full = total >= got;
      const currency = String(pay.currency);
      fx.updates.push({ table, id: ev.paymentId, set: { refunded: total } });
      fx.rows.push({
        table,
        row: {
          id: `refund-${ev.paymentId}-${total}`,
          amount: -ev.amount,
          currency,
          provider: ev.provider,
          product: pay.product ?? null,
          invoice_id: pay.invoice_id ?? null,
          status: "refund",
          chat_id: conv.chatId,
          at: now().toISOString(),
          confirmed_by: ev.by,
        },
      });
      const inv = pay.invoice_id
        ? (await store.findRows(INVOICES, String(pay.invoice_id)))[0]
        : undefined;
      if (full && inv && pay.status === "paid") {
        fx.updates.push({ table: INVOICES, id: String(inv.id), set: { status: "refunded" } });
        if (typeof inv.order_id === "string")
          for (const t0 of orderTables)
            if ((await store.findRows(t0, inv.order_id))[0]?.status !== "cancelled")
              fx.updates.push({ table: t0, id: inv.order_id, set: { status: "refunded" } });
      }
      if (pay.status === "paid") countPaid(currency, -ev.amount, full ? -1 : 0);
      say(withSum(SYSTEM.refunded, money(ev.amount, currency)));
      return true;
    }

    /** Ответ приложения внутри чата достаётся только блоку, который его ждёт. */
    async function onWebApp(data: string): Promise<void> {
      const waiting = conv.waiting ? spec.steps[conv.waiting] : undefined;
      if (waiting?.type === "form") return onForm(conv.waiting!, data.slice(0, 4096));
      if (waiting?.type !== "block") return void say(translate(SYSTEM.pressButton, conv.lang));
      const next = await runBlock(conv.waiting!, waiting, {
        kind: "web_app",
        chatId: conv.chatId,
        data: data.slice(0, 4096),
      });
      if (next) await advance(next);
    }

    /**
     * Ответ не по вопросу: на слово клиента или «не понял». Вопрос, на котором он остановился,
     * остаётся в силе, если сам ответ не задал новый.
     */
    async function aside(id: string): Promise<void> {
      const before = conv.waiting;
      const ret = conv.vars[RETURN];
      const form = [ASKS, PICK, FIX, GIVEN].map((k) => [k, conv.vars[k]] as const);
      if (before) leaveForm();
      await advance(id);
      const stopped = conv.waiting ? spec.steps[conv.waiting] : undefined;
      if (!before || (stopped && stopped.type !== "message")) return;
      for (const [k, v] of form) if (v !== undefined) conv.vars[k] = v;
      if (stopped && spec.steps[before]?.type === "message") return;
      conv.waiting = before;
      if (ret === undefined) delete conv.vars[RETURN];
      else conv.vars[RETURN] = ret;
    }

    /** Шаг, которым владелец отвечает на такие слова. */
    const wordStep = (text: string) =>
      spec.words && text.trim() ? findWord(text, spec.words)?.go : undefined;

    async function onText(text: string): Promise<void> {
      const waiting = conv.waiting ? spec.steps[conv.waiting] : undefined;
      if (waiting?.type === "ask") {
        const id = conv.waiting!;
        // «Назад» и «Пропустить» под полем ввода приходят текстом, иногда уже от прошлого вопроса.
        if (saysLabel(text, SYSTEM.back))
          return canBack(id, waiting) ? askBack(id) : showAsk(id, waiting);
        if (waiting.skip && saysLabel(text, SYSTEM.skip)) return accept(id, waiting, null);
        const own = ownPhone(waiting);
        const said = own ? null : checkText(waiting, text, today);
        if (said?.ok) return accept(id, waiting, said.value);
        const word = wordStep(text);
        if (word) return aside(word);
        return refuse(id, waiting, said ?? { ok: false, issue: "phone" });
      }
      if (waiting?.type === "form" && saysLabel(text, SYSTEM.answerHere))
        return advance(waiting.next);
      const word = wordStep(text);
      if (word) return aside(word);
      if (waiting?.type === "form") return showForm(conv.waiting!, waiting);
      // Кто пишет впервые, видит начало, а не «не понял».
      if (!waiting && !loaded) return advance(spec.start);
      if (waiting?.type === "block") {
        const next = await runBlock(conv.waiting!, waiting, {
          kind: "text",
          chatId: conv.chatId,
          text,
        });
        return next ? advance(next) : undefined;
      }
      const question = [asking, text.trim()].filter(Boolean).join("\n").slice(-QUESTION_MAX);
      const options = spec.ai?.understand && text.trim() ? routeOptions(spec) : [];
      if (
        options.length &&
        askAi({ job: "route", question, options: options.map((o) => o.text) }, conv.waiting ?? "")
      )
        return;
      return lost(question);
    }

    /** Бот не понял: свой ответ владельца, а без него подсказка. */
    async function lost(question: string): Promise<void> {
      const waiting = conv.waiting ? spec.steps[conv.waiting] : undefined;
      asked = question || null;
      if (!waiting) return spec.fallback ? aside(spec.fallback) : advance(spec.start);
      if (spec.fallback && (waiting.type === "message" || waiting.type === "cards"))
        return aside(spec.fallback);
      say(translate(waiting.type === "poll" ? SYSTEM.needPoll : SYSTEM.pressButton, conv.lang));
    }

    /** Повторить, чего бот ждёт: ответ пришёл не того вида. */
    function askAgain(id: string, step: AskStep): void {
      const why = checkText(step, "", today);
      refuse(id, step, why.ok ? { ok: false, issue: "button" } : why);
    }

    async function onContact(phone: string, own: boolean): Promise<void> {
      const step = conv.waiting ? spec.steps[conv.waiting] : undefined;
      if (step?.type !== "ask" || step.input !== "phone") return onText(phone);
      const value = parsePhone(phone);
      if (value === null || (step.own && !own)) return askAgain(conv.waiting!, step);
      return accept(conv.waiting!, step, value);
    }

    async function onLocation(lat: number, lng: number): Promise<void> {
      const step = conv.waiting ? spec.steps[conv.waiting] : undefined;
      if (step?.type === "block" && step.block === "pay.terms") {
        const next = await runBlock(conv.waiting!, step, {
          kind: "location",
          chatId: conv.chatId,
          lat,
          lng,
        });
        return next ? advance(next) : undefined;
      }
      if (step?.type !== "ask" || step.input !== "location") return onText("");
      const map = `https://maps.google.com/?q=${lat},${lng}`;
      return accept(conv.waiting!, step, { lat, lng, map });
    }

    /** Одно фото из нескольких. Отвечаем на первое, на остальные молчим, лишнего не ждём. */
    async function onePhoto(id: string, step: AskStep, file: InFile): Promise<void> {
      const got = picked(id);
      const count = Number(got.count ?? 0) + 1;
      const next: Row = { ...got, file_id: got.file_id ?? file.id, [`f${count}`]: file.id, count };
      if (count >= countLimits(step).max) {
        const { _step, ...all } = next;
        return accept(id, step, all);
      }
      conv.vars[PICK] = next;
      if (count === 1)
        say(phrase(SYSTEM.gotPhoto), [
          { text: phrase(SYSTEM.done), data: `c:${id}:ok`, style: "primary" },
        ]);
    }

    async function onFile(file: InFile, messageId?: number): Promise<void> {
      const id = conv.waiting ?? "";
      const step = askOf(id);
      if (step && ["photo", "photos", "file", "voice", "video"].includes(step.input)) {
        if (!acceptsFile(step.input, file.kind)) return askAgain(id, step);
        if (step.input === "photos") return onePhoto(id, step, file);
        if (step.input === "photo") return accept(id, step, { file_id: file.id });
        return accept(id, step, {
          file_id: file.id,
          kind: file.kind,
          ...(messageId === undefined ? {} : { msg: messageId }),
        });
      }
      // Чек к переводу: клиент мог сначала нажать «Перевод сделан», а чек прислать потом.
      const pending = conv.vars._transfer;
      const receipt = file.kind === "photo" || file.kind === "document";
      if (typeof pending === "string" && receipt) return reportTransfer(pending, file);
      // Остальные фото альбома приходят отдельными событиями: на каждое не отвечаем.
      if (file.grouped) return;
      if (file.kind === "voice" && spec.ai?.hear) {
        const seconds = file.seconds === undefined ? {} : { seconds: file.seconds };
        if (!askAi({ job: "hear", file: file.id, ...seconds }, id)) say(t(SYSTEM.askByText));
        // Прежний вопрос остаётся в силе, пока голос не стал текстом.
        if (prior) conv.vars[ASK] = prior;
        return;
      }
      return onText("");
    }

    async function onPoll(pollId: string, options: number[]): Promise<void> {
      const ref = options.length ? await store.ownerOf(`poll:${pollId}`) : null;
      // Ответ засчитывается только на тот опрос, который бот сейчас ждёт, и только своему клиенту.
      if (!ref || ref !== `${conv.chatId}|${conv.waiting}`) return;
      const step = spec.steps[conv.waiting!];
      const option = step?.type === "poll" ? step.options[options[0]!] : undefined;
      if (step?.type !== "poll" || !option) return;
      conv.vars[step.saveAs] = option.value;
      return advance(step.next);
    }

    const shown = (file: InFile) => ({
      kind: file.kind === "photo" ? ("photo" as const) : ("document" as const),
      url: file.id,
    });

    async function transferInvoice(id: string): Promise<Row | null> {
      const inv = (await store.findRows(INVOICES, id))[0];
      return inv && inv.chat_id === conv.chatId && inv.method === "transfer" ? inv : null;
    }

    /** Клиент говорит, что перевёл деньги. «Оплачено» ставит только продавец. */
    async function reportTransfer(id: string, file?: InFile): Promise<void> {
      const inv = await transferInvoice(id);
      if (!inv) return;
      if (inv.status === "paid") return void say(t(SYSTEM.transferDone));
      const again = inv.status === "reported";
      if (again && !file) return void say(t(SYSTEM.transferWaiting));
      fx.ownerNotes.push({
        text: owner.transferReported(
          money(Number(inv.amount), String(inv.currency)),
          who,
          String(inv.title ?? inv.product),
          id,
        ),
        about: "money",
        buttons: [
          { text: owner.moneyCame, data: `own:paid:${id}`, style: "success" },
          { text: owner.moneyMissing, data: `own:no:${id}`, style: "danger" },
        ],
        ...(file ? { media: shown(file) } : {}),
      });
      if (again) return;
      fx.updates.push({ table: INVOICES, id, set: { status: "reported" } });
      // Дальше ждём продавца, а не клиента: бронь мест по сроку не снимаем.
      await seatsReported(conv, store, fx, savedVar(inv, "_picked"));
      note();
      say(t(SYSTEM.transferReported));
      const step = conv.waiting ? spec.steps[conv.waiting] : undefined;
      if (step?.type === "block" && step.block === "pay.transfer" && conv.vars._transfer === id) {
        conv.waiting = null;
        if (step.next) await advance(step.next);
      }
    }

    /** Продавец не видит перевод: попросить клиента проверить. Дважды не пишем. */
    async function transferMissing(id: string): Promise<void> {
      const inv = await transferInvoice(id);
      transfer = !inv ? "unknown" : inv.status === "paid" ? "already" : "asked";
      if (inv?.status !== "reported") return;
      fx.updates.push({ table: INVOICES, id, set: { status: "missing" } });
      const back = overlay(conv, inv.vars);
      seatsBack(conv, fx, savedVar(inv, "_picked"), now());
      note();
      back();
      conv.vars._transfer = id;
      say(t(SYSTEM.transferMissing), [transferButton(t, id)]);
    }

    /** Карточка номер at: новым сообщением или на месте прошлой. false — показывать нечего. */
    async function showCard(
      id: string,
      step: Extract<Step, { type: "cards" }>,
      at: number,
    ): Promise<boolean> {
      let total: number;
      let photo: string | undefined;
      let body: ReturnType<typeof rich>;
      let code: string;
      if (step.items) {
        total = step.items.length;
        const card = step.items[at];
        if (!card) return false;
        photo = card.photo;
        code = card.value;
        body = rich(card.text);
      } else {
        const rows = await cardRows(step);
        total = rows.length;
        const found = rows[at];
        if (!found) return false;
        code = found.id;
        const shown = step.photo ? found.row[step.photo] : null;
        photo = typeof shown === "string" && /^(https?|upload):/.test(shown) ? shown : undefined;
        // Текст карточки видит свою строку, но выбранной она станет только по кнопке.
        const chosen = conv.vars[step.saveAs];
        conv.vars[step.saveAs] = found.row;
        body = rich(step.text ?? {});
        if (chosen === undefined) delete conv.vars[step.saveAs];
        else conv.vars[step.saveAs] = chosen;
      }
      const buttons: OutButton[] = [];
      if (step.choose) buttons.push({ text: t(step.choose), data: `y:${id}:${code}` });
      if (total > 1) {
        const turn = (to: number) => `n:${id}:${(to + total) % total}`;
        buttons.push(
          { text: "‹", data: turn(at - 1), join: false },
          { text: `${at + 1} / ${total}`, data: `n:${id}:${at}`, join: true },
          { text: "›", data: turn(at + 1), join: true },
        );
      }
      const from = event.kind === "callback" ? event.message : undefined;
      const paging = event.kind === "callback" && event.data.startsWith(`n:${id}:`);
      const edit = paging && from && from.media === !!photo ? { id: from.id } : undefined;
      fx.messages.push({
        chatId: conv.chatId,
        ...body,
        ...(buttons.length ? { buttons } : {}),
        ...(photo ? { media: { kind: "photo", url: photo } } : {}),
        ...(edit ? { edit } : {}),
      });
      if (step.choose) conv.waiting = id;
      return true;
    }

    /** Строки таблицы для карточек, все страницы: молча терять товары нельзя. */
    async function cardRows(step: Extract<Step, { type: "cards" }>) {
      const out: StoredRow[] = [];
      for (let offset = 0; step.from; offset += CARDS_PAGE) {
        const page = await store.listRecords(step.from, { offset, limit: CARDS_PAGE });
        out.push(...page);
        if (page.length < CARDS_PAGE) break;
      }
      return out;
    }

    /** Рассылки: отписать или вернуть. Разговор остаётся там, где был. */
    function subscribe(on: boolean): void {
      if (on) delete conv.vars[OFF];
      else conv.vars[OFF] = true;
      say(phrase(on ? SYSTEM.subscribed : SYSTEM.unsubscribed), [
        on
          ? { text: phrase(SYSTEM.unsubscribe), data: SUB_OFF }
          : { text: phrase(SYSTEM.subscribe), data: SUB_ON },
      ]);
    }

    /** Клиент снова с ботом: бот повторяет вопрос, на котором его прервали, или начинает сначала. */
    async function resume(): Promise<void> {
      conv.mode = "bot";
      const at = conv.waiting;
      await advance(at && spec.steps[at] ? at : (spec.commands?.start ?? spec.start));
    }

    async function onCallback(data: string): Promise<void> {
      if (data === "home") return resume();
      const [kind, stepId, index] = data.split(":");
      // Кнопка не из того сообщения, на котором клиент стоит: прошлая анкета брошена.
      const here = conv.waiting ? spec.steps[conv.waiting] : undefined;
      const jump =
        kind === "g"
          ? !(here?.type === "message" && here.buttons?.some((b) => b.go === stepId))
          : /^(s|back|y)$/.test(kind ?? "") && stepId !== conv.waiting;
      if (jump) leaveForm();
      if (kind === "g" && stepId && buttonTargets.has(stepId)) return advance(stepId);
      if (kind === "back" && stepId) return goBack(stepId);
      if (kind === "s" && stepId) {
        const from = Object.hasOwn(spec.steps, stepId) ? spec.steps[stepId] : undefined;
        const b =
          from?.type === "message" ? from.buttons?.find((x) => x.set?.value === index) : undefined;
        // Кнопку убрали, а сообщение с ней осталось: молча ничего не меняем.
        if (!b?.set || !b.go) return;
        conv.vars[b.set.as] = b.set.value;
        return advance(b.go);
      }
      if (kind === "k" && stepId) return reportTransfer(stepId);
      if ((kind === "n" || kind === "y") && stepId && Object.hasOwn(spec.steps, stepId)) {
        const step = spec.steps[stepId];
        if (step?.type !== "cards" || !index) return;
        if (kind === "n") return void (await showCard(stepId, step, Number(index)));
        if (!step.choose || !step.next) return;
        if (step.items) {
          if (!step.items.some((c) => c.value === index)) return;
          conv.vars[step.saveAs] = index;
        } else {
          const row = await store.getRecord(step.from ?? "", index);
          if (!row) return;
          conv.vars[step.saveAs] = withCalc(spec.tables[step.from ?? ""], row);
        }
        return advance(step.next);
      }
      // Выбор строки или варианта принимается только у шага, который сейчас ждёт ответа.
      if (!stepId || stepId !== conv.waiting) return;
      const step = spec.steps[stepId];
      if (kind === "b" && step?.type === "block") {
        const next = await runBlock(stepId, step, { kind: "callback", chatId: conv.chatId, data });
        return next ? advance(next) : undefined;
      }
      if (kind === "c" && step?.type === "ask") return onAskButton(stepId, step, index ?? "");
      if (kind === "r" && step?.type === "review") return onReview(stepId, step, index ?? "");
      const i = Number(index);
      if (!Number.isInteger(i) || i < 0) return;
      if (kind === "m" && step?.type === "pick") return void (await showPick(stepId, step, i));
      if (kind === "p" && step?.type === "pick") {
        const row = await store.getRecord(step.from, String(i));
        if (!row) return;
        conv.vars[step.saveAs] = withCalc(spec.tables[step.from], row);
        return advance(step.next);
      }
    }

    /**
     * Записывает оплату. false — это повтор уже учтённой оплаты или чужой платёж: ничего не делать.
     * Ключ payment:<id> занимается атомарно, так что один платёж не зачтётся двум разговорам,
     * а строка в журнале (пишется вместе с разговором) не даёт повтору запустить шаг второй раз.
     */
    async function recordPayment(ev: Extract<Inbound, { kind: "payment" }>): Promise<boolean> {
      if (ev.rest) return recordRest(ev);
      if (!spec.payments) throw new EngineError("В спецификации нет раздела payments");
      if (!(ev.amount > 0) || !ev.paymentId) throw new EngineError("Неверное событие оплаты");
      const claim = await store.claim(`payment:${ev.provider}:${ev.paymentId}`, conv.chatId);
      if (claim === "taken") return false;
      const tag = `${ev.provider}:${ev.paymentId}`;
      const logged = await store.findRows(spec.payments.table, ev.paymentId);
      if (logged.some((r) => r.provider === ev.provider)) return false;
      // Сверка со счётом: сумма, валюта, и что этот счёт ещё не оплачен другим платежом.
      let status: "paid" | "mismatch" | "duplicate" | "late" = "paid";
      let rest = 0;
      let product = ev.product ?? null;
      let onPaid = spec.payments.onPaid;
      let saved: unknown = null;
      if (ev.invoiceId) {
        const inv = (await store.findRows(INVOICES, ev.invoiceId))[0];
        if (
          !inv ||
          ev.partial ||
          inv.chat_id !== conv.chatId ||
          inv.amount !== ev.amount ||
          inv.currency !== ev.currency
        )
          status = "mismatch";
        else {
          product = typeof inv.product === "string" ? inv.product : product;
          saved = inv.vars;
          // Шаг могли убрать уже после счёта: тогда общий.
          if (typeof inv.on_paid === "string" && Object.hasOwn(spec.steps, inv.on_paid))
            onPaid = inv.on_paid;
          const owner = `${conv.chatId}:${tag}`;
          const mine = await store.claim(`invoice:${ev.invoiceId}`, owner);
          // Два счёта за один расчёт: второй раз за тот же заказ платить не нужно.
          const twice =
            mine !== "taken" &&
            typeof inv.bill === "string" &&
            (await store.claim(billKey(inv.bill), owner)) === "taken";
          if (inv.monthly === true && mine === "taken") {
            // Подписка: Telegram списал следующий месяц по тому же счёту.
          } else if (mine === "taken" || twice) status = "duplicate";
          else if (await tooLate(inv)) status = "late";
          else {
            fx.updates.push({ table: INVOICES, id: ev.invoiceId, set: { status: "paid" } });
            rest = Number(inv.rest ?? 0);
            await settle(inv, rest);
          }
          if (conv.vars._transfer === ev.invoiceId) delete conv.vars._transfer;
        }
      }
      const payment: Row = {
        id: ev.paymentId,
        amount: ev.amount,
        currency: ev.currency,
        provider: ev.provider,
        product,
        invoice_id: ev.invoiceId ?? null,
        status,
      };
      conv.vars.payment = payment;
      fx.rows.push({
        table: spec.payments.table,
        row: {
          ...payment,
          chat_id: conv.chatId,
          at: now().toISOString(),
          ...(ev.confirmedBy ? { confirmed_by: ev.confirmedBy } : {}),
          ...(ev.note ? { note: ev.note.slice(0, 200) } : {}),
        },
      });
      const sum = money(ev.amount, ev.currency);
      if (status !== "paid") {
        // Деньги пришли, но засчитать нельзя: журнал и записка владельцу, доступ не выдаём.
        const say =
          status === "duplicate"
            ? owner.paidTwice
            : status === "late"
              ? owner.paidLate
              : owner.paidMismatch;
        tell(say(sum, who, ev.provider, ev.paymentId), "money");
        return true;
      }
      countPaid(ev.currency, ev.amount);
      const text = owner.paid(sum, who, ev.provider, ev.paymentId);
      if (rest > 0)
        fx.ownerNotes.push({
          text: `${text}\n${owner.restLeft(money(rest, ev.currency))}`,
          about: "money",
          buttons: [{ text: owner.restCame, data: `own:rest:${ev.invoiceId}`, style: "success" }],
        });
      else tell(text, "money");
      // Оплаченное выдаём и тогда, когда клиент переписывается с человеком.
      await runApart(onPaid, saved);
      return true;
    }

    /** Счёт отменён по сроку или заказ снят: товар и код уже могли уйти другому. */
    async function tooLate(inv: Row): Promise<boolean> {
      if (inv.status === "expired") return true;
      if (typeof inv.order_id !== "string") return false;
      for (const table of orderTables)
        if ((await store.findRows(table, inv.order_id))[0]?.status === "cancelled") return true;
      return false;
    }

    /**
     * Что под полем ввода. С кнопками под сообщением вместе Telegram не принимает, поэтому меню
     * (или уборка прошлой кнопки) садится на первое обычное сообщение. Нет такого — меню приходит
     * своей строкой, но только в ответ клиенту: напоминание и оплата лишнего не шлют.
     */
    function keyboard(): void {
      const menu = menuFor(conv.lang);
      const sign = menu ? JSON.stringify(menu) : null;
      // Клиент мог очистить переписку вместе с меню: по /start оно приходит снова.
      let stale = event.kind === "command" && event.command === "start";
      const plain = (m: OutMessage) => !m.buttons?.length && !m.poll && !m.edit && !m.deleteAt;
      for (const m of fx.messages) {
        if (m.request) {
          conv.vars._kb = true;
          continue;
        }
        if (!plain(m)) continue;
        if (menu && (stale || conv.vars._kb || conv.vars[MENU] !== sign)) {
          m.menu = menu;
          conv.vars[MENU] = sign;
          stale = false;
        } else if (!menu && (conv.vars._kb || conv.vars[MENU])) {
          m.removeKeyboard = true;
          delete conv.vars[MENU];
        } else continue;
        delete conv.vars._kb;
      }
      const fromClient = ![
        "timer",
        "payment",
        "transfer_missing",
        "booking_cancel",
        "row_set",
        "refund",
        "signal",
      ].includes(event.kind);
      const asked = fx.messages.some((m) => m.request);
      if (!menu || !fromClient || conv.mode !== "bot" || !fx.messages.length || asked) return;
      if (!stale && !conv.vars._kb && conv.vars[MENU] === sign) return;
      fx.messages.unshift({
        chatId: conv.chatId,
        text: translate(spec.menu!.text, conv.lang),
        menu,
      });
      conv.vars[MENU] = sign;
      delete conv.vars._kb;
    }

    /** Клиент что-то сделал: прошлое «вы ещё здесь?» снимаем, а где он остановился, ставим новое. */
    function nudge(): void {
      const moved = conv.waiting !== (loaded?.waiting ?? null);
      const own = [
        "timer",
        "payment",
        "transfer_missing",
        "booking_cancel",
        "row_set",
        "refund",
        "signal",
        "ai",
      ].includes(event.kind);
      // Напоминание не заводит следующее: иначе два вопроса торопили бы клиента вечно.
      if (own && (!moved || (event.kind === "timer" && event.jobKey === nudgeKey))) return;
      const step = conv.waiting && conv.mode === "bot" ? spec.steps[conv.waiting] : undefined;
      const plan = step && "nudge" in step ? step.nudge : undefined;
      if (plan && conv.waiting) {
        const at = new Date(now().getTime() + plan.minutes * 60_000).toISOString();
        fx.jobs.push({
          op: "put",
          job: { key: nudgeKey, chatId: conv.chatId, step: plan.run, at },
        });
        conv.vars[NUDGE] = conv.waiting;
      } else if (conv.vars[NUDGE] !== undefined) {
        fx.jobs.push({ op: "cancel", key: nudgeKey });
        delete conv.vars[NUDGE];
      }
    }

    /** Нажал живую кнопку, ответил в опросе или в приложении: это разговор с ботом, а не с человеком. */
    function forBot(ev: Inbound): boolean {
      const live =
        ev.kind === "callback"
          ? ev.data === "home" ||
            /^(g|s|back|n|y|w):/.test(ev.data) ||
            ev.data.split(":")[1] === conv.waiting
          : (ev.kind === "poll" || ev.kind === "web_app") && conv.waiting !== null;
      if (live) conv.mode = "bot";
      return live;
    }

    /** Ответ чужого сервиса: дальше с ним, без него — запасной шаг. */
    async function onService(id: string, body?: string): Promise<void> {
      const step = spec.steps[id];
      delete conv.vars[SENT];
      if (step?.type !== "block") return;
      if (body !== undefined) conv.vars[saveAsOf(step.params)] = answerRow(body);
      const next = body === undefined ? step.onFail : step.next;
      if (next) await advance(next);
      else conv.waiting = null;
    }

    /** Ответ ИИ. false — он уже ни к чему: клиент ушёл дальше или говорит с человеком. */
    async function onAi(ev: Extract<Inbound, { kind: "ai" }>): Promise<boolean> {
      if (conv.mode !== "bot") return false;
      if (ev.job === "hear") {
        if ((conv.waiting ?? "") !== ev.step) return false;
        if (ev.reply.ok) await onText(ev.reply.text);
        else {
          if (prior) conv.vars[ASK] = prior;
          say(t(SYSTEM.askByText));
        }
        return true;
      }
      const mine = rowOf(conv.vars, ASK);
      if (mine.id !== ev.ask || (conv.waiting ?? "") !== ev.step) return false;
      const question = String(mine.q);
      delete conv.vars[ASK];
      if (ev.job === "route") {
        const to = ev.reply.ok ? routeOptions(spec)[Number(ev.reply.text)]?.go : undefined;
        if (!to) await lost(question);
        else {
          asked = question;
          await aside(to);
        }
        return true;
      }
      const step = spec.steps[ev.step];
      if (step?.type !== "block") return false;
      const next = await runBlock(ev.step, step, { ...ev, question });
      if (next) await advance(next);
      return true;
    }

    const pressed = event.kind === "text" ? menuTarget(event.text, conv.lang) : undefined;
    if (pressed) {
      // Как команда: важнее вопроса, на котором остановились, и возвращает клиента от человека.
      conv.mode = "bot";
      setReturns([]);
      leaveForm();
      await advance(pressed);
    } else if (event.kind === "payment") {
      const recorded = await recordPayment(event);
      if (event.invoiceId) transfer = recorded ? "paid" : "already";
      if (!recorded) return { status: "ok", sent: 0, failed: 0, ...(transfer ? { transfer } : {}) };
    } else if (event.kind === "transfer_missing") await transferMissing(event.invoiceId);
    else if (event.kind === "callback" && (event.data === SUB_OFF || event.data === SUB_ON))
      subscribe(event.data === SUB_ON);
    else if (event.kind === "callback" && event.data.startsWith("w:")) {
      // «Освободилось время»: возвращаем к тому же мастеру и услуге, что были тогда.
      const wait = waitsOf(conv)[event.data.slice(2)];
      conv.mode = "bot";
      setReturns([]);
      leaveForm();
      if (wait) overlay(conv, wait.vars);
      await advance(wait && Object.hasOwn(spec.steps, wait.step) ? wait.step : spec.start);
    } else if (event.kind === "jump") {
      // Кнопка рассылки: как пункт меню. Шаг могли убрать уже после отправки, тогда начало.
      conv.mode = "bot";
      setReturns([]);
      leaveForm();
      await advance(Object.hasOwn(spec.steps, event.step) ? event.step : spec.start);
    } else if (event.kind === "callback" && event.data.startsWith("k:")) {
      // «Перевод сделан» работает и во время разговора с человеком.
      await onCallback(event.data);
    } else if (event.kind === "booking_cancel") {
      const what = cancelBooking(conv, fx, event.booking, "seller", now());
      if (what) say(`${t(SYSTEM.bookingCancelled)}: ${what}.`);
      note();
      cancelled = what !== null;
    } else if (event.kind === "row_set") {
      if (!(await setRow(event))) return { status: "ok", sent: 0, failed: 0, changed: false };
      changed = true;
    } else if (event.kind === "refund") {
      if (!(await onRefund(event))) return { status: "ok", sent: 0, failed: 0, changed: false };
      changed = true;
    } else if (event.kind === "signal") {
      const hook = spec.events?.find((e) => e.code === event.code);
      const seen = String(conv.vars[SIGNALS] ?? "").split(" ");
      // Разговора нет, значит, боту сюда писать нельзя: клиент его ещё не запускал.
      if (!loaded || !hook || (event.id && seen.includes(event.id)))
        return { status: "ok", sent: 0, failed: 0, known: !!loaded };
      if (event.id)
        conv.vars[SIGNALS] = [...seen, event.id].filter(Boolean).slice(-SIGNALS_MAX).join(" ");
      conv.vars.event = answerRow(JSON.stringify(event.data ?? {}));
      await runApart(hook.go, null);
    } else if (event.kind === "join") {
      if (!spec.join) return { status: "ok", sent: 0, failed: 0 };
      conv.vars[JOIN] = { channel: event.channel, title: event.title ?? "" };
      conv.mode = "bot";
      setReturns([]);
      leaveForm();
      await advance(spec.join.go);
    } else if (event.kind === "seller_reply") conv.mode = "operator";
    else if (event.kind === "release") {
      // Второе нажатие не начинает разговор клиента заново.
      if (conv.mode === "operator") await resume();
    } else if (event.kind === "timer" && event.step.startsWith(UNPAID)) {
      takeLater(conv, event.jobKey);
      const [what, id] = event.step.slice(UNPAID.length).split(":");
      await onUnpaid(what!, id ?? "");
      note();
    } else if (event.kind === "service") {
      if (conv.waiting !== event.step || conv.vars[SENT] !== event.call)
        return { status: "ok", sent: 0, failed: 0 };
      await onService(event.step, event.body);
    } else if (event.kind === "ai") {
      if (!(await onAi(event))) return { status: "ok", sent: 0, failed: 0 };
    } else if (event.kind === "timer" && event.step.startsWith(AI)) {
      const [, job, step, ask] = /^!ai:(\w+):([^:]*):(.+)$/.exec(event.step) ?? [];
      takeLater(conv, event.jobKey);
      await onAi({
        kind: "ai",
        chatId: conv.chatId,
        ask: ask!,
        job: job as AskJob["job"],
        step: step!,
        reply: { ok: false, why: "model" },
      });
    } else if (event.kind === "timer" && event.step.startsWith(SERVICE)) {
      // Отправка не дошла до конца: дошли ли данные, неизвестно, повторять нельзя.
      const [step, call] = event.step.slice(SERVICE.length).split(":");
      const params = spec.steps[step!];
      const url = params?.type === "block" ? params.params?.url : undefined;
      takeLater(conv, event.jobKey);
      tell(owner.serviceUnknown(typeof url === "string" ? hostOf(url) : "?", who), "trouble");
      if (conv.waiting === step && conv.vars[SENT] === call) await onService(step!);
    } else if (event.kind === "timer" && event.step.startsWith(WAIT)) {
      const id = event.step.slice(WAIT.length);
      const wait = waitsOf(conv)[id];
      if (!wait) return { status: "ok", sent: 0, failed: 0 };
      // Очередь закончилась: про следующее свободное время пишем, только если попросит снова.
      fx.free.push(`wait:${wait.res}:${id}`);
      say(t(SYSTEM.timeFreed), [{ text: t(SYSTEM.pickTime), data: `w:${id}` }]);
    } else if (event.kind === "timer") {
      if (!spec.steps[event.step]) return { status: "ok", sent: 0, failed: 0 };
      if (event.jobKey === nudgeKey) {
        // Клиент ушёл с этого шага или говорит с человеком: торопить его незачем.
        const still = conv.waiting !== null && conv.vars[NUDGE] === conv.waiting;
        if (!still || conv.mode !== "bot") return { status: "ok", sent: 0, failed: 0 };
        delete conv.vars[NUDGE];
        await runApart(event.step, null);
      } else {
        const later = event.jobKey ? takeLater(conv, event.jobKey) : null;
        // Следующий раз ставим до самой цепочки: она вправе повтор отменить.
        const plan = later?.every ? spec.steps[later.every.id] : undefined;
        if (later?.every && plan?.type === "schedule" && plan.repeat && later.every.left !== 0) {
          const { left, ...every } = later.every;
          const planned = new Date(later.at);
          const next = nextRepeat(planned, plan.repeat, now(), opts.utcOffset, every.day);
          const at = next.toISOString();
          fx.jobs.push({
            op: "put",
            job: { key: event.jobKey!, chatId: conv.chatId, step: plan.run, at },
          });
          noted = fx.jobs.length;
          keepLater(conv, event.jobKey!, {
            at,
            vars: later.vars,
            every: { ...every, ...(left === undefined ? {} : { left: left - 1 }) },
          });
        }
        await runApart(event.step, later?.vars ?? null);
      }
    } else if (event.kind === "command") {
      const code = event.command === "start" ? (event.arg ?? "") : "";
      const link = Object.hasOwn(spec.links ?? {}, code) ? spec.links![code] : undefined;
      const target =
        link?.go ??
        spec.commands?.[event.command] ??
        (event.command === "start" ? spec.start : undefined);
      if (target) {
        conv.mode = "bot";
        setReturns([]);
        leaveForm();
        if (event.command === "start") {
          conv.vars = Object.fromEntries(
            Object.entries(conv.vars).filter(([k]) => KEEP_ON_START.includes(k) || known.has(k)),
          );
          // Пришёл по ссылке друга: запоминаем, кто позвал. Только новый гость и не сам себя.
          const ref = FRIEND_LINK.test(code) ? code.slice(2) : undefined;
          if (!loaded && code && !ref) conv.vars[SOURCE] = code;
          if (link?.tag) conv.vars.tags = { ...rowOf(conv.vars, "tags"), [link.tag]: true };
          if (!loaded && ref && ref !== conv.chatId) conv.vars[INVITED_BY] = ref;
        }
        await advance(target);
      } else if (event.command === "stop" && loaded) subscribe(false);
      else if (!loaded) await advance(spec.start);
    } else if (conv.mode === "operator" && !forBot(event)) {
      if (event.kind === "callback")
        // Кнопка от прошлого вопроса: бот молчать не должен, но и отвечать за человека тоже.
        say(t(SYSTEM.operatorMode), [backToBot()]);
      else if (event.kind === "text")
        if (event.text) tell(owner.clientWrote(who, event.text), "chat");
        else
          fx.ownerNotes.push({
            text: owner.clientSentFile(who),
            about: "chat",
            ...toBot(),
            ...(event.messageId ? { forward: event.messageId } : {}),
          });
      else if (event.kind === "contact") tell(owner.clientWrote(who, event.phone), "chat");
      else if (event.kind === "location")
        tell(
          owner.clientWrote(who, `https://maps.google.com/?q=${event.lat},${event.lng}`),
          "chat",
        );
      else if (event.kind === "file")
        if (typeof conv.vars._transfer === "string") await onFile(event.file, event.messageId);
        else
          fx.ownerNotes.push({
            text: owner.clientSentFile(who),
            about: "chat",
            ...toBot(),
            media: shown(event.file),
            ...(event.messageId ? { forward: event.messageId } : {}),
          });
    } else if (event.kind === "text") await onText(event.text);
    else if (event.kind === "contact") await onContact(event.phone, event.own);
    else if (event.kind === "location") await onLocation(event.lat, event.lng);
    else if (event.kind === "file") await onFile(event.file, event.messageId);
    else if (event.kind === "poll") await onPoll(event.pollId, event.options);
    else if (event.kind === "web_app") await onWebApp(event.data);
    else await onCallback(event.data);

    keyboard();
    nudge();
    // Цепочка могла поставить задачу и тут же отменить: в силе последнее решение.
    const jobs = [...new Map(fx.jobs.map((j) => [j.op === "put" ? j.job.key : j.key, j])).values()];

    // Страховка ставится вместе с разговором: умрёт функция посреди запроса — клиент не повиснет.
    const guards = fx.calls.map((c) => ({
      key: `${c.chatId}:service:${c.id}`,
      chatId: c.chatId,
      step: `${SERVICE}${c.step}:${c.id}`,
      at: new Date(now().getTime() + SERVICE_WAIT_MS).toISOString(),
    }));
    const askGuards = fx.asks.map((a) => ({
      key: `${a.chatId}:ai:${a.id}`,
      chatId: a.chatId,
      step: `${AI}${a.job}:${a.step}:${a.id}`,
      at: new Date(now().getTime() + SERVICE_WAIT_MS).toISOString(),
    }));
    jobs.push(...[...guards, ...askGuards].map((job) => ({ op: "put" as const, job })));

    // Сначала условно сохраняем разговор, и только выигравший делает внешние действия.
    const saved = await store.commit({
      conv: { ...conv, rev: (loaded?.rev ?? 0) + 1 },
      expectedRev: loaded ? loaded.rev : null,
      rows: fx.rows,
      updates: fx.updates,
      jobs,
    });
    if (!saved) {
      for (const key of fx.claimed) await store.release(key, conv.chatId);
      return { status: "conflict" };
    }
    // Время освобождаем только после сохранения: сорвавшаяся отмена не должна отдать его другому.
    for (const key of fx.free) await store.release(key, conv.chatId);
    await callWaiting(new Set(fx.free.flatMap((k) => freedResource(k) ?? [])), conv.chatId);
    // Разговор уже сохранён: упавшая отправка не отменяет остальные и не повторяется вслепую
    // (сообщение могло дойти). Сколько не ушло, видно в результате.
    let sent = 0;
    let failed = 0;
    const deliver = async (m: OutMessage) => {
      try {
        const r = await outbox.send(m);
        sent++;
        // По номеру опроса ответ найдёт клиента и шаг.
        if (m.poll && r?.pollId)
          await store.claim(`poll:${r.pollId}`, `${m.chatId}|${m.poll.step}`);
        if (m.deleteAt && r?.ids?.length)
          await store.restoreJob({
            key: `${m.chatId}:erase:${r.ids[0]}`,
            chatId: m.chatId,
            step: `${ERASE}${r.ids.join(",")}`,
            at: m.deleteAt,
          });
      } catch (e) {
        failed++;
        await opts.onSendError?.(e);
      }
    };
    for (const m of fx.messages) await deliver(m);
    for (const inv of fx.invoices) {
      try {
        await outbox.sendInvoice(inv);
        sent++;
      } catch (e) {
        failed++;
        await opts.onSendError?.(e);
        tell(owner.invoiceFailed(inv.id, who), "trouble");
      }
    }
    for (const inv of fx.invites) {
      let link: string;
      try {
        link = await outbox.createInvite(inv.channel, {
          name: inv.name,
          ...(inv.expireAt ? { expireAt: inv.expireAt } : {}),
        });
      } catch (e) {
        await opts.onSendError?.(e);
        tell(inv.failNote, "trouble");
        continue;
      }
      await deliver({ chatId: inv.chatId, text: inv.text.replaceAll("{link}", link) });
    }
    for (const k of fx.kicks) {
      try {
        await outbox.removeMember(k.channel, k.userId);
      } catch (e) {
        await opts.onSendError?.(e);
        tell(k.failNote, "trouble");
      }
    }
    // После сообщений: пока заявка открыта, бот вправе писать и тому, кто его не запускал.
    for (const j of fx.joins) {
      try {
        await outbox.answerJoin(j.channel, j.userId, j.approve);
      } catch (e) {
        await opts.onSendError?.(e);
        tell(j.failNote, "trouble");
      }
    }
    const answers: Inbound[] = [];
    for (const [i, call] of fx.calls.entries()) {
      const r = await outbox.callService(call);
      // Страховка уже сработала: клиент ушёл в запасной шаг, ответ опоздал.
      if (!(await store.takeJob(guards[i]!.key, guards[i]!.at))) continue;
      if (!r.ok)
        tell(owner.serviceFailed(hostOf(call.url), who, r.error, dataLines(call)), "trouble");
      if (call.wait)
        answers.push({
          kind: "service",
          chatId: call.chatId,
          step: call.step,
          call: call.id,
          hop: (event.kind === "service" ? event.hop : 0) + 1,
          ...(r.ok ? { body: r.body } : {}),
        });
    }
    for (const [i, ask] of fx.asks.entries()) {
      const reply = await outbox.askAi(ask).catch(async (e: unknown): Promise<AiReply> => {
        await opts.onSendError?.(e);
        return { ok: false, why: "model" };
      });
      if (!(await store.takeJob(askGuards[i]!.key, askGuards[i]!.at))) continue;
      // Владелец узнаёт раз в день, а не с каждым вопросом клиента.
      if (!reply.ok && reply.why !== "unsure" && reply.why !== "model") {
        const once = `aioff:${reply.why}:${today}`;
        if ((await store.claim(once, conv.chatId)) === "claimed")
          tell(reply.why === "short" ? owner.aiShort : owner.aiClosed, "trouble");
      }
      answers.push({
        kind: "ai",
        chatId: ask.chatId,
        ask: ask.id,
        job: ask.job,
        step: ask.step,
        reply,
      });
    }
    for (const note of fx.ownerNotes) {
      try {
        await outbox.notifyOwner({ ...note, chat: conv.chatId });
      } catch (e) {
        failed++;
        await opts.onSendError?.(e);
      }
    }
    for (const e of answers) {
      const r = await process(e);
      if (r.status === "ok") {
        sent += r.sent;
        failed += r.failed;
      }
    }
    return {
      status: "ok",
      sent,
      failed,
      ...(event.kind === "signal" ? { known: true } : {}),
      ...(transfer ? { transfer } : {}),
      ...(cancelled === undefined ? {} : { cancelled }),
      ...(changed === undefined ? {} : { changed }),
    };
  }

  /**
   * Обрабатывает событие, повторяя его на свежем состоянии, если разговор менялся параллельно:
   * при конфликте ничего не отправлено. Оплату пробуем дольше: терять её нельзя.
   */
  async function process(event: Inbound): Promise<HandleResult> {
    // Альбом приходит сразу десятком событий: каждому фото нужно своё место в очереди.
    const tries = event.kind === "payment" || event.kind === "file" ? 12 : 5;
    for (let i = 1; ; i++) {
      const r = await handle(event);
      if (r.status === "ok" || i >= tries) return r;
      await sleep(20 * i + Math.random() * 30);
    }
  }

  /** «Отменить запись» в таблице записей: клиент получает сообщение, время снова свободно. */
  async function cancelBySeller(id: string): Promise<string> {
    for (const table of tablesOf("booking.slots", "table", "bookings")) {
      const row = (await store.findRows(table, id))[0];
      if (!row || typeof row.chat_id !== "string") continue;
      if (row.status !== "booked") return owner.cancelAlready;
      if (Date.parse(String(row.starts_at)) <= now().getTime()) return owner.cancelPast;
      const r = await process({ kind: "booking_cancel", chatId: row.chat_id, booking: id });
      if (r.status === "conflict") return owner.tryAgain;
      return r.cancelled ? owner.cancelDone : owner.cancelAlready;
    }
    return owner.cancelUnknown;
  }

  /**
   * Кнопка продавца под сообщением о переводе («own:paid:<счёт>», «own:no:<счёт>»). Что нажал
   * именно продавец, проверяет адаптер. Возвращает ответ продавцу или null, если кнопка не наша.
   */
  async function ownerAction(data: string, by: string): Promise<string | null> {
    const booking = /^own:cancel:(\w{1,40})$/.exec(data)?.[1];
    if (booking) return cancelBySeller(booking);
    const back = /^own:bot:(-?[\w.+-]{1,60})$/.exec(data)?.[1];
    if (back) {
      const conv = await store.getConversation(back);
      if (!conv) return owner.noClient;
      if (conv.mode !== "operator") return owner.alreadyWithBot;
      const r = await process({ kind: "release", chatId: back });
      return r.status === "conflict" ? owner.tryAgain : owner.returned;
    }
    const rest = /^own:rest:(\w{1,40})$/.exec(data)?.[1];
    if (rest) {
      const inv = (await store.findRows(INVOICES, rest))[0];
      if (!inv || typeof inv.chat_id !== "string") return owner.transferUnknown;
      if (!(Number(inv.rest) > 0)) return owner.transferAlready(rest);
      const r = await process({
        kind: "payment",
        chatId: inv.chat_id,
        paymentId: `rest-${rest}`,
        amount: Number(inv.rest),
        currency: String(inv.currency),
        provider: "cash",
        invoiceId: rest,
        confirmedBy: by,
        rest: true,
      });
      if (r.status === "conflict") return owner.tryAgain;
      return r.transfer === "paid" ? owner.restDone(rest) : owner.transferAlready(rest);
    }
    const m = /^own:(paid|no):(\w{1,40})$/.exec(data);
    if (!m) return null;
    const id = m[2]!;
    const inv = (await store.findRows(INVOICES, id))[0];
    if (!inv || inv.method !== "transfer" || typeof inv.chat_id !== "string")
      return owner.transferUnknown;
    const r = await process(
      m[1] === "no"
        ? { kind: "transfer_missing", chatId: inv.chat_id, invoiceId: id }
        : {
            kind: "payment",
            chatId: inv.chat_id,
            paymentId: `transfer-${id}`,
            amount: Number(inv.amount),
            currency: String(inv.currency),
            provider: String(inv.provider),
            invoiceId: id,
            confirmedBy: by,
          },
    );
    if (r.status === "conflict") return owner.tryAgain;
    if (r.transfer === "paid") return owner.transferConfirmed(id);
    if (r.transfer === "asked") return owner.transferAsked(id);
    return r.transfer === "already" ? owner.transferAlready(id) : owner.transferUnknown;
  }

  /** Освободилось время: всем, кто его ждал, ставим по одной задаче. Кто освободил, тому не пишем. */
  async function callWaiting(resources: Set<string>, by: string): Promise<void> {
    for (const res of resources)
      for (const key of await store.claimedKeys(`wait:${res}:`)) {
        const chatId = await store.ownerOf(key);
        const id = key.slice(`wait:${res}:`.length);
        if (!chatId || chatId === by || id.includes(":")) continue;
        await store.restoreJob({
          key: `${chatId}:wait:${id}`,
          chatId,
          step: `${WAIT}${id}`,
          at: now().toISOString(),
        });
      }
  }

  /**
   * Запускает созревшие задачи. Каждую сначала атомарно забирает (takeJob), и только потом
   * отправляет: два параллельных запуска не пошлют напоминание дважды. Сбой одной задачи не
   * останавливает остальные: она возвращается в очередь, а ошибка описания бота её снимает,
   * иначе она падала бы каждую минуту.
   */
  async function runDueJobs(
    limit = 100,
    opts: { until?: number; onError?: (e: unknown, job: Job) => unknown } = {},
  ): Promise<number> {
    const due = await store.dueJobs(now().toISOString(), limit);
    let done = 0;
    for (const job of due) {
      if (opts.until !== undefined && Date.now() >= opts.until) break;
      if (!(await store.takeJob(job.key, job.at))) continue;
      if (job.step.startsWith(ERASE)) {
        try {
          const ids = job.step.slice(ERASE.length).split(",").map(Number);
          await outbox.erase?.(job.chatId, ids);
          done++;
        } catch (e) {
          await opts.onError?.(e, job);
        }
        continue;
      }
      try {
        const r = await process({
          kind: "timer",
          chatId: job.chatId,
          step: job.step,
          jobKey: job.key,
        });
        // Разговор менялся в тот же момент: вернуть задачу, она ещё ничего не отправила.
        if (r.status === "conflict") await store.restoreJob(job);
        else done++;
      } catch (e) {
        if (!(e instanceof EngineError)) await store.restoreJob(job);
        await opts.onError?.(e, job);
      }
    }
    return done;
  }

  /**
   * Предварительная проверка перед списанием (pre_checkout_query у Telegram Stars): счёт
   * существует, принадлежит этому чату, сумма и валюта совпадают и он ещё не оплачен.
   */
  async function checkInvoice(chatId: string, invoiceId: string, amount: number, currency: string) {
    const inv = (await store.findRows(INVOICES, invoiceId))[0];
    if (!inv || inv.chat_id !== chatId || inv.amount !== amount || inv.currency !== currency)
      return false;
    if (!["open", "paid"].includes(String(inv.status))) return false;
    // За подписку Telegram платит по одному счёту каждый месяц.
    if (inv.monthly === true) return true;
    if (typeof inv.bill === "string" && (await store.ownerOf(billKey(inv.bill))) !== null)
      return false;
    return (await store.ownerOf(`invoice:${invoiceId}`)) === null;
  }

  /** Готовый текст для этого клиента: язык, подстановки, оформление. Рассылка пишет им. */
  function compose(conv: Pick<Conversation, "lang" | "vars">, text: LocalText) {
    const src = render(translate(text, conv.lang), worded(conv.vars, conv.lang, true), shield);
    const { text: plain, marks } = parseMarkup(src);
    return { text: plain, ...(marks.length ? { marks } : {}) };
  }

  return { handle, process, ownerAction, runDueJobs, checkInvoice, compose, worded };
}

export type Engine = ReturnType<typeof createEngine>;
