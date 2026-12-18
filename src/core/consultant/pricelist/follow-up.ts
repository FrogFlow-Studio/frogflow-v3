import type { ConsultantProduct } from "./catalog";
import type { Locale } from "@/core/i18n/locale";
import { followUpLine } from "../messages";

/**
 * Напоминание покупателю, который пропал после ответа с товаром (перенос
 * consultant-v2/follow-up.ts v1). Человек спросил цену, бот ответил — и
 * тишина. Живой менеджер через несколько часов напишет одну строку:
 * «Остались вопросы по …?». Бот делает то же, один раз на одну паузу:
 * - разговор был о товаре (в состоянии есть товары последней выдачи);
 * - с ответа бота прошло от 3 до 23 часов;
 * - с последнего сообщения самого покупателя — не больше 23 часов: Instagram
 *   и WhatsApp дают писать только 24 часа после его сообщения, позже сообщение
 *   не дойдёт (считаем по ленте Zernio, а не по ответу бота);
 * - не в нерабочие часы магазина, не на паузе, не после ответа менеджера и не
 *   пока открыта задача продавцу по этому покупателю;
 * - товар тот, о котором бот говорил в последнем ответе (не первый из поиска);
 * - покупатель не закрыл разговор сам («нет, спасибо», «дорого», «подумаю»).
 * Текст — шаблоном, без модели. Включено по умолчанию; выключает продавец —
 * consultant_followup = "off" (та же строка app_settings, что у v1).
 */
export const FOLLOW_UP_SETTING_KEY = "consultant_followup";
export const FOLLOW_UP_AFTER_MS = 3 * 60 * 60 * 1000;
export const FOLLOW_UP_UNTIL_MS = 23 * 60 * 60 * 1000;
/** Последнее сообщение покупателя не старше этого — иначе окно 24 часа закроется. */
export const BUYER_WINDOW_MS = 23 * 60 * 60 * 1000;

/** Напоминание включено: всё, кроме явного «off» (BOVI 09.10: строки не было, и оно молчало). */
export function followUpEnabled(raw: string | null | undefined): boolean {
  return raw?.trim() !== "off";
}

/**
 * Окно канала по ленте переписки: время последнего входящего покупателя.
 * Нет входящих в хвосте — окно не проверить, не пишем. Покупатель написал
 * после ответа бота — он не замолчал (бот ещё ответит), не пишем.
 */
export function buyerWindow(
  lastIncomingAt: number | null,
  lastReplyAt: string | undefined,
  now: Date,
): "open" | "closed" | "unknown" | "not_silent" {
  if (lastIncomingAt === null) return "unknown";
  const reply = Date.parse(lastReplyAt ?? "");
  if (Number.isFinite(reply) && lastIncomingAt > reply) return "not_silent";
  return now.getTime() - lastIncomingAt > BUYER_WINDOW_MS ? "closed" : "open";
}

export type FollowUpState = {
  recent?: { role: "customer" | "assistant"; text: string }[];
  last_product_ids?: string[];
  last_reply_at?: string;
  paused_until?: string;
  /** Напоминание уже ушло после ответа с этим временем. */
  followup_for?: string;
  /** Имя v1 у диалогов до переезда. */
  v2_followup_for?: string;
};

/** Модель без размера и цвета: «Uchino Полотенце махровое Zero Twist». */
export function modelName(name: string): string {
  return name
    .replace(/[\s,]*\(.*$/, "")
    .replace(/[\s,]*\d{2,3}\s*[xх×*]\s*\d{2,3}.*$/i, "")
    .replace(/,?\s*размер\s+[a-zа-я0-9/-]+.*$/i, "")
    .replace(/,?\s*цвет.*$/i, "")
    .trim();
}

/**
 * Покупатель сам закрыл разговор: «Нет, спасибо», «дороговато», «пока обожду»,
 * «ок, спасибо». Напоминание после такого читается как навязчивость (BOVI
 * 18.12: 31 из 146 напоминаний ушло после отказа). Вопрос — не закрытие:
 * «спасибо, а 160 есть?» ждёт ответа, а не напоминания.
 */
const CLOSING =
  /(^|[^\p{L}])(спасибо|спс|благодарю|не надо|не нужно|не хочу|нет|подумаю|обожду|подожду|позже|потом|дорог\p{L}*|понятно|ясно|хорошо|ок|окей|ладно|рахмет|рақмет|жоқ|kerak emas|rahmat|thanks?|thank you|no|later|ok|okay)([^\p{L}]|$)/iu;
const CLOSING_MAX_LEN = 80;
/** «Хорошо, беру», «ок, давайте закажу» — это покупка, а не отказ. */
const BUYING =
  /(бер[уё]|возьм|закаж|заказ|купл|куп[иь]|оплат|хочу|давайте|алам|сатып|buy|order|olaman)/iu;

export function customerClosed(text: string | undefined): boolean {
  const t = (text ?? "").trim();
  if (!t || t.length > CLOSING_MAX_LEN || t.includes("?")) return false;
  return CLOSING.test(t) && !BUYING.test(t.replace(/не\s+хочу/giu, ""));
}

/** Слова названия, по которым товар узнаётся в ответе бота: «Les Fleurs», «PIP», «Kleen-tex». */
const words = (text: string): string[] =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 3 && !/^\d+$/.test(w));
/** Основа слова: падежи («полотенца», «полотенцем») не мешают узнать название. */
const stem = (w: string) => w.slice(0, 5);

/**
 * Слово отличает товар, если оно есть не больше чем у пятой части прайса:
 * марка магазина («BOVI», «Uchino») и общие слова («полотенце») не годятся —
 * по ним «узнался» бы любой товар выдачи.
 */
const distinctCache = new WeakMap<readonly ConsultantProduct[], Map<string, number>>();
function stemFrequency(catalog: readonly ConsultantProduct[]): Map<string, number> {
  const hit = distinctCache.get(catalog);
  if (hit) return hit;
  const df = new Map<string, number>();
  for (const p of catalog)
    for (const s of new Set(words(modelName(p.name)).map(stem))) df.set(s, (df.get(s) ?? 0) + 1);
  distinctCache.set(catalog, df);
  return df;
}

/**
 * Товар, о котором бот говорил в последнем ответе. Раньше брался первый товар
 * поиска, и две трети напоминаний BOVI называли не то, о чём шла речь
 * (спрашивали матрас — «Остались вопросы по простыне на топпер?»). Не узнали
 * товар в ответе — напоминания нет: лучше промолчать, чем спросить не о том.
 */
export function followUpProduct(
  state: FollowUpState,
  catalog: readonly ConsultantProduct[],
): ConsultantProduct | undefined {
  const lastBot = [...(state.recent ?? [])].reverse().find((m) => m.role === "assistant")?.text;
  if (!lastBot) return undefined;
  const said = new Set(words(lastBot).map(stem));
  const lower = lastBot.toLowerCase();
  const df = stemFrequency(catalog);
  const limit = Math.max(1, Math.floor(catalog.length / 5));
  let best: ConsultantProduct | undefined;
  let bestScore = 0;
  for (const id of state.last_product_ids ?? []) {
    const product = catalog.find((p) => p.id === id);
    if (!product) continue;
    let score = 0;
    const category = product.category.trim().toLowerCase();
    const sameCategory = catalog.filter((p) => p.category === product.category).length;
    if (category.length >= 3 && lower.includes(category) && sameCategory <= limit) score += 2;
    for (const s of new Set(words(modelName(product.name)).map(stem)))
      if (said.has(s) && (df.get(s) ?? 0) <= limit) score += 1;
    if (score > bestScore) {
      best = product;
      bestScore = score;
    }
  }
  return best;
}

/** Текст напоминания на языке покупателя (customer.state.locale → язык магазина → ru). */
export function followUpText(
  state: FollowUpState,
  catalog: ConsultantProduct[],
  locale: Locale = "ru",
): string | null {
  const lastCustomer = [...(state.recent ?? [])].reverse().find((m) => m.role === "customer");
  if (customerClosed(lastCustomer?.text)) return null;
  const product = followUpProduct(state, catalog);
  if (!product) return null;
  const model = modelName(product.name);
  if (!model) return null;
  return followUpLine(locale, model);
}

export function isFollowUpCandidate(state: FollowUpState, now: Date, offHours: boolean): boolean {
  if (offHours) return false;
  // Пауза — менеджер в диалоге или передача: напоминать от бота нельзя.
  if (state.paused_until && Date.parse(state.paused_until) > now.getTime()) return false;
  if (!state.last_product_ids?.length) return false;
  const at = Date.parse(state.last_reply_at ?? "");
  if (!Number.isFinite(at)) return false;
  const silence = now.getTime() - at;
  if (silence < FOLLOW_UP_AFTER_MS || silence > FOLLOW_UP_UNTIL_MS) return false;
  return (state.followup_for ?? state.v2_followup_for) !== state.last_reply_at;
}

/** История с напоминанием: к последней реплике бота, чтобы роли чередовались. */
export function recentWithFollowUp(
  state: Pick<FollowUpState, "recent">,
  text: string,
): NonNullable<FollowUpState["recent"]> {
  const recent = [...(state.recent ?? [])];
  const last = recent[recent.length - 1];
  if (last?.role === "assistant") {
    recent[recent.length - 1] = { ...last, text: `${last.text}\n\n${text}`.slice(0, 1200) };
  } else {
    recent.push({ role: "assistant", text });
  }
  return recent;
}
