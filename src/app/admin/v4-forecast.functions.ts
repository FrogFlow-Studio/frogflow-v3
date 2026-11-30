import { createServerFn } from "@tanstack/react-start";

/** Прогноз «кончается» (072): на сколько дней хватит остатка; видит вся команда. */
export const v4StockForecastFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
  const { loadV4StockForecast } = await import("./v4-forecast.server");
  return loadV4StockForecast(ctx);
});
