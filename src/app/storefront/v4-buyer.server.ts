import type { TenantContext } from "@/core/tenant/resolve.server";
import type { V4Db } from "@/v4/core/db";
import type { MyRewards } from "@/core/storefront/my-rewards";
import type { MyTickets } from "@/core/helpdesk/mine";
import type { ReorderLine, ReorderPlan, ReorderSkip } from "@/core/storefront/reorder";
import { REORDER_MAX_QTY } from "@/core/storefront/reorder";
import type { LibraryEntry } from "@/core/storefront/library";
import {
  v4Store,
  v4StoreProducts,
  type V4Extras,
  type V4StoreRow,
} from "@/core/storefront/v4-catalog";

/**
 * «Мои заказы», «Мои материалы», «Мои баллы», «Поддержка» и «Повторить заказ»
 * Mini App и сайта (вход через Telegram) у магазина v4 (вопрос 3, 13.12): всё из
 * книги v4 (154, buyer_page), не из v3. Покупатель — по подписанному Telegram id;
 * кого нет в v4, у того пусто (строку покупателя не заводим). Материалы — ссылкой
 * в кабинет v4 (решение 12): там файлы на языке покупателя и уроки курса.
 */

export type V4BuyerOrder = {
  id: number;
  no: number;
  status: string;
  total: number;
  currency: string;
  createdAt: string;
  items: { name: string; qty: number }[];
  /** Страница заказа v4 на сайте (/o4/<заказ>?t=…): оплата, чек, материалы. */
  href?: string;
};

type Item = { product_id: string; title: string; qty: number };
type Page = {
  currency: string;
  points: { balance: number; earn_pct: number; redeem_pct: number };
  invite: { came: number; bought: number } | null;
  tickets: {
    no: number;
    status: string;
    subject: string;
    updated_at: string;
    rating: number | null;
  }[];
  tickets_total: number;
  orders: {
    id: string;
    no: number;
    total_minor: number;
    currency: string;
    created_at: string;
    state: string;
    items: Item[];
  }[];
};

/** Состояние v4 → подпись «Мои заказы» v3 (orders.status.*): частичная оплата — «ждёт оплаты». */
export const V4_ORDER_STATUS: Record<string, string> = {
  unpaid: "awaiting_payment",
  partial: "awaiting_payment",
  review: "awaiting_confirmation",
  paid: "paid",
  fulfilled: "delivered",
  cancelled: "cancelled",
  expired: "cancelled",
};

async function dbOf(ctx: TenantContext): Promise<V4Db> {
  const { postgrestV4Db } = await import("@/v4/core/db");
  return postgrestV4Db(ctx.db);
}

/** Покупатель v4 по Telegram id или null — без создания строки. */
export async function v4TelegramBuyer(
  db: V4Db,
  botId: string,
  telegramId: number,
): Promise<string | null> {
  const rows = await db.call("find_buyer", {
    p_bot_id: botId,
    p_channel: "telegram",
    p_external_id: String(telegramId),
  });
  const id = rows[0]?.find_buyer;
  return typeof id === "string" ? id : null;
}

export async function v4BuyerPage(db: V4Db, botId: string, buyerId: string): Promise<Page> {
  const rows = await db.call("buyer_page", { p_bot_id: botId, p_buyer_id: buyerId });
  const raw = (rows[0]?.buyer_page ?? {}) as Partial<Page>;
  return {
    currency: raw.currency ?? "KZT",
    points: raw.points ?? { balance: 0, earn_pct: 0, redeem_pct: 0 },
    invite: raw.invite ?? null,
    tickets: Array.isArray(raw.tickets) ? raw.tickets : [],
    tickets_total: Number(raw.tickets_total ?? 0),
    orders: Array.isArray(raw.orders) ? raw.orders : [],
  };
}

export function v4OrdersOf(page: Page): V4BuyerOrder[] {
  return page.orders.map((o) => ({
    id: Number(o.no),
    no: Number(o.no),
    status: V4_ORDER_STATUS[o.state] ?? o.state,
    total: Number(o.total_minor) / 100,
    currency: o.currency,
    createdAt: o.created_at,
    items: o.items.map((i) => ({ name: i.title, qty: Number(i.qty) })),
  }));
}

/** Ссылка в кабинет v4, если там есть купленное; иначе null. */
async function cabinetUrl(db: V4Db, botId: string, buyerId: string): Promise<string | null> {
  const { cabinetItems, issueCabinetLink } = await import("@/v4/core/access/access");
  const { token } = await issueCabinetLink(db, botId, buyerId);
  return (await cabinetItems(db, botId, token)).length > 0 ? `/c/${botId}/${token}` : null;
}

export async function v4BuyerOrders(ctx: TenantContext, telegramId: number) {
  const db = await dbOf(ctx);
  const empty = {
    orders: [] as V4BuyerOrder[],
    library: [] as LibraryEntry[],
    libraryNext: null as number | null,
    libraryLangs: false,
    cabinetUrl: null as string | null,
  };
  const buyerId = await v4TelegramBuyer(db, ctx.tenant.id, telegramId);
  if (!buyerId) return empty;
  const page = await v4BuyerPage(db, ctx.tenant.id, buyerId);
  const [{ env }, { payPageToken }] = await Promise.all([
    import("@/config/env"),
    import("@/v4/channels/pay-page"),
  ]);
  const secret = env().SESSION_SECRET;
  const slug = encodeURIComponent(ctx.tenant.settings.slug ?? ctx.tenant.id);
  const orders = v4OrdersOf(page).map((o, i) => {
    const id = page.orders[i]!.id;
    return { ...o, href: `/s/${slug}/o4/${id}?t=${payPageToken(secret, ctx.tenant.id, id)}` };
  });
  // Кабинет — только если что-то оплачено: новую ссылку на каждый просмотр пустой страницы не выписываем.
  const bought = page.orders.some((o) => o.state === "paid" || o.state === "fulfilled");
  return {
    ...empty,
    orders,
    cabinetUrl: bought ? await cabinetUrl(db, ctx.tenant.id, buyerId) : null,
  };
}

export async function v4BuyerRewards(ctx: TenantContext, telegramId: number): Promise<MyRewards> {
  const mod = ctx.tenant.modules;
  const db = await dbOf(ctx);
  const buyerId = await v4TelegramBuyer(db, ctx.tenant.id, telegramId);
  const page = buyerId ? await v4BuyerPage(db, ctx.tenant.id, buyerId) : null;
  const bot = ctx.tenant.settings.telegram?.username;
  return {
    points: mod.loyalty
      ? {
          balance: Math.max(0, Number(page?.points.balance ?? 0)),
          currency: page?.currency ?? "KZT",
          earnPercent: Number(page?.points.earn_pct ?? 0),
          maxRedeemPercent: Number(page?.points.redeem_pct ?? 0),
          tier: null,
          next: null,
        }
      : null,
    // Ссылка-приглашение v4 — та же ref_<telegram id>, что разбирает чат v4 (entry.ts).
    invite:
      mod.referral && bot && telegramId > 0
        ? {
            link: `https://t.me/${bot}?start=ref_${telegramId}`,
            came: Number(page?.invite?.came ?? 0),
            bought: Number(page?.invite?.bought ?? 0),
            codes: [],
          }
        : null,
  };
}

/** Обращения v4: смотреть можно, дописывают в чат (дело handoff, 127). */
export async function v4BuyerTickets(ctx: TenantContext, telegramId: number): Promise<MyTickets> {
  const db = await dbOf(ctx);
  const buyerId = await v4TelegramBuyer(db, ctx.tenant.id, telegramId);
  if (!buyerId) return { tickets: [], more: 0, canAppend: false };
  const page = await v4BuyerPage(db, ctx.tenant.id, buyerId);
  return {
    tickets: page.tickets.map((t) => ({
      number: Number(t.no),
      status: (t.status === "closed" ? "closed" : t.status === "waiting" ? "waiting" : "open") as
        "open" | "waiting" | "closed",
      subject: t.subject,
      updatedAt: t.updated_at,
      rating: t.rating == null ? null : Number(t.rating),
    })),
    more: Math.max(0, page.tickets_total - page.tickets.length),
    canAppend: false,
  };
}

/**
 * «Повторить заказ» v4: позиции заказа по номеру → сегодняшние карточки витрины.
 * Вариант ищется у основного товара; снятое — gone, без остатка и предзаказа —
 * out_of_stock. Чужой или неизвестный номер — null.
 */
export async function v4Reorder(
  ctx: TenantContext,
  telegramId: number,
  no: number,
): Promise<ReorderPlan | null> {
  const db = await dbOf(ctx);
  const buyerId = await v4TelegramBuyer(db, ctx.tenant.id, telegramId);
  if (!buyerId) return null;
  const order = (await v4BuyerPage(db, ctx.tenant.id, buyerId)).orders.find(
    (o) => Number(o.no) === no,
  );
  if (!order) return null;
  const { rows, extras } = await v4Store(ctx);
  return planV4Reorder(order.items, rows, extras, ctx.tenant.id);
}

/** План повтора по позициям заказа v4 и сегодняшнему каталогу. */
export function planV4Reorder(
  items: Item[],
  rows: V4StoreRow[],
  extras: V4Extras,
  botId: string,
): ReorderPlan {
  const cards = new Map(v4StoreProducts(rows, botId, extras).map((p) => [p.id, p]));
  const parentOf = new Map(rows.map((r) => [r.id, r.parentId]));
  const lines: ReorderLine[] = [];
  const skipped: ReorderSkip[] = [];
  for (const it of items) {
    const parent = parentOf.get(it.product_id) ?? null;
    const card = cards.get(parent ?? it.product_id);
    const variant = parent ? card?.variants.find((v) => v.id === it.product_id) : undefined;
    if (!card) {
      skipped.push({ name: it.title, reason: "gone" });
      continue;
    }
    if ((parent && !variant) || (!parent && card.variants.length)) {
      skipped.push({ name: it.title, reason: "variant_gone" });
      continue;
    }
    if (!card.inStock && !card.preorder) {
      skipped.push({ name: it.title, reason: "out_of_stock" });
      continue;
    }
    const want = card.kind === "digital" ? 1 : Math.max(1, Number(it.qty) || 1);
    const qty = Math.min(want, REORDER_MAX_QTY);
    if (qty < want) skipped.push({ name: it.title, reason: "less", left: qty });
    lines.push({
      productId: card.id,
      variantId: variant?.id ?? null,
      name: variant ? `${card.name} (${variant.name})` : card.name,
      price: variant ? variant.price : card.price,
      currency: variant ? variant.currency : card.currency,
      image: card.images[0] ?? null,
      qty,
      kind: card.kind,
    });
  }
  return { lines, skipped };
}
