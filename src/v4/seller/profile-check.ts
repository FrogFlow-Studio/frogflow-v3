import { isParkedModel, type AgentModel } from "../agent/model";
import { aiHold, aiRelease, aiSettle } from "../agent/wallet";
import type { V4Db } from "../core/db";
import { listProducts } from "../core/platform";
import { type SellerProfile, profileText } from "./prompt";
import { sellerSettings } from "./settings";
import type { BuyerLang } from "./texts";

/**
 * Проверка анкеты продавца (план, идея 24): то, чего не видит «готовность» (она
 * смотрит только, заполнено ли поле). Правила в коде, бесплатно и сразу: нет
 * условий возврата; срок доставки в анкете и в описании товара расходится.
 * Остальное — по кнопке одним вызовом модели с баланса ИИ (модель на стоянке,
 * пока нет бюджета). Ничего не меняет: только подсказки продавцу.
 */
export type ProfileIssue =
  | { kind: "no_returns" }
  | { kind: "delivery_days"; product: string; profile: string; card: string };

const RETURNS =
  /возврат|вернуть|верн[её]м|обмен|қайтар|айырбас|\breturns?\b|refund|exchange|qaytar|almashtir/iu;
const DELIVERY = /достав|жеткіз|deliver|shipping|yetkaz/iu;
const DAYS =
  /(\d{1,2})(?:\s*[-–—]\s*(\d{1,2}))?\s*(?:рабоч\S*\s+)?(?:дн|день|дня|сут|күн|days?\b|kun)/giu;

/** Сроки в днях из текста: «3 дня» → [3, 3], «2–5 дней» → [2, 5]. */
export function dayRanges(text: string): [number, number][] {
  const out: [number, number][] = [];
  for (const m of text.matchAll(DAYS)) {
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    out.push([Math.min(a, b), Math.max(a, b)]);
  }
  return out;
}

const fmt = (r: [number, number][]) =>
  r.map(([a, b]) => (a === b ? String(a) : `${a}–${b}`)).join(", ");

/** Срок из описания товара, который не попадает ни в один срок анкеты. */
function daysConflict(profile: [number, number][], card: [number, number][]): boolean {
  if (profile.length === 0 || card.length === 0) return false;
  const lo = Math.min(...profile.map((r) => r[0]));
  const hi = Math.max(...profile.map((r) => r[1]));
  return card.some(([a, b]) => a < lo || b > hi);
}

export function profileIssues(
  profile: SellerProfile,
  products: { title: string; description: string | null }[],
): ProfileIssue[] {
  const issues: ProfileIssue[] = [];
  if (!RETURNS.test(profileText(profile))) issues.push({ kind: "no_returns" });
  const promised = dayRanges(profile.delivery_terms ?? "");
  for (const p of products) {
    const text = p.description ?? "";
    if (!DELIVERY.test(text)) continue;
    const card = dayRanges(text);
    if (daysConflict(promised, card))
      issues.push({
        kind: "delivery_days",
        product: p.title,
        profile: fmt(promised),
        card: fmt(card),
      });
  }
  return issues;
}

export async function shopProfileIssues(db: V4Db, botId: string): Promise<ProfileIssue[] | null> {
  const s = await sellerSettings(db, botId);
  if (!s) return null;
  const products = (await listProducts(db, botId)).filter((p) => p.status === "active");
  return profileIssues(s.profile, products);
}

export const ISSUE_TEXTS: Record<ProfileIssue["kind"], Record<BuyerLang, string>> = {
  no_returns: {
    ru: "В анкете нет условий возврата или обмена — на вопрос «можно вернуть?» бот передаст вопрос вам.",
    kk: "Сауалнамада қайтару не айырбастау шарттары жоқ — «қайтаруға бола ма?» сұрағын бот сізге жібереді.",
    en: "The profile has no return or exchange terms — the bot will pass “can I return it?” to you.",
    uz: "Anketada qaytarish yoki almashtirish shartlari yo'q — «qaytarsa bo'ladimi?» savolini bot sizga yuboradi.",
  },
  delivery_days: {
    ru: "Срок доставки расходится: в анкете {profile} дн., в товаре «{product}» — {card} дн. Бот назовёт срок из анкеты.",
    kk: "Жеткізу мерзімі сәйкес емес: сауалнамада {profile} күн, «{product}» тауарында — {card} күн. Бот сауалнамадағы мерзімді айтады.",
    en: "Delivery times differ: the profile says {profile} days, the product “{product}” says {card}. The bot will use the profile.",
    uz: "Yetkazish muddati mos emas: anketada {profile} kun, «{product}» mahsulotida — {card} kun. Bot anketadagi muddatni aytadi.",
  },
};

export function issueText(issue: ProfileIssue, lang: BuyerLang): string {
  const t = ISSUE_TEXTS[issue.kind][lang];
  return issue.kind === "delivery_days"
    ? t
        .replace("{profile}", issue.profile)
        .replace("{product}", issue.product)
        .replace("{card}", issue.card)
    : t;
}

/** Сколько товаров уходит модели в одном запросе. */
export const CHECK_PRODUCTS = 100;

export type AiCheckResult =
  | { ok: true; notes: string[]; costMicroUsd: number }
  | { ok: false; code: "parked" | "no_shop" | "wallet_empty" | "limit_day" | "bad_answer" };

const LANG_NAME: Record<BuyerLang, string> = {
  ru: "Russian",
  kk: "Kazakh",
  en: "English",
  uz: "Uzbek (Latin script)",
};

const system = (lang: BuyerLang) =>
  [
    "You review the profile of a small online shop that an AI sales assistant answers buyers from, and its product cards.",
    "Find up to 5 concrete problems that would make the assistant answer wrongly or pass questions to the seller: missing terms (returns, delivery, payment), contradictions between the profile and the cards (times, prices, conditions), vague promises.",
    `Each note: one short sentence in ${LANG_NAME[lang]}, quoting the conflicting words. No generic advice. Do not invent facts.`,
    'Answer with JSON only: {"notes":["...", "..."]}. If there are no problems, {"notes":[]}.',
  ].join("\n");

/** Разбор ответа модели: до 5 непустых заметок по 300 знаков, иначе null. */
export function parseNotes(text: string): string[] | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const raw = JSON.parse(text.slice(start, end + 1)) as { notes?: unknown };
    if (!Array.isArray(raw.notes)) return null;
    return raw.notes
      .filter((n): n is string => typeof n === "string" && n.trim() !== "")
      .map((n) => n.trim().slice(0, 300))
      .slice(0, 5);
  } catch {
    return null;
  }
}

/** ИИ-проверка анкеты одним вызовом с баланса ИИ: бронь до вызова, плохой ответ — бронь назад. */
export async function aiProfileCheck(input: {
  db: V4Db;
  walletDb: V4Db;
  model: AgentModel;
  markupBp: () => Promise<number>;
  botId: string;
  lang: BuyerLang;
  now?: Date;
}): Promise<AiCheckResult> {
  if (isParkedModel(input.model)) return { ok: false, code: "parked" };
  const s = await sellerSettings(input.db, input.botId);
  if (!s) return { ok: false, code: "no_shop" };
  // Модели — первые CHECK_PRODUCTS товаров (бюджет запроса); сколько всего, она видит в запросе.
  const active = (await listProducts(input.db, input.botId)).filter((p) => p.status === "active");
  const products = active
    .slice(0, CHECK_PRODUCTS)
    .map((p) => ({ title: p.title, price: p.priceMinor / 100, description: p.description }));
  const nowArg = input.now ? { now: input.now } : {};
  const hold = await aiHold(input.db, {
    botId: input.botId,
    purpose: "profile_check",
    mode: "live",
    ...nowArg,
  });
  if (!hold.ok) return { ok: false, code: hold.reason };
  let holdId: number | null = hold.holdId;
  try {
    const turn = await input.model.turn({
      system: [{ text: system(input.lang), cache: true }],
      messages: [
        {
          role: "user",
          content: JSON.stringify({
            profile: s.profile,
            products,
            products_total: active.length,
          }),
        },
      ],
      tools: [],
      toolChoice: "none",
      signal: AbortSignal.timeout(60_000),
    });
    const notes = parseNotes(turn.text);
    if (!notes) return { ok: false, code: "bad_answer" };
    const id = holdId;
    holdId = null;
    const cost = await aiSettle(input.walletDb, {
      botId: input.botId,
      holdId: id,
      apiMicroUsd: turn.costMicroUsd,
      markupBp: await input.markupBp(),
      ...nowArg,
    });
    return { ok: true, notes, costMicroUsd: cost };
  } finally {
    if (holdId !== null)
      await aiRelease(input.walletDb, { botId: input.botId, holdId, ...nowArg }).catch(
        () => undefined,
      );
  }
}
