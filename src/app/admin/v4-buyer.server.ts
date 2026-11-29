import type { TenantContext } from "@/core/tenant/resolve.server";
import { buyerCardText } from "@/v4/screens/seller-day";
import type { SellerLang } from "@/v4/screens/screens";
import { type V4Db } from "@/v4/core/db";
import { v4DbOf } from "./v4-today.server";

/**
 * Карточка покупателя v4. Блок заказы не стирает. Токена здесь нет.
 * Схема не открыта — «не подключена», не сбой.
 */

const SCHEMA = /schema must be one of|PGRST106|PGRST202|Could not find the function/i;

export type V4BuyerCard =
  { state: "not_connected" } | { state: "empty" } | { state: "ready"; text: string };

export async function loadV4BuyerCard(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { telegramId: string; lang: SellerLang },
  db: V4Db = v4DbOf(ctx),
): Promise<V4BuyerCard> {
  try {
    const found = await db.call("find_buyer", {
      p_bot_id: ctx.tenant.id,
      p_channel: "telegram",
      p_external_id: input.telegramId,
    });
    const buyerId = found[0]?.find_buyer;
    if (typeof buyerId !== "string" || !buyerId) return { state: "empty" };
    const card = (await db.call("buyer_card", { p_bot_id: ctx.tenant.id, p_buyer_id: buyerId }))[0]
      ?.buyer_card as
      { orders: number; blocked: boolean; language: string; channel: string } | undefined;
    if (!card) return { state: "empty" };
    return { state: "ready", text: buyerCardText({ ...card, lang: input.lang }) };
  } catch (e) {
    if (e instanceof Error && SCHEMA.test(e.message)) return { state: "not_connected" };
    throw e;
  }
}
