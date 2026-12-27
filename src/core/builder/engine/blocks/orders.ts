import type { BlockContext } from "../types";
import { unitsOf } from "./stock";

/**
 * Снимает заказ, за который не заплатили: товар снова в продаже. Заказ, который продавец уже
 * взял в работу или закрыл, не трогаем. false — снимать было нечего.
 */
export async function dropOrder(
  ctx: Pick<BlockContext, "effects" | "orderTables"> & {
    store: Pick<BlockContext["store"], "findRows">;
  },
  id: string,
): Promise<boolean> {
  let dropped = false;
  for (const table of ctx.orderTables) {
    const row = (await ctx.store.findRows(table, id))[0];
    if (row?.status !== "new") continue;
    ctx.effects.updates.push({ table, id, set: { status: "cancelled" } });
    ctx.effects.free.push(...unitsOf(row));
    dropped = true;
  }
  return dropped;
}
