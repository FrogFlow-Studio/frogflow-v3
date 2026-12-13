import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "./db";

/**
 * Товар-набор (122, модуль bundles), как в v3 (core/bundles): набор — обычный
 * товар со своей ценой, а состав — составляющие и штуки на один набор. Продажа
 * набора списывает составляющие (take_stock), отмена возвращает; составляющей
 * нет — набор «закончился» или предзаказ. Набор в наборе не бывает.
 */

export const BUNDLE_PARTS_MAX = 20;
export const BUNDLE_QTY_MAX = 99;

export type BundlePart = { productId: string; qty: number };

export type ProductBundle = {
  /** Сколько наборов собирается из остатков; null — склад не ведёт ни одна составляющая. */
  onHand: number | null;
  items: {
    productId: string;
    title: string;
    variantLabel: string | null;
    qty: number;
    status: string;
    trackStock: boolean;
    onHand: number | null;
  }[];
};

export type SetBundleResult =
  | { ok: true; items: number; active: boolean }
  | { ok: false; code: "nested" | "bad_items" | "not_found" };

/** Повторы складываются, штуки — целые 1–99; больше 20 составляющих — отказ. */
export function normalizeBundleParts(parts: readonly BundlePart[]): BundlePart[] | null {
  const out = new Map<string, number>();
  for (const p of parts) {
    if (!Number.isInteger(p.qty) || p.qty < 1 || p.qty > BUNDLE_QTY_MAX) return null;
    out.set(p.productId, (out.get(p.productId) ?? 0) + p.qty);
  }
  if (out.size > BUNDLE_PARTS_MAX || [...out.values()].some((q) => q > BUNDLE_QTY_MAX)) return null;
  return [...out].map(([productId, qty]) => ({ productId, qty }));
}

export async function setProductBundle(
  db: V4Db,
  input: { botId: string; productId: string; parts: readonly BundlePart[]; by: string },
): Promise<SetBundleResult> {
  const parts = normalizeBundleParts(input.parts);
  if (!parts) return { ok: false, code: "bad_items" };
  try {
    const r = (
      await db.call("set_product_bundle", {
        p_bot_id: input.botId,
        p_product_id: input.productId,
        p_items: parts.map((p) => ({ product_id: p.productId, qty: p.qty })),
        p_by: input.by,
      })
    )[0]?.set_product_bundle as Record<string, unknown> | undefined;
    if (!r) throw serverFailure("v4.set_product_bundle: пустой ответ");
    return { ok: true, items: Number(r.items), active: r.active === true };
  } catch (e) {
    const m = e instanceof Error ? e.message : "";
    if (m.includes("v4:bundle_nested")) return { ok: false, code: "nested" };
    if (m.includes("v4:bundle_items")) return { ok: false, code: "bad_items" };
    if (m.includes("v4:product_not_found")) return { ok: false, code: "not_found" };
    throw e;
  }
}

export async function productBundle(
  db: V4Db,
  botId: string,
  productId: string,
): Promise<ProductBundle> {
  const r = (await db.call("product_bundle", { p_bot_id: botId, p_product_id: productId }))[0]
    ?.product_bundle as { on_hand?: unknown; items?: unknown } | null | undefined;
  const items = Array.isArray(r?.items) ? (r.items as Record<string, unknown>[]) : [];
  return {
    onHand: r?.on_hand == null ? null : Number(r.on_hand),
    items: items.map((i) => ({
      productId: String(i.product_id),
      title: String(i.title ?? ""),
      variantLabel: i.variant_label == null ? null : String(i.variant_label),
      qty: Number(i.qty),
      status: String(i.status),
      trackStock: i.track_stock === true,
      onHand: i.on_hand == null ? null : Number(i.on_hand),
    })),
  };
}
