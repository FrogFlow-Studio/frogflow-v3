/**
 * Воронка магазина: пуск и упорядоченные шаги. Шаг — карточка, пауза, ветка
 * по кнопке или дело продавцу. Повтор сохранения не двоит шаги: позиции
 * выдаёт база заново. Отправку заявляет claim до сообщения.
 */

import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "../core/db";
import { CARD_LANGS, type CardChannel, type CardLang } from "./card";

export const TRIGGER_KINDS = [
  "start",
  "keyword",
  "button",
  "comment",
  "story",
  "broadcast",
] as const;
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
  return (list ?? []).map(asFunnel);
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
      return stepAction({
        ...input,
        index: next === -1 ? input.steps.length : next,
        button: undefined,
      });
    }
    return stepAction({ ...input, index: input.index + 1 });
  }
  return { type: "card", step };
}

/** Карточка, затем пауза, затем ещё карточка. Иначе крону нечего слать. */
export function waitAfterCard(funnel: Funnel): { hours: number; productId: string } | null {
  const cardAt = funnel.steps.findIndex((s) => s.kind === "card");
  if (cardAt < 0) return null;
  const wait = funnel.steps[cardAt + 1];
  const next = funnel.steps[cardAt + 2];
  if (!wait || wait.kind !== "wait" || !next || next.kind !== "card") return null;
  const productId = typeof next.payload.productId === "string" ? next.payload.productId : "";
  if (!productId) return null;
  const hours = Number(wait.payload.hours ?? 0);
  if (!Number.isFinite(hours) || hours < 0) return null;
  return { hours, productId };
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

const RUN: Record<CardLang, { run: string; chat: string; sent: string; again: string }> = {
  ru: { run: "Пуск", chat: "Чат", sent: "Ушло", again: "Уже уходило" },
  kk: { run: "Жіберу", chat: "Чат нөмірі", sent: "Кетті", again: "Бұрын кеткен" },
  en: { run: "Send", chat: "Chat", sent: "Sent", again: "Already sent" },
  uz: { run: "Yuborish", chat: "Chat raqami", sent: "Ketdi", again: "Allaqachon ketgan" },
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
export function funnelRunText(lang: string): {
  run: string;
  chat: string;
  sent: string;
  again: string;
} {
  return RUN[screenLang(lang)];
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
