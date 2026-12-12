/**
 * Воронка магазина: пуск и упорядоченные шаги. Шаг — карточка, пауза, ветка
 * по кнопке или дело продавцу. Повтор сохранения не двоит шаги: позиции
 * выдаёт база заново. Отправку заявляет claim до сообщения.
 */

import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "../core/db";
import { CARD_LANGS, type CardChannel, type CardLang } from "./card";

/**
 * Комментария среди пусков нет (разбор 6.5): комментарий ведут правила
 * комментариев (comments.ts — публичный ответ и две ступени Direct). База
 * ещё принимает старое значение `comment`, но v4 такую воронку не сохраняет и
 * не показывает.
 */
export const TRIGGER_KINDS = ["start", "keyword", "button", "story", "broadcast"] as const;
export type TriggerKind = (typeof TRIGGER_KINDS)[number];

export const STEP_KINDS = ["card", "wait", "branch", "case"] as const;
export type StepKind = (typeof STEP_KINDS)[number];

export type FunnelStep = {
  position: number;
  kind: StepKind;
  payload: Record<string, unknown>;
};

export type Funnel = {
  id: string;
  name: string;
  triggerKind: TriggerKind;
  triggerValue: string;
  rev: number;
  steps: FunnelStep[];
};

export type SaveResult = { id: string; rev: number; saved: boolean; steps: number };

type Row = Record<string, unknown>;

function asFunnel(raw: unknown): Funnel {
  const r = raw as {
    id: string;
    name: string;
    trigger_kind: TriggerKind;
    trigger_value: string;
    rev: number;
    steps: { position: number; kind: StepKind; payload: Record<string, unknown> }[];
  };
  return {
    id: String(r.id),
    name: String(r.name),
    triggerKind: r.trigger_kind,
    triggerValue: String(r.trigger_value ?? ""),
    rev: Number(r.rev),
    steps: (r.steps ?? []).map((s) => ({
      position: Number(s.position),
      kind: s.kind,
      payload: s.payload ?? {},
    })),
  };
}

export async function saveFunnel(
  db: V4Db,
  input: {
    botId: string;
    name: string;
    triggerKind: TriggerKind;
    triggerValue?: string;
    steps: { kind: StepKind; payload?: Record<string, unknown> }[];
    funnelId?: string;
    rev?: number;
  },
): Promise<SaveResult> {
  if (!(TRIGGER_KINDS as readonly string[]).includes(input.triggerKind))
    throw serverFailure(`v4.save_funnel: пуск «${String(input.triggerKind)}» не поддерживается`);
  const args: Record<string, unknown> = {
    p_bot_id: input.botId,
    p_name: input.name,
    p_trigger_kind: input.triggerKind,
    p_trigger_value: input.triggerValue ?? "",
    p_steps: input.steps.map((s) => ({ kind: s.kind, payload: s.payload ?? {} })),
  };
  if (input.funnelId) args.p_funnel_id = input.funnelId;
  if (input.rev != null) args.p_rev = input.rev;
  const row = (await db.call("save_funnel", args))[0]?.save_funnel as Row | undefined;
  if (!row) throw serverFailure("v4.save_funnel: пустой ответ");
  return {
    id: String(row.id),
    rev: Number(row.rev),
    saved: Boolean(row.saved),
    steps: Number(row.steps ?? 0),
  };
}

export async function listFunnels(db: V4Db, botId: string): Promise<Funnel[]> {
  const row = (await db.call("list_funnels", { p_bot_id: botId }))[0]?.list_funnels;
  const list = (typeof row === "string" ? JSON.parse(row) : row) as unknown[] | null;
  return (list ?? [])
    .map(asFunnel)
    .filter((f) => (TRIGGER_KINDS as readonly string[]).includes(f.triggerKind));
}

/** true — эту отправку ещё не заявляли. false — уже ушло, второе сообщение не шлём. */
export async function claimFunnelSend(
  db: V4Db,
  input: { botId: string; funnelId: string; externalRef: string },
): Promise<boolean> {
  const row = (
    await db.call("claim_funnel_send", {
      p_bot_id: input.botId,
      p_funnel_id: input.funnelId,
      p_external_ref: input.externalRef,
    })
  )[0]?.claim_funnel_send;
  return Boolean(row);
}

export type StepAction =
  | { type: "card"; step: FunnelStep }
  | { type: "wait"; until: string }
  | { type: "case" }
  | { type: "window" }
  | { type: "done" };

/**
 * Следующее действие. За краем 24 часов у Instagram и WhatsApp карточка не
 * уходит: продавцу дело. Ветка прыгает по номеру шага из payload.goto.
 */
export function stepAction(input: {
  steps: FunnelStep[];
  index: number;
  button?: string;
  startedAt: Date;
  now: Date;
  channel: CardChannel;
  windowOpen: boolean;
}): StepAction {
  const step = input.steps[input.index];
  if (!step) return { type: "done" };
  if (
    (input.channel === "instagram" || input.channel === "whatsapp") &&
    !input.windowOpen &&
    step.kind === "card"
  ) {
    return { type: "window" };
  }
  if (step.kind === "case") return { type: "case" };
  if (step.kind === "wait") {
    const hours = Number(step.payload.hours ?? 0);
    return {
      type: "wait",
      until: new Date(input.startedAt.getTime() + hours * 3600_000).toISOString(),
    };
  }
  if (step.kind === "branch") {
    const expect = String(step.payload.button ?? "");
    if (input.button === expect) {
      const goto = Number(step.payload.goto ?? input.index + 1);
      const next = input.steps.findIndex((s) => s.position === goto);
      // Нет шага с таким номером — идём дальше по порядку, а не молча в конец (15.2).
      return stepAction({
        ...input,
        index: next === -1 ? input.index + 1 : next,
        button: undefined,
      });
    }
    return stepAction({ ...input, index: input.index + 1 });
  }
  return { type: "card", step };
}

/**
 * Проход воронки от шага index (разбор 15.1): дела продавцу по пути открываются,
 * первая карточка уходит, а следующий шаг после неё (с паузой или без) ставится
 * заданием. Пауза до первой карточки — тоже задание, каталог вместо неё не шлём.
 * Карточка без товара не исполняется: она считается сломанной, продавцу дело (15.7).
 * Ветка без нажатой кнопки идёт дальше по порядку.
 */
export type FunnelWalk = {
  /** Сколько карточек без товара пройдено: их не исполнить, продавцу дело (15.7). */
  broken: number;
  /** Сколько шагов «дело продавцу» встретилось до карточки (или до конца). */
  cases: number;
  /** Карточка товара; null — карточки сейчас нет. */
  productId: string | null;
  /** Индекс шага карточки (для ключа отправки). */
  cardIndex: number | null;
  /** Что дальше: через сколько часов и с какого шага. null — воронка кончилась. */
  next: { hours: number; index: number } | null;
};

const WALK_LIMIT = 50;

export function walkFunnel(steps: FunnelStep[], index: number): FunnelWalk {
  let broken = 0;
  let cases = 0;
  let i = index;
  for (let n = 0; n < WALK_LIMIT && i < steps.length; n += 1) {
    const step = steps[i]!;
    if (step.kind === "case") {
      cases += 1;
      i += 1;
    } else if (step.kind === "wait") {
      return {
        broken,
        cases,
        productId: null,
        cardIndex: null,
        next: { hours: hoursOf(step), index: i + 1 },
      };
    } else if (step.kind === "branch") {
      i += 1;
    } else {
      const productId = typeof step.payload.productId === "string" ? step.payload.productId : "";
      if (!productId) {
        broken += 1;
        i += 1;
        continue;
      }
      return { broken, cases, productId, cardIndex: i, next: after(steps, i + 1) };
    }
  }
  return { broken, cases, productId: null, cardIndex: null, next: null };
}

function hoursOf(step: FunnelStep): number {
  const hours = Number(step.payload.hours ?? 0);
  return Number.isFinite(hours) && hours >= 0 ? Math.min(hours, 24 * 90) : 0;
}

function after(steps: FunnelStep[], index: number): FunnelWalk["next"] {
  if (index >= steps.length) return null;
  const step = steps[index]!;
  if (step.kind === "wait") {
    return index + 1 < steps.length ? { hours: hoursOf(step), index: index + 1 } : null;
  }
  return { hours: 0, index };
}

const STEP_LABEL: Record<StepKind, Record<CardLang, string>> = {
  card: { ru: "Карточка", kk: "Карточка", en: "Card", uz: "Karta" },
  wait: { ru: "Пауза", kk: "Кідіріс", en: "Pause", uz: "Pauza" },
  branch: { ru: "Ветка", kk: "Тармақ", en: "Branch", uz: "Tarmoq" },
  case: { ru: "Дело", kk: "Іс", en: "Case", uz: "Ish" },
};

const EMPTY: Record<CardLang, string> = {
  ru: "Воронок нет",
  kk: "Воронка жоқ",
  en: "No funnels",
  uz: "Voronkalar yo'q",
};

type RunText = {
  run: string;
  hint: string;
  sent: string;
  unknown: string;
  failed: string;
  repeat: string;
  more: string;
  notV4: string;
  noTelegram: string;
  notFound: string;
};

const RUN: Record<CardLang, RunText> = {
  ru: {
    run: "Отправить покупателям в Telegram",
    hint: "Instagram и WhatsApp пишут без шаблона только в течение суток после сообщения покупателя, туда рассылка не идёт.",
    sent: "Дошло",
    unknown: "Неизвестно",
    failed: "Не дошло",
    repeat: "Уже получали",
    more: "Не всех успели. Нажмите ещё раз: продолжим с оставшихся.",
    notV4: "Рассылка v4 работает только для магазина на v4.",
    noTelegram: "У магазина нет бота Telegram.",
    notFound: "Воронка не найдена.",
  },
  kk: {
    run: "Telegram-дағы сатып алушыларға жіберу",
    hint: "Instagram мен WhatsApp үлгісіз тек сатып алушының хабарынан кейінгі бір тәулікте жазады, жіберілім онда кетпейді.",
    sent: "Жетті",
    unknown: "Белгісіз",
    failed: "Жетпеді",
    repeat: "Бұрын алған",
    more: "Барлығына үлгермедік. Тағы басыңыз: қалғандарынан жалғастырамыз.",
    notV4: "v4 жіберілімі тек v4-тегі дүкенге жұмыс істейді.",
    noTelegram: "Дүкенде Telegram боты жоқ.",
    notFound: "Воронка табылмады.",
  },
  en: {
    run: "Send to Telegram buyers",
    hint: "Instagram and WhatsApp allow messages without a template only within a day of the buyer's last message, so the broadcast does not go there.",
    sent: "Delivered",
    unknown: "Unknown",
    failed: "Not delivered",
    repeat: "Already received",
    more: "Not everyone was reached. Press again to continue with the rest.",
    notV4: "The v4 broadcast works only for a shop on v4.",
    noTelegram: "The shop has no Telegram bot.",
    notFound: "Funnel not found.",
  },
  uz: {
    run: "Telegramdagi xaridorlarga yuborish",
    hint: "Instagram va WhatsApp shablonsiz faqat xaridor xabaridan keyingi bir sutka ichida yozadi, yuborish u yerga ketmaydi.",
    sent: "Yetdi",
    unknown: "Noma'lum",
    failed: "Yetmadi",
    repeat: "Avval olgan",
    more: "Hammaga ulgurmadik. Yana bosing: qolganlaridan davom etamiz.",
    notV4: "v4 yuborishi faqat v4 dagi do'kon uchun ishlaydi.",
    noTelegram: "Do'konda Telegram boti yo'q.",
    notFound: "Voronka topilmadi.",
  },
};

function screenLang(lang: string): CardLang {
  return (CARD_LANGS as readonly string[]).includes(lang) ? (lang as CardLang) : "ru";
}

/** Подпись шага на экране рассылок. */
export function funnelStepLabel(kind: StepKind, lang: string): string {
  return STEP_LABEL[kind][screenLang(lang)];
}

/** Пустой список говорит, что воронок нет. */
export function funnelEmpty(lang: string): string {
  return EMPTY[screenLang(lang)];
}

/** Кнопка пуска рассылки. Тот же номер запуска вторую карточку не шлёт. */
export function funnelRunText(lang: string): RunText {
  return RUN[screenLang(lang)];
}

/** Итог рассылки одной строкой: сколько дошло, не дошло, неизвестно, уже получали. */
export function funnelRunNote(
  lang: string,
  r:
    | { ok: true; sent: number; unknown: number; failed: number; repeat: number; more: boolean }
    | { ok: false; code: "not_found" | "not_v4" | "no_telegram" },
): string {
  const t = RUN[screenLang(lang)];
  if (!r.ok)
    return r.code === "not_v4" ? t.notV4 : r.code === "no_telegram" ? t.noTelegram : t.notFound;
  const line = `${t.sent}: ${r.sent} · ${t.failed}: ${r.failed} · ${t.unknown}: ${r.unknown} · ${t.repeat}: ${r.repeat}`;
  return r.more ? `${line}. ${t.more}` : line;
}

/** Один список: имя и шаги. Повтор строки сюда не попадает. */
export function funnelScreen(
  funnels: Funnel[],
  lang: string,
): { empty: string } | { lines: { id: string; text: string }[] } {
  if (funnels.length === 0) return { empty: funnelEmpty(lang) };
  return {
    lines: funnels.map((f) => ({
      id: f.id,
      text: `${f.name} · ${f.steps.map((s) => funnelStepLabel(s.kind, lang)).join(" → ")}`,
    })),
  };
}
