import { attempt, type V4Db, type V4Result } from "./db";
import type { SellerLang } from "../screens/screens";
import { PAID } from "../channels/buyer-texts";

/**
 * Счёт на оплату и акт для покупателя-организации (136, этап 10.5). База
 * отдаёт заказ, строки и реквизиты покупателя (v4.order_document); здесь —
 * разбор, строки документа так, чтобы итог совпал с суммой заказа, и тексты
 * на 4 языках. PDF рисует панель (app/admin/v4-docs-pdf.server.ts).
 */
export type DocKind = "invoice" | "act";
export type BuyerLegal = { company: string; taxId: string; address: string; rev: number };
export type OrderDocument = {
  no: number;
  createdAt: string;
  status: string;
  currency: string;
  totalMinor: number;
  deliveryMinor: number;
  paidMinor: number;
  moneyState: string;
  buyerName: string | null;
  lines: { title: string; priceMinor: number; qty: number }[];
  legal: BuyerLegal | null;
};
export type DocRow = { title: string; qty: number; priceMinor: number; sumMinor: number };

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const str = (v: unknown) => (typeof v === "string" ? v : "");

export async function orderDocument(
  db: V4Db,
  botId: string,
  orderId: string,
): Promise<OrderDocument | null> {
  const rows = await db.call("order_document", { p_bot_id: botId, p_order_id: orderId });
  const r = rows[0]?.order_document as Record<string, unknown> | null | undefined;
  if (!r) return null;
  const legal = r.legal as Record<string, unknown> | null | undefined;
  return {
    no: num(r.no),
    createdAt: str(r.created_at),
    status: str(r.status),
    currency: str(r.currency),
    totalMinor: num(r.total_minor),
    deliveryMinor: num(r.delivery_minor),
    paidMinor: num(r.paid_minor),
    moneyState: str(r.money_state),
    buyerName: typeof r.buyer_name === "string" ? r.buyer_name : null,
    lines: (Array.isArray(r.lines) ? (r.lines as Record<string, unknown>[]) : []).map((l) => ({
      title: str(l.title),
      priceMinor: num(l.price_minor),
      qty: num(l.qty),
    })),
    legal: legal
      ? {
          company: str(legal.company),
          taxId: str(legal.tax_id),
          address: str(legal.address),
          rev: num(legal.rev),
        }
      : null,
  };
}

/** Реквизиты покупателя: rev null — первая запись. "stale" — их уже поменяли. */
export async function saveBuyerLegal(
  db: V4Db,
  input: {
    botId: string;
    orderId: string;
    company: string;
    taxId: string;
    address: string;
    rev: number | null;
    by: string;
  },
): Promise<V4Result<number | "stale">> {
  return attempt(async () => {
    const rows = await db.call("save_order_buyer_legal", {
      p_bot_id: input.botId,
      p_order_id: input.orderId,
      p_company: input.company,
      p_tax_id: input.taxId,
      p_address: input.address,
      p_rev: input.rev,
      p_by: input.by,
    });
    const v = rows[0]?.save_order_buyer_legal;
    return v == null ? ("stale" as const) : num(v);
  });
}

/**
 * Можно ли выписать документ. Счёт — по любому не закрытому без оплаты
 * заказу; акт — только по оплаченному целиком и не отменённому.
 */
export function docRefusal(d: OrderDocument, kind: DocKind): "no_legal" | "bad_status" | null {
  if (!d.legal) return "no_legal";
  if (d.status === "cancelled" || d.status === "expired") return "bad_status";
  if (kind === "act" && d.moneyState !== "paid" && d.moneyState !== "overpaid") return "bad_status";
  return null;
}

/** Строки документа: позиции, доставка, скидка — сумма строк равна сумме заказа. */
export function docRows(d: OrderDocument, lang: SellerLang): DocRow[] {
  const rows: DocRow[] = d.lines.map((l) => ({
    title: l.title,
    qty: l.qty,
    priceMinor: l.priceMinor,
    sumMinor: l.priceMinor * l.qty,
  }));
  if (d.deliveryMinor > 0)
    rows.push({
      title: DOC_TEXTS.delivery[lang],
      qty: 1,
      priceMinor: d.deliveryMinor,
      sumMinor: d.deliveryMinor,
    });
  const gross = rows.reduce((a, r) => a + r.sumMinor, 0);
  const diff = d.totalMinor - gross;
  if (diff !== 0)
    rows.push({
      title: DOC_TEXTS[diff < 0 ? "discount" : "extra"][lang],
      qty: 1,
      priceMinor: diff,
      sumMinor: diff,
    });
  return rows;
}

export function docMoney(minor: number, currency: string): string {
  const v = (minor / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${v} ${currency}`;
}

export const DOC_TEXTS = {
  invoice: { ru: "Счёт на оплату", kk: "Төлем шоты", en: "Invoice", uz: "To'lov hisobi" },
  act: {
    ru: "Акт выполненных работ (оказанных услуг)",
    kk: "Орындалған жұмыстар (көрсетілген қызметтер) актісі",
    en: "Certificate of completion",
    uz: "Bajarilgan ishlar (ko'rsatilgan xizmatlar) dalolatnomasi",
  },
  no: { ru: "№", kk: "№", en: "No.", uz: "№" },
  from: { ru: "от", kk: "", en: "dated", uz: "" },
  seller: { ru: "Продавец", kk: "Сатушы", en: "Seller", uz: "Sotuvchi" },
  buyer: { ru: "Покупатель", kk: "Сатып алушы", en: "Buyer", uz: "Xaridor" },
  taxId: { ru: "БИН/ИНН", kk: "БСН/ЖСН", en: "Tax ID", uz: "STIR" },
  address: { ru: "Адрес", kk: "Мекенжай", en: "Address", uz: "Manzil" },
  order: { ru: "Заказ", kk: "Тапсырыс", en: "Order", uz: "Buyurtma" },
  item: { ru: "Наименование", kk: "Атауы", en: "Description", uz: "Nomi" },
  qty: { ru: "Кол-во", kk: "Саны", en: "Qty", uz: "Soni" },
  price: { ru: "Цена", kk: "Бағасы", en: "Price", uz: "Narxi" },
  sum: { ru: "Сумма", kk: "Сомасы", en: "Amount", uz: "Summa" },
  total: { ru: "Итого", kk: "Барлығы", en: "Total", uz: "Jami" },
  paid: PAID,
  // Сумма прописью и НДС (вопрос 10).
  inWords: { ru: "Всего к оплате", kk: "Барлығы төлеуге", en: "Total due", uz: "Jami to'lovga" },
  vatIncl: {
    ru: "В том числе НДС {rate}%",
    kk: "Оның ішінде ҚҚС {rate}%",
    en: "Including VAT {rate}%",
    uz: "Shu jumladan QQS {rate}%",
  },
  noVat: { ru: "Без НДС", kk: "ҚҚС-сыз", en: "VAT not applicable", uz: "QQSsiz" },
  delivery: { ru: "Доставка", kk: "Жеткізу", en: "Delivery", uz: "Yetkazib berish" },
  discount: { ru: "Скидка", kk: "Жеңілдік", en: "Discount", uz: "Chegirma" },
  extra: { ru: "Доплата", kk: "Қосымша төлем", en: "Surcharge", uz: "Qo'shimcha to'lov" },
  noRequisites: {
    ru: "Реквизиты продавца не заполнены (Настройки → Юридические документы → Реквизиты).",
    kk: "Сатушының деректемелері толтырылмаған (Баптаулар → Заңдық құжаттар → Деректемелер).",
    en: "Seller details are empty (Settings → Legal documents → Requisites).",
    uz: "Sotuvchi rekvizitlari to'ldirilmagan (Sozlamalar → Huquqiy hujjatlar → Rekvizitlar).",
  },
  actNote: {
    ru: "Работы (услуги) выполнены полностью и в срок. Покупатель претензий по объёму, качеству и срокам не имеет.",
    kk: "Жұмыстар (қызметтер) толық және мерзімінде орындалды. Сатып алушының көлемі, сапасы және мерзімі бойынша наразылығы жоқ.",
    en: "The work (services) has been completed in full and on time. The buyer has no claims regarding scope, quality or timing.",
    uz: "Ishlar (xizmatlar) to'liq va o'z vaqtida bajarildi. Xaridorning hajm, sifat va muddat bo'yicha e'tirozi yo'q.",
  },
  invoiceNote: {
    ru: "Оплата по счёту означает согласие с условиями оферты магазина.",
    kk: "Шот бойынша төлеу дүкен офертасының шарттарымен келісуді білдіреді.",
    en: "Paying this invoice means accepting the shop's offer terms.",
    uz: "Hisob bo'yicha to'lov do'kon ofertasi shartlariga rozilikni bildiradi.",
  },
  signSeller: {
    ru: "Продавец: ____________",
    kk: "Сатушы: ____________",
    en: "Seller: ____________",
    uz: "Sotuvchi: ____________",
  },
  signBuyer: {
    ru: "Покупатель: ____________",
    kk: "Сатып алушы: ____________",
    en: "Buyer: ____________",
    uz: "Xaridor: ____________",
  },
} satisfies Record<string, Record<SellerLang, string>>;
