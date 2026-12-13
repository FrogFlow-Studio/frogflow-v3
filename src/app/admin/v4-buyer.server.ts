import type { TenantContext } from "@/core/tenant/resolve.server";
import { buyerCardText } from "@/v4/screens/seller-day";
import type { SellerLang } from "@/v4/screens/screens";
import { type V4Db } from "@/v4/core/db";
import { v4DbOf } from "@/v4/core/db";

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

export type V4BuyerRow = {
  buyerId: string;
  name: string | null;
  country: string | null;
  language: string | null;
  contacts: string | null;
  orders: number;
  paidOrders: number;
  lastOrderAt: string | null;
  createdAt: string;
  /** Покупатель заблокирован (панелью или при переносе из v3): каталог ему закрыт. */
  blocked: boolean;
  /** День рождения «MM-DD» (143) или null. */
  birthday: string | null;
};

export type V4BuyersPage =
  | { state: "not_connected" }
  | { state: "ready"; rows: V4BuyerRow[]; next: { at: string; id: string } | null };

export const V4_BUYERS_PAGE = 50;

/**
 * Раздел «Покупатели (v4)»: покупатели магазина, новые сверху, страницами по
 * ключу (created_at, id) — без молчаливой обрезки: есть ещё — есть «next».
 */
export async function loadV4Buyers(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { afterAt?: string; afterId?: string },
  db: V4Db = v4DbOf(ctx),
): Promise<V4BuyersPage> {
  try {
    const rows = await db.call("buyers_export", {
      p_bot_id: ctx.tenant.id,
      p_after_at: input.afterAt ?? null,
      p_after_id: input.afterId ?? null,
      p_limit: V4_BUYERS_PAGE + 1,
    });
    const page = rows.slice(0, V4_BUYERS_PAGE).map((r): V4BuyerRow => ({
      buyerId: String(r.buyer_id),
      name: (r.name as string | null) ?? null,
      country: (r.country as string | null) ?? null,
      language: (r.language as string | null) ?? null,
      contacts: (r.contacts as string | null) ?? null,
      orders: Number(r.orders ?? 0),
      paidOrders: Number(r.paid_orders ?? 0),
      lastOrderAt: (r.last_order_at as string | null) ?? null,
      createdAt: String(r.created_at),
      blocked: false,
      birthday: null,
    }));
    if (page.length) {
      const blocked = await db.call("blocked_buyers", {
        p_bot_id: ctx.tenant.id,
        p_buyer_ids: page.map((b) => b.buyerId),
      });
      const ids = new Set(blocked.map((b) => String(b.buyer_id)));
      for (const b of page) b.blocked = ids.has(b.buyerId);
      const { buyerBirthdays } = await import("@/v4/core/birthday");
      const days = await buyerBirthdays(
        db,
        ctx.tenant.id,
        page.map((b) => b.buyerId),
      );
      for (const b of page) b.birthday = days.get(b.buyerId) ?? null;
    }
    const last = rows.length > V4_BUYERS_PAGE ? rows[V4_BUYERS_PAGE - 1] : undefined;
    return {
      state: "ready",
      rows: page,
      next: last ? { at: String(last.cursor_at), id: String(last.buyer_id) } : null,
    };
  } catch (e) {
    if (e instanceof Error && SCHEMA.test(e.message)) return { state: "not_connected" };
    throw e;
  }
}
