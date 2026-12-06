import { attempt, type V4Db, type V4Result } from "../core/db";

/**
 * Варианты товара (096): «размер M», «красный». Вариант — свой товар с
 * parent_id; вид, «вещь» и учёт остатка — как у товара. Удаления нет: снять с
 * продажи (решение 2).
 */
export type Variant = {
  id: string;
  label: string;
  priceMinor: number;
  status: "active" | "archived";
  onHand: number | null;
};

export async function listVariants(db: V4Db, botId: string, parentId: string): Promise<Variant[]> {
  const rows = await db.call("list_variants", { p_bot_id: botId, p_parent_id: parentId });
  return rows.map((r) => ({
    id: String(r.id),
    label: String(r.label),
    priceMinor: Number(r.base_price_minor),
    status: r.status === "archived" ? "archived" : "active",
    onHand: r.on_hand == null ? null : Number(r.on_hand),
  }));
}

export function saveVariant(
  db: V4Db,
  input: { botId: string; parentId: string; label: string; priceMinor: number; variantId?: string },
): Promise<V4Result<string>> {
  return attempt(async () => {
    const rows = await db.call("save_variant", {
      p_bot_id: input.botId,
      p_parent_id: input.parentId,
      p_label: input.label,
      p_price_minor: input.priceMinor,
      ...(input.variantId ? { p_variant_id: input.variantId } : {}),
    });
    return String(rows[0]?.save_variant);
  });
}

/** Снять вариант с продажи или вернуть. false — такого варианта у магазина нет. */
export async function setVariantActive(
  db: V4Db,
  input: { botId: string; variantId: string; active: boolean },
): Promise<boolean> {
  const rows = await db.call("set_variant_active", {
    p_bot_id: input.botId,
    p_variant_id: input.variantId,
    p_active: input.active,
  });
  return rows[0]?.set_variant_active === true;
}
