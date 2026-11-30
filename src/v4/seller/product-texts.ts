import { serverFailure } from "@/lib/server-failure";
import { isParkedModel, type AgentModel } from "../agent/model";
import { aiHold, aiRelease, aiSettle } from "../agent/wallet";
import type { V4Db } from "../core/db";
import { listProducts } from "../core/platform";

/**
 * Перевод карточки на 4 языка (065): название и описание товара на ru/kk/en/uz.
 * Черновик пишет модель одним вызовом с баланса ИИ магазина; сохраняет продавец,
 * проверив. Без перевода покупатель видит исходный текст.
 */
export const TEXT_LANGS = ["ru", "kk", "en", "uz"] as const;
export type TextLang = (typeof TEXT_LANGS)[number];
export type ProductText = { lang: TextLang; title: string; description: string | null };
export type TextCode = "no_product" | "bad_lang" | "too_long";

const isLang = (v: unknown): v is TextLang => (TEXT_LANGS as readonly unknown[]).includes(v);

export async function productTexts(
  db: V4Db,
  botId: string,
  productId: string,
): Promise<ProductText[]> {
  const rows = await db.call("product_texts_of", { p_bot_id: botId, p_product_id: productId });
  return rows
    .filter((r) => isLang(r.lang))
    .map((r) => ({
      lang: r.lang as TextLang,
      title: String(r.title),
      description: (r.description as string | null) ?? null,
    }));
}

/** Сохранить перевод на один язык; пустое название убирает перевод. */
export async function setProductText(
  db: V4Db,
  input: {
    botId: string;
    productId: string;
    lang: TextLang;
    title: string;
    description: string | null;
    by: string;
  },
): Promise<{ ok: true } | { ok: false; code: TextCode }> {
  const r = (
    await db.call("set_product_text", {
      p_bot_id: input.botId,
      p_product_id: input.productId,
      p_lang: input.lang,
      p_title: input.title,
      p_description: input.description,
      p_by: input.by,
    })
  )[0]?.set_product_text;
  if (typeof r !== "string") throw serverFailure("v4.set_product_text: пустой ответ");
  return r === "ok" ? { ok: true } : { ok: false, code: r as TextCode };
}

/** Названия на языке покупателя (перевод, иначе исходное), id → название. */
export async function localTitles(
  db: V4Db,
  botId: string,
  ids: string[],
  lang: string,
): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await db.call("local_titles", { p_bot_id: botId, p_ids: ids, p_lang: lang });
  return new Map(rows.map((r) => [String(r.id), String(r.title)]));
}

export type TranslateResult =
  | { ok: true; drafts: ProductText[]; costMicroUsd: number }
  | { ok: false; code: "parked" | "wallet_empty" | "limit_day" | "no_product" | "bad_answer" };

const SYSTEM = [
  "You translate one product card of a small online shop into Russian (ru), Kazakh (kk), English (en) and Uzbek in Latin script (uz).",
  "Keep brand names, sizes, numbers, prices and units exactly as in the source. Do not add claims, prices or promises that are not in the source.",
  'Answer with JSON only, no other text: {"ru":{"title":"...","description":"..."},"kk":{...},"en":{...},"uz":{...}}.',
  "If the source has no description, use null for every description. Title up to 200 characters, description up to 4000.",
].join("\n");

/** Разбор ответа модели: все 4 языка, непустые названия в пределах длины, иначе null. */
export function parseTranslation(text: string, hasDescription: boolean): ProductText[] | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const out: ProductText[] = [];
  for (const lang of TEXT_LANGS) {
    const v = (raw as Record<string, unknown>)[lang] as
      { title?: unknown; description?: unknown } | undefined;
    const title = typeof v?.title === "string" ? v.title.trim() : "";
    const description =
      hasDescription && typeof v?.description === "string" && v.description.trim()
        ? v.description.trim()
        : null;
    if (!title || title.length > 200 || (description?.length ?? 0) > 4000) return null;
    out.push({ lang, title, description });
  }
  return out;
}

/**
 * Черновик перевода одним вызовом модели. Бронь с баланса ИИ до вызова; ответ не
 * разобрался или сбой — бронь возвращается, магазин не платит. Ничего не сохраняет.
 */
export async function translateProduct(input: {
  db: V4Db;
  walletDb: V4Db;
  model: AgentModel;
  markupBp: () => Promise<number>;
  botId: string;
  productId: string;
  now?: Date;
}): Promise<TranslateResult> {
  if (isParkedModel(input.model)) return { ok: false, code: "parked" };
  const product = (await listProducts(input.db, input.botId)).find(
    (p) => p.id === input.productId && p.status === "active",
  );
  if (!product) return { ok: false, code: "no_product" };
  const nowArg = input.now ? { now: input.now } : {};
  const hold = await aiHold(input.db, {
    botId: input.botId,
    purpose: "translate",
    mode: "live",
    ...nowArg,
  });
  if (!hold.ok) return { ok: false, code: hold.reason };
  let holdId: number | null = hold.holdId;
  try {
    const turn = await input.model.turn({
      system: [{ text: SYSTEM, cache: true }],
      messages: [
        {
          role: "user",
          content: JSON.stringify({ title: product.title, description: product.description }),
        },
      ],
      tools: [],
      toolChoice: "none",
      signal: AbortSignal.timeout(45_000),
    });
    const drafts = parseTranslation(turn.text, Boolean(product.description?.trim()));
    if (!drafts) return { ok: false, code: "bad_answer" };
    const id = holdId;
    holdId = null;
    const cost = await aiSettle(input.walletDb, {
      botId: input.botId,
      holdId: id,
      apiMicroUsd: turn.costMicroUsd,
      markupBp: await input.markupBp(),
      ...nowArg,
    });
    return { ok: true, drafts, costMicroUsd: cost };
  } finally {
    if (holdId !== null)
      await aiRelease(input.walletDb, { botId: input.botId, holdId, ...nowArg }).catch(
        () => undefined,
      );
  }
}
