/**
 * Общие шаги хода магазина: показать карточку, тишина, язык, воронка, покупатель.
 */

import { sha256Hex } from "@/lib/hash";
import { openCase } from "../../core/cases/cases";
import type { V4Db } from "../../core/db";
import { touchBuyer } from "../../core/platform";
import { deliverPlan, type CardChannel, type CardLang, type ShopCard } from "../card";
import { startFunnel, type FunnelStart } from "../funnel-start";
import { isPlusReply } from "../words";
import {
  ShopModules,
  ShopReferral,
  moduleOn,
  ShopMemory,
  SecondStep,
  AUTOMATION_MS,
  SaveProof,
  ShopTap,
  ShopTurnResult,
  CHOICE_MS,
} from "./memory";

const NO_FUNNEL: FunnelStart = {
  taken: false,
  repeat: false,
  delivery: null,
  offerId: null,
};

/** Автоворонка — модуль funnel: без него пуск не идёт, ход продолжается обычным путём. */
export function funnelIf(
  mods: ShopModules,
  ...args: Parameters<typeof startFunnel>
): Promise<FunnelStart> {
  return moduleOn(mods, "funnel") ? startFunnel(...args) : Promise.resolve(NO_FUNNEL);
}

export function inboundOpen(input: { windowOpen?: boolean }): boolean {
  return input.windowOpen !== false;
}

export async function spokenLang(
  db: V4Db,
  input: { botId: string; channel: CardChannel; chatId: string; memory: ShopMemory },
): Promise<string> {
  if (input.memory.draft.lang) return input.memory.draft.lang;
  const row = await db.call("buyer_language", {
    p_bot_id: input.botId,
    p_channel: input.channel,
    p_external_id: input.chatId,
  });
  const lang = row[0]?.buyer_language;
  return typeof lang === "string" && lang !== "" ? lang : "ru";
}

export function fromLaunch(memory: ShopMemory, run: FunnelStart): ShopTurnResult | null {
  if (!run.taken) return null;
  if (run.delivery) {
    if (run.offerId) memory.offerId = run.offerId;
    return { memory, delivery: run.delivery, silent: false };
  }
  if (run.repeat) return quiet(memory);
  return null;
}

/**
 * «+» после сообщения правила Zernio: вторая ступень этого правила (текст и
 * кнопки из его меты); без ступени «+» идёт обычным путём. Один раз: память правила
 * стирается, следующий «+» — обычное слово.
 */
export async function automationStep(
  input: {
    botId: string;
    channel: CardChannel;
    tap: ShopTap;
    secondStep?: SecondStep;
    now?: number;
  },
  memory: ShopMemory,
): Promise<ShopTurnResult | null> {
  const auto = memory.automation;
  if (!auto || input.channel !== "instagram" || input.tap.kind !== "text") return null;
  const now = input.now ?? Date.now();
  if (now - auto.at > AUTOMATION_MS) {
    delete memory.automation;
    return null;
  }
  if (!isPlusReply(input.tap.text)) return null;
  delete memory.automation;
  const step = input.secondStep ? await input.secondStep(auto.id) : null;
  if (!step) return null;
  return show(input.channel, memory, {
    screen: "product",
    text: step.text,
    buttons: step.buttons.slice(0, 3),
  });
}

export function quiet(memory: ShopMemory): ShopTurnResult {
  return { memory, delivery: null, silent: true };
}

const CHOICE_HEAD: Record<CardLang, string> = {
  ru: "Или напишите номер:",
  kk: "Немесе нөмірін жазыңыз:",
  en: "Or reply with a number:",
  uz: "Yoki raqamini yozing:",
};

export function show(
  channel: CardChannel,
  memory: ShopMemory,
  card: ShopCard,
  videoNote: ShopCard["videoNote"] | null = null,
): ShopTurnResult {
  if (videoNote) card = { ...card, videoNote };
  const options = card.buttons.filter((b) => !b.webAppUrl && !b.url);
  if (
    channel !== "telegram" &&
    (((card.screen === "checkout" || card.screen === "lesson") && options.length > 3) ||
      card.screen === "quiz")
  ) {
    memory.choices = { data: options.map((b) => b.data), at: Date.now() };
    const list = options.map((b, i) => `${i + 1}. ${b.label}`).join("\n");
    card = { ...card, text: `${card.text}\n\n${CHOICE_HEAD[langKey(memory)]}\n${list}` };
  } else {
    delete memory.choices;
  }
  return {
    memory,
    delivery: deliverPlan(channel, card, memory.messageId),
    silent: false,
  };
}

/** Номер варианта шага оформления, пока список свежий; иначе null. */
export function pickedChoice(memory: ShopMemory, text: string, now: number): string | null {
  const c = memory.choices;
  if (!c || now - c.at > CHOICE_MS) return null;
  const m = /^\s*(\d{1,2})\s*[.)]?\s*$/.exec(text);
  if (!m) return null;
  return c.data[Number(m[1]) - 1] ?? null;
}

export async function buyerOf(
  db: V4Db,
  input: {
    botId: string;
    channel: CardChannel;
    chatId: string;
    memory: ShopMemory;
    country?: string | null;
    language?: string | null;
  },
): Promise<string> {
  const buyerId = await touchBuyer(db, {
    botId: input.botId,
    channel: input.channel,
    externalId: input.chatId,
    country: input.country ?? null,
    language: input.language ?? null,
  });
  input.memory.buyerId = buyerId;
  return buyerId;
}

export async function rememberHuman(db: V4Db, botId: string, memory: ShopMemory): Promise<void> {
  memory.handoff = true;
  if (!memory.buyerId) return;
  await openCase(db, {
    botId,
    kind: "handoff",
    dedupeKey: `shop:${memory.buyerId}`,
    by: "buyer",
    buyerId: memory.buyerId,
    ...(memory.orderId ? { orderId: memory.orderId } : {}),
  });
}

export function cardLang(lang: string): CardLang {
  return lang === "kk" || lang === "en" || lang === "uz" ? lang : "ru";
}

/** Процент скидки за приглашение: настройка продавца 1–100, иначе 10 (как v3). */
export async function referralPercent(referral: ShopReferral | undefined): Promise<number> {
  const n = referral ? await referral.percent() : 10;
  return Number.isInteger(n) && n >= 1 && n <= 100 ? n : 10;
}

export function langKey(memory: ShopMemory): CardLang {
  const l = memory.draft.lang;
  return l === "kk" || l === "en" || l === "uz" ? l : "ru";
}

/** Путь чека в бакете. Пустые байты не пишем. Сбой хранения — исключение, строка чека не создаётся. */
export async function keepProof(
  save: SaveProof | undefined,
  botId: string,
  bytes: Uint8Array,
): Promise<{ path: string; fingerprint: string } | null> {
  if (bytes.byteLength === 0) return null;
  const fingerprint = sha256Hex(bytes);
  const path = `${botId}/receipt-${fingerprint}`;
  if (save) await save(path, bytes);
  return { path, fingerprint };
}
