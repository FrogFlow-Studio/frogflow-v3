import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "../core/db";
import type { BuyerLang } from "./texts";

/**
 * Прогноз «кончается» (072, идея 32): на сколько дней хватит остатка при
 * продажах последних 28 дней. Товары без продаж в окне не попадают (прогноза нет).
 */
export type StockForecastRow = {
  productId: string;
  title: string;
  onHand: number;
  sold: number;
  daysLeft: number;
};
export type StockForecast = { days: number; rows: StockForecastRow[] };

/** Предупреждаем, когда остатка меньше чем на две недели. */
export const FORECAST_WARN_DAYS = 14;

export async function stockForecast(
  db: V4Db,
  botId: string,
  input: { days?: number; now?: Date } = {},
): Promise<StockForecast> {
  const r = (
    await db.call("stock_forecast", {
      p_bot_id: botId,
      ...(input.days ? { p_days: input.days } : {}),
      ...(input.now ? { p_now: input.now.toISOString() } : {}),
    })
  )[0]?.stock_forecast as { days?: unknown; rows?: unknown } | undefined;
  if (!r || !Array.isArray(r.rows)) throw serverFailure("v4.stock_forecast: пустой ответ");
  return {
    days: Number(r.days ?? 28),
    rows: (r.rows as Record<string, unknown>[]).map((x) => ({
      productId: String(x.product_id),
      title: String(x.title),
      onHand: Number(x.on_hand),
      sold: Number(x.sold),
      daysLeft: Number(x.days_left),
    })),
  };
}

const LINE: Record<BuyerLang, string> = {
  ru: "{title}: осталось {left} шт., хватит примерно на {days} дн. (продано {sold} за {window} дн.)",
  kk: "{title}: {left} дана қалды, шамамен {days} күнге жетеді ({window} күнде {sold} сатылды)",
  en: "{title}: {left} left, enough for about {days} days ({sold} sold in {window} days)",
  uz: "{title}: {left} dona qoldi, taxminan {days} kunga yetadi ({window} kunda {sold} sotildi)",
};
const OUT: Record<BuyerLang, string> = {
  ru: "{title}: закончился (продано {sold} за {window} дн.)",
  kk: "{title}: таусылды ({window} күнде {sold} сатылды)",
  en: "{title}: out of stock ({sold} sold in {window} days)",
  uz: "{title}: tugadi ({window} kunda {sold} sotildi)",
};

export function forecastLine(row: StockForecastRow, window: number, lang: BuyerLang): string {
  const t = row.onHand <= 0 ? OUT[lang] : LINE[lang];
  return t
    .replace("{title}", row.title)
    .replace("{left}", String(row.onHand))
    .replace("{days}", String(row.daysLeft))
    .replace("{sold}", String(row.sold))
    .replace("{window}", String(window));
}
