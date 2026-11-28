import { panelT, type PanelKey } from "./panel-texts";
import type { SellerLang } from "./screens";

/**
 * Строка заказа на экране продавца. Суммы — из книги (оплачено и долг),
 * то же слово «Задаток», что на карточке покупателя.
 */

const MONEY_KEY = {
  unpaid: "moneyUnpaid",
  partial: "moneyPartial",
  paid: "moneySettled",
  overpaid: "moneyOverpaid",
} as const satisfies Record<"unpaid" | "partial" | "paid" | "overpaid", PanelKey>;

function minor(amount: number, currency: string): string {
  return `${(amount / 100).toFixed(2)} ${currency}`;
}

export function sellerOrderLine(
  order: {
    no: number;
    paidMinor: number;
    dueMinor: number;
    totalMinor: number;
    currency: string;
    moneyState: "unpaid" | "partial" | "paid" | "overpaid";
  },
  lang: SellerLang,
): string {
  const t = panelT(lang);
  const paid = minor(order.paidMinor, order.currency);
  const due = minor(order.dueMinor, order.currency);
  const over = minor(order.paidMinor - order.totalMinor, order.currency);
  const state = t(MONEY_KEY[order.moneyState]);
  if (order.moneyState === "overpaid")
    return `№${order.no} · ${state}: ${t("moneyPaid")} ${paid}, ${t("moneyOver")} ${over}`;
  if (order.moneyState === "paid") return `№${order.no} · ${state}: ${t("moneyPaid")} ${paid}`;
  if (order.moneyState === "partial")
    return `№${order.no} · ${state}: ${t("moneyPaid")} ${paid}, ${t("moneyDue")} ${due}`;
  return `№${order.no} · ${state}: ${t("moneyDue")} ${due}`;
}
