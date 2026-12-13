import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import {
  DOC_TEXTS as T,
  docMoney,
  docRows,
  type DocKind,
  type OrderDocument,
} from "@/v4/core/order-docs";
import type { SellerLang } from "@/v4/screens/screens";
import { amountInWords, vatIncluded } from "@/v4/core/money-words";

/**
 * PDF счёта и акта магазина v4 (136, этап 10.5): A4, шрифт DejaVu Sans
 * (кириллица и казахские буквы), строки документа из order-docs — сумма строк
 * равна сумме заказа. Длинная таблица переносится на новую страницу.
 */
const W = 595;
const H = 842;
const M = 48;
const INK = rgb(0.13, 0.15, 0.2);
const MUTED = rgb(0.42, 0.45, 0.5);
const LINE = rgb(0.8, 0.82, 0.86);

let fontBytes: Promise<Uint8Array> | null = null;
function loadFont(): Promise<Uint8Array> {
  fontBytes ??= import("../../../assets/fonts/DejaVuSans.ttf?inline").then(
    (m) => new Uint8Array(Buffer.from(String(m.default).split(",")[1] ?? "", "base64")),
  );
  return fontBytes;
}

function wrap(text: string, font: PDFFont, size: number, max: number): string[] {
  const out: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    let cur = "";
    for (const w of para.split(/\s+/).filter(Boolean)) {
      const next = cur ? `${cur} ${w}` : w;
      if (font.widthOfTextAtSize(next, size) <= max) {
        cur = next;
        continue;
      }
      if (cur) out.push(cur);
      cur = "";
      for (const ch of w) {
        if (font.widthOfTextAtSize(cur + ch, size) > max && cur) {
          out.push(cur);
          cur = "";
        }
        cur += ch;
      }
    }
    out.push(cur);
  }
  return out;
}

export type DocShop = {
  name: string;
  requisites: string;
  timezone: string;
  lang: SellerLang;
  /** Ставка НДС из настройки legal_vat; null — «Без НДС». */
  vatRate: number | null;
};

export async function orderDocPdf(
  kind: DocKind,
  d: OrderDocument,
  shop: DocShop,
): Promise<Uint8Array> {
  const l = shop.lang;
  const fontkit = (await import("@pdf-lib/fontkit")).default;
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const title = `${T[kind][l]} ${T.no[l]} ${d.no}`;
  doc.setTitle(title);
  doc.setProducer("FrogFlow");
  const font = await doc.embedFont(await loadFont(), { subset: true });
  let page: PDFPage = doc.addPage([W, H]);
  let y = H - M;
  const text = (s: string, x: number, size = 10, color = INK) =>
    page.drawText(s, { x, y, size, font, color });
  const para = (s: string, size = 10, color = INK, max = W - 2 * M) => {
    for (const line of wrap(s, font, size, max)) {
      ensure(size + 4);
      text(line, M, size, color);
      y -= size + 4;
    }
  };
  const ensure = (h: number) => {
    if (y - h >= M) return;
    page = doc.addPage([W, H]);
    y = H - M;
  };

  const date = new Date(d.createdAt).toLocaleDateString("ru-RU", { timeZone: shop.timezone });
  para(`${title} ${T.from[l]} ${date}`.replace(/\s+/g, " ").trim(), 15);
  y -= 8;
  para(`${T.seller[l]}: ${shop.name}`, 11);
  if (shop.requisites.trim()) para(shop.requisites.trim(), 9, MUTED);
  else para(T.noRequisites[l], 9, MUTED);
  y -= 6;
  const legal = d.legal;
  para(`${T.buyer[l]}: ${legal?.company ?? d.buyerName ?? "—"}`, 11);
  if (legal?.taxId) para(`${T.taxId[l]}: ${legal.taxId}`, 9, MUTED);
  if (legal?.address) para(`${T.address[l]}: ${legal.address}`, 9, MUTED);
  para(`${T.order[l]} ${T.no[l]} ${d.no}`, 9, MUTED);
  y -= 10;

  // Таблица: наименование | кол-во | цена | сумма.
  const cols = [M, W - M - 230, W - M - 170, W - M - 85];
  const right = (s: string, edge: number, size = 9) =>
    text(s, edge - font.widthOfTextAtSize(s, size), size);
  const head = () => {
    ensure(20);
    text(T.item[l], cols[0]!, 9, MUTED);
    right(T.qty[l], cols[2]! - 8);
    right(T.price[l], cols[3]! - 8);
    right(T.sum[l], W - M);
    y -= 6;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, color: LINE, thickness: 1 });
    y -= 12;
  };
  head();
  const rows = docRows(d, l);
  rows.forEach((r, i) => {
    const lines = wrap(`${i + 1}. ${r.title}`, font, 9, cols[1]! - M + 40);
    if (y - lines.length * 13 < M) {
      page = doc.addPage([W, H]);
      y = H - M;
      head();
    }
    right(String(r.qty), cols[2]! - 8);
    right(docMoney(r.priceMinor, d.currency), cols[3]! - 8);
    right(docMoney(r.sumMinor, d.currency), W - M);
    for (const line of lines) {
      text(line, cols[0]!, 9);
      y -= 13;
    }
  });
  page.drawLine({ start: { x: M, y: y + 6 }, end: { x: W - M, y: y + 6 }, color: LINE });
  y -= 6;
  ensure(40);
  right(`${T.total[l]}: ${docMoney(d.totalMinor, d.currency)}`, W - M, 11);
  y -= 16;
  // НДС: «в том числе» по ставке продавца или «Без НДС».
  right(
    shop.vatRate
      ? `${T.vatIncl[l].replace("{rate}", String(shop.vatRate))}: ${docMoney(vatIncluded(d.totalMinor, shop.vatRate), d.currency)}`
      : T.noVat[l],
    W - M,
    9,
  );
  y -= 14;
  if (d.paidMinor > 0) {
    right(`${T.paid[l]}: ${docMoney(d.paidMinor, d.currency)}`, W - M, 9);
    y -= 14;
  }
  y -= 4;
  para(`${T.inWords[l]}: ${amountInWords(d.totalMinor, d.currency, l)}`, 10);
  y -= 10;
  para(kind === "act" ? T.actNote[l] : T.invoiceNote[l], 9, MUTED);
  y -= 30;
  ensure(20);
  text(T.signSeller[l], M, 10);
  if (kind === "act") text(T.signBuyer[l], W / 2 + 10, 10);
  return doc.save();
}
