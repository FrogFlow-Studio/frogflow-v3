import type { V4Db } from "../core/db";
import type { SellerLang } from "../screens/screens";

/**
 * Итог дня — продавцу, один раз. В тихие часы ждёт утра и не заводит вторую
 * утреннюю сводку. Покупателю не уходит.
 */
type L = Record<SellerLang, string>;
const LINE: L = {
  ru: "Итог дня: заказов {n}, {money}",
  kk: "Күн қорытындысы: тапсырыс {n}, {money}",
  en: "Day summary: {n} orders, {money}",
  uz: "Kun yakuni: {n} ta buyurtma, {money}",
};

const langOf = (lang?: string): SellerLang =>
  lang === "kk" || lang === "en" || lang === "uz" ? lang : "ru";

export function daySummaryText(input: {
  orders: number;
  paid: Record<string, number>;
  lang?: string;
}): string {
  const l = langOf(input.lang);
  const money =
    Object.entries(input.paid)
      .map(([currency, minor]) => `${(minor / 100).toFixed(2)} ${currency}`)
      .join(", ") || "—";
  return LINE[l].replace("{n}", String(input.orders)).replace("{money}", money);
}

export type DaySummary =
  | { audience: "seller"; send: false; reason: "quiet" | "repeat" | "no_shop" }
  | { audience: "seller"; send: true; text: string };

export async function claimDaySummary(
  db: V4Db,
  input: { botId: string; lang?: string; now?: Date },
): Promise<DaySummary> {
  const raw = (
    await db.call("claim_day_summary", {
      p_bot_id: input.botId,
      ...(input.now ? { p_now: input.now.toISOString() } : {}),
    })
  )[0]?.claim_day_summary as
    | { wait?: boolean; repeat?: boolean; orders?: number; paid?: Record<string, number> }
    | null
    | undefined;
  if (!raw) return { audience: "seller", send: false, reason: "no_shop" };
  if (raw.wait) return { audience: "seller", send: false, reason: "quiet" };
  if (raw.repeat) return { audience: "seller", send: false, reason: "repeat" };
  return {
    audience: "seller",
    send: true,
    text: daySummaryText({
      orders: Number(raw.orders ?? 0),
      paid: raw.paid ?? {},
      ...(input.lang ? { lang: input.lang } : {}),
    }),
  };
}
