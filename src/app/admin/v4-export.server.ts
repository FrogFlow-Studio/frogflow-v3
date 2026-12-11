import { shopDateTime, toCsv, zonedDayToUtc } from "@/core/export/csv";
import type { V4Db } from "@/v4/core/db";
import type { SellerLang } from "@/v4/screens/screens";

/**
 * Выгрузка v4 в Excel (046): заказы за период и база покупателей. CSV с BOM и «;»
 * (как v3, core/export/csv) открывается двойным щелчком в Excel и Google Таблицах.
 * Страницы по курсору (created_at, id) собираются все — ни одна строка не теряется.
 * Даты и границы периода — в поясе магазина. Заголовки — на языке продавца.
 */

type Row = Record<string, unknown>;
const PAGE = 500;

async function allPages(
  db: V4Db,
  fn: string,
  args: Record<string, unknown>,
  page = PAGE,
): Promise<Row[]> {
  const out: Row[] = [];
  let after: { at: string; id: string } | null = null;
  for (;;) {
    const rows = await db.call(fn, {
      ...args,
      p_after_at: after?.at ?? null,
      p_after_id: after?.id ?? null,
      p_limit: page,
    });
    out.push(...rows);
    if (rows.length < page) return out;
    const last = rows[rows.length - 1]!;
    const id = String(last.order_id ?? last.buyer_id);
    after = { at: String(last.cursor_at), id };
  }
}

const L = <T extends string>(o: Record<SellerLang, readonly T[]>) => o;

const ORDER_HEAD = L({
  ru: [
    "Номер",
    "Дата",
    "Статус",
    "Оплата",
    "Сумма",
    "Внесено",
    "Долг",
    "Валюта",
    "Деньги",
    "Покупатель",
    "Страна",
    "Контакты",
    "Товары",
    "Шаг выдачи",
    "Трек-номер",
  ],
  kk: [
    "Нөмір",
    "Күні",
    "Күйі",
    "Төлем",
    "Сомасы",
    "Төленді",
    "Қарыз",
    "Валюта",
    "Ақша",
    "Сатып алушы",
    "Ел",
    "Байланыс",
    "Тауарлар",
    "Беру қадамы",
    "Трек-нөмір",
  ],
  en: [
    "Number",
    "Date",
    "Status",
    "Payment",
    "Total",
    "Paid",
    "Due",
    "Currency",
    "Money",
    "Buyer",
    "Country",
    "Contacts",
    "Items",
    "Fulfillment step",
    "Tracking number",
  ],
  uz: [
    "Raqam",
    "Sana",
    "Holat",
    "To'lov",
    "Summa",
    "To'landi",
    "Qarz",
    "Valyuta",
    "Pul",
    "Xaridor",
    "Mamlakat",
    "Aloqa",
    "Mahsulotlar",
    "Berish bosqichi",
    "Trek-raqam",
  ],
});

const BUYER_HEAD = L({
  ru: [
    "Покупатель",
    "Первый визит",
    "Страна",
    "Язык",
    "Контакты",
    "Заказов",
    "Оплачено заказов",
    "Последний заказ",
  ],
  kk: [
    "Сатып алушы",
    "Алғашқы келу",
    "Ел",
    "Тіл",
    "Байланыс",
    "Тапсырыстар",
    "Төленген тапсырыстар",
    "Соңғы тапсырыс",
  ],
  en: [
    "Buyer",
    "First visit",
    "Country",
    "Language",
    "Contacts",
    "Orders",
    "Paid orders",
    "Last order",
  ],
  uz: [
    "Xaridor",
    "Birinchi tashrif",
    "Mamlakat",
    "Til",
    "Aloqa",
    "Buyurtmalar",
    "To'langan buyurtmalar",
    "Oxirgi buyurtma",
  ],
});

/** Сумма из минорных единиц числом с двумя знаками: Excel считает её как число. */
const amount = (minor: unknown) => (Number(minor) / 100).toFixed(2);

export async function v4OrdersCsv(
  db: V4Db,
  input: {
    botId: string;
    tz: string;
    lang: SellerLang;
    from: string | null;
    to: string | null;
    pageSize?: number;
  },
): Promise<{ csv: string; count: number }> {
  const rows = await allPages(
    db,
    "orders_export",
    {
      p_bot_id: input.botId,
      p_from: input.from ? zonedDayToUtc(input.from, input.tz) : null,
      p_to: input.to ? zonedDayToUtc(input.to, input.tz, true) : null,
    },
    input.pageSize,
  );
  return {
    count: rows.length,
    csv: toCsv(
      [...ORDER_HEAD[input.lang]],
      rows.map((r) => [
        r.no,
        shopDateTime(String(r.created_at), input.tz),
        r.status,
        r.pay_kind,
        amount(r.total_minor),
        amount(r.paid_minor),
        amount(r.due_minor),
        r.currency,
        r.money_state,
        r.buyer_name,
        r.country,
        r.contacts,
        r.items,
        r.step,
        r.tracking,
      ]),
    ),
  };
}

export async function v4BuyersCsv(
  db: V4Db,
  input: { botId: string; tz: string; lang: SellerLang; pageSize?: number },
): Promise<{ csv: string; count: number }> {
  const rows = await allPages(db, "buyers_export", { p_bot_id: input.botId }, input.pageSize);
  return {
    count: rows.length,
    csv: toCsv(
      [...BUYER_HEAD[input.lang]],
      rows.map((r) => [
        r.name,
        shopDateTime(String(r.created_at), input.tz),
        r.country,
        r.language,
        r.contacts,
        r.orders,
        r.paid_orders,
        r.last_order_at ? shopDateTime(String(r.last_order_at), input.tz) : "",
      ]),
    ),
  };
}

/**
 * «Забрать мои данные» магазина v4: заказы и покупатели новой платформы в
 * архив рядом с данными до перехода (v4/*.csv). Нет магазина в v4 — пусто.
 */
export async function v4TakeoutFiles(
  db: V4Db,
  input: { botId: string; tz: string; lang: SellerLang },
): Promise<{ name: string; data: string }[]> {
  const { shopReady } = await import("@/v4/screens/actions");
  if (!(await shopReady(db, input.botId))) return [];
  const [orders, buyers] = await Promise.all([
    v4OrdersCsv(db, { ...input, from: null, to: null }),
    v4BuyersCsv(db, input),
  ]);
  return [
    { name: "v4/orders.csv", data: orders.csv },
    { name: "v4/buyers.csv", data: buyers.csv },
  ];
}
