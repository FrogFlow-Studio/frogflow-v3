import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "../core/db";

/**
 * Допродажа в карточке (064): «с этим берут» — до 3 связанных товаров. Сохранение
 * заменяет список целиком; в выдаче — только живые товары, по порядку.
 */
export type RelatedProduct = { id: string; title: string };
export const LINKS_MAX = 3;
export type LinksCode = "no_product" | "bad_related" | "too_many";

export async function productLinks(
  db: V4Db,
  botId: string,
  productId: string,
): Promise<RelatedProduct[]> {
  const rows = await db.call("product_links_of", { p_bot_id: botId, p_product_id: productId });
  return rows.map((r) => ({ id: String(r.id), title: String(r.title) }));
}

export async function setProductLinks(
  db: V4Db,
  input: { botId: string; productId: string; related: string[]; by: string },
): Promise<{ ok: true } | { ok: false; code: LinksCode }> {
  if (input.related.length > LINKS_MAX) return { ok: false, code: "too_many" };
  const r = (
    await db.call("set_product_links", {
      p_bot_id: input.botId,
      p_product_id: input.productId,
      p_related: input.related,
      p_by: input.by,
    })
  )[0]?.set_product_links;
  if (typeof r !== "string") throw serverFailure("v4.set_product_links: пустой ответ");
  return r === "ok" ? { ok: true } : { ok: false, code: r as LinksCode };
}
