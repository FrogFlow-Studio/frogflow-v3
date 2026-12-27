import { describe, expect, it } from "vitest";
import { TEMPLATE_IDS, templateSpec } from "@/core/builder/build/templates";
import { fromStored, toStored } from "@/core/builder/spec/order";

/** Так ключи переставляет jsonb: сперва короткие, потом по алфавиту. */
const asJsonb = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(asJsonb)
    : v && typeof v === "object"
      ? Object.fromEntries(
          Object.entries(v)
            .sort(([a], [b]) => a.length - b.length || (a < b ? -1 : 1))
            .map(([k, x]) => [k, asJsonb(x)]),
        )
      : v;

describe("порядок столбцов, меню и шагов переживает базу", () => {
  it("каждый готовый бот читается в том же порядке", () => {
    let moved = 0;
    for (const id of TEMPLATE_IDS) {
      const spec = templateSpec(id, { locale: "ru", name: "Бот", utcOffset: "+05:00" });
      const raw = asJsonb(spec) as typeof spec;
      const back = fromStored(asJsonb(toStored(spec))) as typeof spec;
      const orders = (s: typeof spec) => [
        Object.keys(s.steps),
        Object.keys(s.commands ?? {}),
        ...Object.keys(s.tables).map((t) => [t, ...Object.keys(s.tables[t]!.fields)]),
      ];
      expect(orders(back)).toEqual(orders(spec));
      expect(back).toEqual(spec);
      if (JSON.stringify(orders(raw)) !== JSON.stringify(orders(spec))) moved++;
    }
    // Без сохранённого порядка он и правда теряется: проверка не пустая.
    expect(moved).toBeGreaterThan(0);
  });

  it("описание без порядка, записанное раньше, читается как было", () => {
    const old = { start: "a", steps: { a: {} } };
    expect(fromStored(old)).toBe(old);
  });
});
