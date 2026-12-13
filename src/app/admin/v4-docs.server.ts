import type { TenantContext } from "@/core/tenant/resolve.server";
import { v4DbOf, type V4Db } from "@/v4/core/db";
import {
  docRefusal,
  orderDocument,
  saveBuyerLegal,
  type BuyerLegal,
  type DocKind,
} from "@/v4/core/order-docs";
import type { SellerLang } from "@/v4/screens/screens";

/**
 * Счёт и акт по заказу v4 (136): реквизиты покупателя на заказе и PDF.
 * Реквизиты продавца — его текст «Реквизиты» из юридических настроек.
 */
export async function v4OrderLegal(
  ctx: Pick<TenantContext, "db" | "tenant">,
  orderId: string,
  db: V4Db = v4DbOf(ctx),
): Promise<{ legal: BuyerLegal | null; canAct: boolean } | null> {
  const d = await orderDocument(db, ctx.tenant.id, orderId);
  if (!d) return null;
  // Акт — по оплаченному целиком и не отменённому; реквизиты проверяются при выписке.
  const closed = d.status === "cancelled" || d.status === "expired";
  const paid = d.moneyState === "paid" || d.moneyState === "overpaid";
  return { legal: d.legal, canAct: !closed && paid };
}

export function saveV4OrderLegal(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: {
    orderId: string;
    company: string;
    taxId: string;
    address: string;
    rev: number | null;
    by: string;
  },
  db: V4Db = v4DbOf(ctx),
) {
  return saveBuyerLegal(db, { botId: ctx.tenant.id, ...input });
}

export async function v4OrderDocPdf(
  ctx: Pick<TenantContext, "db" | "tenant" | "timezone">,
  input: { orderId: string; kind: DocKind; lang: SellerLang },
  deps: { db?: V4Db; requisites?: () => Promise<{ requisites: string; vat: string }> } = {},
): Promise<
  | { ok: true; filename: string; base64: string }
  | { ok: false; code: "not_found" | "no_legal" | "bad_status" }
> {
  const db = deps.db ?? v4DbOf(ctx);
  const d = await orderDocument(db, ctx.tenant.id, input.orderId);
  if (!d) return { ok: false, code: "not_found" };
  const refused = docRefusal(d, input.kind);
  if (refused) return { ok: false, code: refused };
  const legal = deps.requisites
    ? await deps.requisites()
    : await (async () => {
        const s = await (
          await import("@/core/settings/settings")
        ).getSettingsStrict(ctx as TenantContext, ["legal_requisites", "legal_vat"]);
        return { requisites: s.legal_requisites ?? "", vat: s.legal_vat ?? "" };
      })();
  const { parseVatRate } = await import("@/v4/core/money-words");
  const { orderDocPdf } = await import("./v4-docs-pdf.server");
  const pdf = await orderDocPdf(input.kind, d, {
    name: ctx.tenant.name,
    requisites: legal.requisites,
    vatRate: parseVatRate(legal.vat),
    timezone: ctx.timezone ?? "Asia/Almaty",
    lang: input.lang,
  });
  return {
    ok: true,
    filename: `${input.kind === "act" ? "act" : "invoice"}-${d.no}.pdf`,
    base64: Buffer.from(pdf).toString("base64"),
  };
}
