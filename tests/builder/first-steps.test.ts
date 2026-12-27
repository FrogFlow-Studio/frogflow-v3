import { describe, expect, it } from "vitest";
import { firstSteps } from "@/core/builder/build/first-steps";
import { addStep } from "@/core/builder/build/palette";
import { templateSpec } from "@/core/builder/build/templates";
import type { BotSpec } from "@/core/builder/spec";

const o = { locale: "ru" as const, name: "Бот", utcOffset: "+05:00" };
const off = { tried: false, telegram: false, live: false };
const done = (spec: BotSpec, x = off) =>
  firstSteps(spec, x).flatMap((s) => (s.done ? [s.key] : []));

describe("первые шаги сборки", () => {
  it("на пустом листе не сделано ничего", () => expect(done(templateSpec("blank", o))).toEqual([]));

  it("шаг добавлен; пустое место держит второй пункт, пока его не заполнят", () => {
    const pay = addStep(templateSpec("blank", o), "hello", "button:new", "transfer", o)!.spec;
    expect(done(pay)).toEqual(["add"]);
    const full = JSON.parse(JSON.stringify(pay).replace(/‹[^›]*›/g, "4400 0000")) as BotSpec;
    expect(done(full)).toEqual(["add", "fill"]);
    expect(done(full, { tried: true, telegram: true, live: true })).toHaveLength(5);
  });

  it("готовый бот: сборка сделана, заполнить своё ещё нужно", () =>
    expect(done(templateSpec("party", o))).toEqual(["add"]));
});
