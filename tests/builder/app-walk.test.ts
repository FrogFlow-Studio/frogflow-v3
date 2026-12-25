import { describe, expect, it } from "vitest";
import { runChecks } from "@/core/builder/build/scenarios";
import { walkScenarios } from "@/core/builder/build/walk";
import type { BotSpec } from "@/core/builder/spec";

const ru = (s: string) => ({ ru: s });
// Понедельник 09.11.2026, 09:00 по Алматы.
const NOW = "2026-11-09T04:00:00Z";

function spec(): BotSpec {
  return {
    specVersion: 1,
    bot: { name: "Всё сразу", languages: ["ru"], defaultLanguage: "ru" },
    tables: {
      products: {
        label: ru("Товары"),
        fields: {
          name: { type: "text", label: ru("Название") },
          price: { type: "money", label: ru("Цена") },
        },
        rows: [{ name: "Капучино", price: 1500 }],
      },
      seats: {
        label: ru("Места"),
        fields: { seat: { type: "text", label: ru("Место") } },
        rows: [{ seat: "А1" }],
      },
    },
    start: "menu",
    steps: {
      menu: {
        type: "message",
        text: ru("Что хотите?"),
        buttons: [
          { text: ru("Кофе"), go: "shop" },
          { text: ru("Запись"), go: "slot" },
          { text: ru("Место"), go: "seat" },
        ],
      },
      shop: {
        type: "block",
        block: "shop.cart",
        params: { storefront: true },
        next: "ordered",
        onFail: "bye",
      },
      ordered: { type: "end", text: ru("Заказ №{order.number}") },
      slot: {
        type: "block",
        block: "booking.slots",
        params: { calendar: true, open: "10:00", close: "12:00", utcOffset: "+05:00" },
        next: "booked",
        onFail: "bye",
      },
      booked: { type: "end", text: ru("Запись {booking.date} {booking.time}") },
      seat: {
        type: "block",
        block: "seats.pick",
        params: { event: "Сб", onExpire: "free" },
        next: "held",
        onFail: "bye",
      },
      held: { type: "end", text: ru("Место {seats.list}") },
      free: { type: "block", block: "seats.release", next: "bye" },
      bye: { type: "end", text: ru("Пока") },
    },
  };
}

describe("проверочные разговоры проходят через приложения в чате", () => {
  it("обход выбирает товар, время и место в приложении и доходит до конца", async () => {
    const s = spec();
    const scenarios = await walkScenarios(s, NOW);
    expect(scenarios.flatMap((x) => x.steps.map((st) => st.do))).toContain("app");
    const { ok, results } = await runChecks(s, scenarios, NOW);
    expect(ok, JSON.stringify(results.filter((r) => !r.ok))).toBe(true);
    const all = results.map((r) => r.transcript.join("\n")).join("\n");
    expect(all).toContain("Заказ №1");
    expect(all).toContain("Запись 2026-11-09 10:00");
    expect(all).toContain("Место А1");
  });
});
