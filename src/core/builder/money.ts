import type { Row } from "./engine";

/** Отчёт по деньгам: чистый счёт по строкам журнала оплат. */

export type MoneyRow = { at: string; data: Row };

export interface MoneyPart {
  key: string;
  came: number;
  back: number;
  count: number;
}

export interface MoneyTotal extends Omit<MoneyPart, "key"> {
  currency: string;
  /** Дни (2026-12-27) или месяцы (2026-12), где были деньги, по порядку. */
  days: MoneyPart[];
  products: MoneyPart[];
  ways: MoneyPart[];
}

const cents = (n: number) => Math.round(n * 100) / 100;

/** Сколько ещё можно вернуть по строке журнала; 0 — нечего. */
export function refundLeft(pay: Row): number {
  const got = Number(pay.amount ?? 0);
  if (!(got > 0) || pay.status === "refund" || pay.provider === "code") return 0;
  return Math.max(0, cents(got - Number(pay.refunded ?? 0)));
}

/**
 * Деньги по валютам: разные валюты не складываются. Пришедшим считается всё, что клиент отдал,
 * даже если сумма не совпала со счётом: эти деньги у продавца.
 */
export function moneyOf(rows: MoneyRow[], tz: string, byMonth = false): MoneyTotal[] {
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const all = new Map<string, MoneyTotal>();
  for (const { at, data } of rows) {
    const amount = Number(data.amount ?? 0);
    if (!amount || typeof data.currency !== "string") continue;
    let total = all.get(data.currency);
    if (!total) {
      total = {
        currency: data.currency,
        came: 0,
        back: 0,
        count: 0,
        days: [],
        products: [],
        ways: [],
      };
      all.set(data.currency, total);
    }
    const when = day.format(new Date(at)).slice(0, byMonth ? 7 : 10);
    add(total, amount);
    add(part(total.days, when), amount);
    add(part(total.products, String(data.product ?? "")), amount);
    add(part(total.ways, String(data.provider ?? "")), amount);
  }
  const net = (p: MoneyPart) => p.came - p.back;
  for (const t of all.values()) {
    t.days.sort((a, b) => a.key.localeCompare(b.key));
    t.products.sort((a, b) => net(b) - net(a));
    t.ways.sort((a, b) => net(b) - net(a));
  }
  return [...all.values()].sort(
    (a, b) => b.count - a.count || Number(a.currency === "XTR") - Number(b.currency === "XTR"),
  );
}

function part(list: MoneyPart[], key: string): MoneyPart {
  let p = list.find((x) => x.key === key);
  if (!p) list.push((p = { key, came: 0, back: 0, count: 0 }));
  return p;
}

function add(p: Omit<MoneyPart, "key">, amount: number) {
  if (amount > 0) {
    p.came = cents(p.came + amount);
    p.count++;
  } else p.back = cents(p.back - amount);
}
