import { describe, expect, it } from "vitest";
import { removeStep } from "@/core/builder/build/edit";
import { LIMITS, overLimit, usage } from "@/core/builder/build/limits";
import type { Draft } from "@/core/builder/build/machine";
import { manualEdit } from "@/core/builder/build/manual";
import { addStep } from "@/core/builder/build/palette";
import { addRow } from "@/core/builder/build/screen";
import { TEMPLATE_IDS, templateSpec } from "@/core/builder/build/templates";
import type { BotSpec } from "@/core/builder/spec";

const o = { locale: "ru" as const, name: "Бот", utcOffset: "+05:00" };
const blank = () => templateSpec("blank", o);
/** Бот из n шагов: длинная цепочка сообщений. */
function long(n: number): BotSpec {
  let [spec, after, slot] = [blank(), "hello", "button:new"];
  while (Object.keys(spec.steps).length < n) {
    const r = addStep(spec, after, slot, "message", o)!;
    [spec, after, slot] = [r.spec, r.last, r.lastSlot];
  }
  return spec;
}

describe("пределы одного бота", () => {
  it("готовые боты занимают малую часть", () => {
    for (const id of TEMPLATE_IDS) {
      const u = usage(templateSpec(id, o));
      expect(u.steps, id).toBeLessThan(LIMITS.steps / 4);
      expect(u.size, id).toBeLessThan(LIMITS.size / 4);
    }
  });

  it("лишний шаг не входит, правка и уменьшение полного бота проходят", () => {
    const full = long(LIMITS.steps);
    const more = addStep(full, "hello", "button:new", "message", o)!.spec;
    expect(overLimit(full, more)).toBe("steps");
    expect(overLimit(more, removeStep(more, "human")!)).toBeNull();
    expect(overLimit(more, { ...more, bot: { ...more.bot, name: "Новое имя" } })).toBeNull();
  });

  it("строки и размер", () => {
    const table = (rows: number, text: string): BotSpec => ({
      ...blank(),
      tables: {
        price: {
          label: { ru: "Цены" },
          fields: { name: { type: "text", label: { ru: "Имя" } } },
          rows: Array.from({ length: rows }, (_, i) => ({ name: `${text}${i}` })),
        },
      },
    });
    const full = table(LIMITS.rows, "Товар");
    expect(overLimit(full, addRow(full, "price")!)).toBe("rows");
    expect(overLimit(blank(), table(LIMITS.rows, "x".repeat(700)))).toBe("size");
  });

  it("мимо экрана предел не обойти: сервер такую правку не сохраняет", async () => {
    const spec = long(LIMITS.steps);
    const d = {
      phase: "ready",
      built: { spec, scenarios: [], auto: true },
      now: "2026-12-27T06:00:00.000Z",
      undo: [],
    } as unknown as Draft;
    const extra = Object.fromEntries(
      Object.entries(addStep(spec, "hello", "button:new", "message", o)!.spec.steps).filter(
        ([id, x]) => x !== spec.steps[id],
      ),
    );
    expect(await manualEdit(d, { steps: extra })).toMatchObject({
      ok: false,
      issues: [{ code: "too_big" }],
    });
  });
});
