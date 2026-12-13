import { num, str, type AssistantAction } from "./kit";

/** Счёт и акт для организации (136): реквизиты покупателя на заказе — те же, что форма «Счёт и акт». */
export const ORDER_DOC_ACTIONS: AssistantAction[] = [
  {
    name: "get_order_buyer_legal",
    description:
      "Реквизиты покупателя-организации на заказе (order_id): название, БИН/ИНН, адрес и версия rev; и можно ли выписать акт (заказ оплачен целиком). Сам PDF счёта и акта скачивается в панели «Заказы».",
    input: {
      type: "object",
      properties: { order_id: { type: "string" } },
      required: ["order_id"],
    },
    minRole: "viewer",
    write: false,
    run: async (ctx, input) => {
      const { orderDocument } = await import("../../core/order-docs");
      const d = await orderDocument(ctx.db, ctx.botId, str(input.order_id) ?? "");
      if (!d) return { ok: false, reason: "order_not_found" };
      const closed = d.status === "cancelled" || d.status === "expired";
      const paid = d.moneyState === "paid" || d.moneyState === "overpaid";
      return { ok: true, data: { legal: d.legal, can_act: !closed && paid } };
    },
  },
  {
    name: "save_order_buyer_legal",
    description:
      "Записать реквизиты покупателя-организации на заказ для счёта и акта: order_id, company (обязательно), tax_id (БИН/ИНН), address, rev — версия из get_order_buyer_legal (нет реквизитов — не передавать).",
    input: {
      type: "object",
      properties: {
        order_id: { type: "string" },
        company: { type: "string", maxLength: 300 },
        tax_id: { type: "string", maxLength: 32 },
        address: { type: "string", maxLength: 500 },
        rev: { type: "integer", minimum: 1 },
      },
      required: ["order_id", "company"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const company = (str(input.company) ?? "").trim();
      if (!company) return { ok: false, reason: "bad_input" };
      const { saveBuyerLegal } = await import("../../core/order-docs");
      const r = await saveBuyerLegal(ctx.db, {
        botId: ctx.botId,
        orderId: str(input.order_id) ?? "",
        company,
        taxId: str(input.tax_id) ?? "",
        address: str(input.address) ?? "",
        rev: input.rev == null ? null : num(input.rev),
        by: `assistant:${ctx.actor}`,
      });
      if (!r.ok) return { ok: false, reason: r.code };
      return r.value === "stale"
        ? { ok: false, reason: "stale" }
        : { ok: true, data: { rev: r.value } };
    },
  },
];
