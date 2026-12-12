import { reportError } from "@/lib/errors";
import type { V4Db } from "../db";

/**
 * Одна корзина покупателя на чат и Mini App (migrations/v4/115-shared-cart.sql,
 * разбор 10.7, 19.1, 9.6). Mini App пишет её целиком условной записью по версии,
 * чат читает и делает из неё предложение. Цена заказа — из базы, снимок в строке
 * только для показа.
 */

export const CART_MAX_LINES = 10;
export const CART_MAX_QTY = 99;

export type CartLine = {
  productId: string;
  variantId: string | null;
  qty: number;
  kind: "digital" | "physical";
  /** Снимок для показа (название, цена в основных единицах, валюта, фото). */
  name: string;
  price: number;
  currency: string;
  image: string | null;
};

export type SharedCart = { lines: CartLine[]; rev: number; offerId: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Строка из базы или от клиента; чужое и битое отбрасываем, а не падаем. */
export function asCartLine(v: unknown): CartLine | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  const productId = typeof r.productId === "string" ? r.productId : "";
  const variantId = r.variantId == null ? null : typeof r.variantId === "string" ? r.variantId : "";
  if (!UUID.test(productId) || (variantId !== null && !UUID.test(variantId))) return null;
  const kind = r.kind === "physical" ? "physical" : r.kind === "digital" ? "digital" : null;
  if (!kind) return null;
  const qtyRaw = Number(r.qty);
  if (!Number.isInteger(qtyRaw) || qtyRaw < 1) return null;
  const qty = kind === "digital" ? 1 : Math.min(CART_MAX_QTY, qtyRaw);
  const price = Number(r.price);
  return {
    productId: productId.toLowerCase(),
    variantId: variantId ? variantId.toLowerCase() : null,
    qty,
    kind,
    name: typeof r.name === "string" ? r.name.slice(0, 200) : "",
    price: Number.isFinite(price) && price >= 0 ? price : 0,
    currency: typeof r.currency === "string" && /^[A-Z]{3}$/.test(r.currency) ? r.currency : "KZT",
    image: typeof r.image === "string" && r.image.length <= 500 ? r.image : null,
  };
}

/** Строки без повторов (одна строка на товар и вариант), не больше 10. */
export function cleanLines(input: readonly unknown[]): CartLine[] {
  const out: CartLine[] = [];
  for (const v of input) {
    const l = asCartLine(v);
    if (!l) continue;
    if (out.some((o) => o.productId === l.productId && o.variantId === l.variantId)) continue;
    if (out.length >= CART_MAX_LINES) break;
    out.push(l);
  }
  return out;
}

export async function readCart(db: V4Db, botId: string, buyerId: string): Promise<SharedCart> {
  const rows = await db.call("cart_of", { p_bot_id: botId, p_buyer_id: buyerId });
  const r = rows[0];
  const lines = Array.isArray(r?.lines) ? cleanLines(r.lines as unknown[]) : [];
  return {
    lines,
    rev: Number(r?.rev ?? 0) || 0,
    offerId: typeof r?.offer_id === "string" ? r.offer_id : null,
  };
}

/** Записать корзину, если её не поменяли с версии rev. null — поменяли: перечитать. */
export async function saveCart(
  db: V4Db,
  botId: string,
  buyerId: string,
  lines: readonly unknown[],
  rev: number,
): Promise<number | null> {
  const rows = await db.call("cart_save", {
    p_bot_id: botId,
    p_buyer_id: buyerId,
    p_lines: cleanLines(lines),
    p_rev: rev,
  });
  const n = rows[0]?.cart_save;
  return n == null ? null : Number(n);
}

/** Чат сделал из корзины версии rev предложение: его оплата очистит корзину. */
export async function markCartOffered(
  db: V4Db,
  botId: string,
  buyerId: string,
  rev: number,
  offerId: string,
): Promise<boolean> {
  const rows = await db.call("cart_offered", {
    p_bot_id: botId,
    p_buyer_id: buyerId,
    p_rev: rev,
    p_offer_id: offerId,
  });
  return rows[0]?.cart_offered === true;
}

/**
 * Заказ оформлен. offerId — очистить, только если предложение сделано из этой
 * корзины; rev — только если корзину не поменяли после того, как из неё собрали заказ.
 */
export async function clearCart(
  db: V4Db,
  botId: string,
  buyerId: string,
  only: { offerId?: string; rev?: number } = {},
): Promise<boolean> {
  const rows = await db.call("cart_clear", {
    p_bot_id: botId,
    p_buyer_id: buyerId,
    ...(only.offerId ? { p_offer_id: only.offerId } : {}),
    ...(only.rev !== undefined ? { p_rev: only.rev } : {}),
  });
  return rows[0]?.cart_clear === true;
}

/**
 * Очистить после того, как заказ уже создан. Сбой не превращает созданный заказ
 * в «не удалось»: корзина остаётся, ошибка — в журнал.
 */
export async function clearCartAfterOrder(
  db: V4Db,
  botId: string,
  buyerId: string,
  only: { offerId?: string; rev?: number },
): Promise<void> {
  try {
    await clearCart(db, botId, buyerId, only);
  } catch (e) {
    await reportError(e, { where: "v4:cart:clear", botId });
  }
}

/** Товары для предложения или заказа: вариант вместо товара, количество — повтором. */
export function cartProductIds(lines: readonly CartLine[]): string[] {
  const ids: string[] = [];
  for (const l of lines) {
    const id = l.variantId ?? l.productId;
    for (let i = 0; i < l.qty; i++) ids.push(id);
  }
  return ids;
}
