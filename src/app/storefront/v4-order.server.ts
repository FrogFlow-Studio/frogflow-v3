import { serverFailure } from "@/lib/server-failure";
import type { TenantContext } from "@/core/tenant/resolve.server";
import type { V4Db } from "@/v4/core/db";
import { V4_ORDER_STATUS } from "./v4-buyer.server";

/**
 * Страница заказа сайта магазина v4 (вопрос 3, 13.12): то, что у v3 даёт
 * /s/<магазин>/order/<n>. Ссылка подписана той же подписью, что страница оплаты
 * v4 (payPageToken, 116): кто знает ссылку на оплату, видит и заказ. Состояние,
 * состав, сумма, реквизиты перевода, «Оплатить» (страница шлюзов 116), чек
 * файлом, а после оплаты — кабинет v4 с материалами.
 */

export type V4OrderView = {
  id: string;
  no: number;
  status: string;
  state: string;
  total: number;
  due: number;
  currency: string;
  createdAt: string;
  items: { name: string; qty: number }[];
  transfer: string | null;
  payUrl: string | null;
  receipt: "waiting" | "accepted" | "rejected" | null;
  cabinetUrl: string | null;
};

type Raw = {
  id: string;
  no: number;
  currency: string;
  total_minor: number;
  due_minor: number;
  created_at: string;
  state: string;
  buyer_id: string;
  items: { title: string; qty: number }[];
  transfer: string | null;
  online: boolean;
  receipt: string | null;
};

export async function v4OrderRaw(db: V4Db, botId: string, orderId: string): Promise<Raw | null> {
  const rows = await db.call("web_order_view", { p_bot_id: botId, p_order_id: orderId });
  const r = rows[0]?.web_order_view;
  return r && typeof r === "object" ? (r as Raw) : null;
}

const OPEN = new Set(["unpaid", "partial"]);

export function v4OrderViewOf(
  r: Raw,
  links: { payUrl: string | null; cabinetUrl: string | null },
): V4OrderView {
  const open = OPEN.has(r.state);
  return {
    id: r.id,
    no: Number(r.no),
    status: V4_ORDER_STATUS[r.state] ?? r.state,
    state: r.state,
    total: Number(r.total_minor) / 100,
    due: Number(r.due_minor) / 100,
    currency: r.currency,
    createdAt: r.created_at,
    items: (r.items ?? []).map((i) => ({ name: i.title, qty: Number(i.qty) })),
    // Реквизиты и «Оплатить» — только пока заказ ждёт денег.
    transfer: open ? r.transfer : null,
    payUrl: open && r.online ? links.payUrl : null,
    receipt:
      r.receipt === "waiting" || r.receipt === "accepted" || r.receipt === "rejected"
        ? r.receipt
        : null,
    cabinetUrl: links.cabinetUrl,
  };
}

async function dbOf(ctx: TenantContext): Promise<V4Db> {
  const { postgrestV4Db } = await import("@/v4/core/db");
  return postgrestV4Db(ctx.db);
}

export async function v4OrderView(
  ctx: TenantContext,
  orderId: string,
  secret: string,
): Promise<V4OrderView | null> {
  const db = await dbOf(ctx);
  const r = await v4OrderRaw(db, ctx.tenant.id, orderId);
  if (!r) return null;
  const { payPageUrl } = await import("@/v4/channels/pay-page");
  let cabinetUrl: string | null = null;
  if (r.state === "paid" || r.state === "fulfilled") {
    const { cabinetItems, issueCabinetLink } = await import("@/v4/core/access/access");
    const { token } = await issueCabinetLink(db, ctx.tenant.id, r.buyer_id);
    if ((await cabinetItems(db, ctx.tenant.id, token)).length > 0)
      cabinetUrl = `/c/${ctx.tenant.id}/${token}`;
  }
  return v4OrderViewOf(r, {
    payUrl: payPageUrl(ctx.appUrl, secret, ctx.tenant.id, orderId),
    cabinetUrl,
  });
}

export type V4ProofResult = { ok: true } | { ok: false; reason: "closed" | "duplicate" | "failed" };

/**
 * Чек с сайта в книгу v4: файл в бакет payment-proofs (как чек из чата), тот же
 * файл второй раз — «уже прислан», закрытый или оплаченный заказ — отказ.
 */
export async function v4OrderProof(
  ctx: TenantContext,
  orderId: string,
  bytes: Uint8Array,
): Promise<V4ProofResult> {
  const db = await dbOf(ctx);
  const r = await v4OrderRaw(db, ctx.tenant.id, orderId);
  if (!r || !OPEN.has(r.state)) return { ok: false, reason: "closed" };
  const { keepProof } = await import("@/v4/channels/turn/common");
  const { serviceDb } = await import("@/core/db/client.server");
  const proof = await keepProof(
    async (path, body) => {
      const up = await serviceDb()
        .storage.from("payment-proofs")
        .upload(path, body, { contentType: "application/octet-stream", upsert: true });
      if (up.error) throw serverFailure(`Чек v4 с сайта: ${up.error.message}`);
    },
    ctx.tenant.id,
    bytes,
  );
  if (!proof) return { ok: false, reason: "failed" };
  const seen = await db.call("receipt_seen", {
    p_bot_id: ctx.tenant.id,
    p_fingerprint: proof.fingerprint,
  });
  if (seen[0]?.receipt_seen === true) return { ok: false, reason: "duplicate" };
  const { submitReceipt } = await import("@/v4/core/money/money");
  const saved = await submitReceipt(db, {
    botId: ctx.tenant.id,
    orderId,
    storagePath: proof.path,
    fingerprint: proof.fingerprint,
    by: "web",
  });
  return saved.ok ? { ok: true } : { ok: false, reason: "closed" };
}
