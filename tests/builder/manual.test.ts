import { describe, expect, it } from "vitest";
import {
  blanks,
  diffSpec,
  moveDown,
  moveUp,
  removeStep,
  stepOrder,
} from "@/core/builder/build/edit";
import { newDraft, undoEdit, type Draft } from "@/core/builder/build/machine";
import { hardIssues } from "@/core/builder/build/issues";
import { manualEdit, rebuildChecks } from "@/core/builder/build/manual";
import { runChecks, type Scenario } from "@/core/builder/build/scenarios";
import { TEMPLATE_IDS, templateSpec } from "@/core/builder/build/templates";
import { walkScenarios } from "@/core/builder/build/walk";
import { checkSpec } from "@/core/builder/check";
import type { BotSpec } from "@/core/builder/spec";
import { salonSpec } from "./salon";

const NOW = "2026-12-25T06:00:00.000Z";
const two = (s: string) => ({ ru: s, kk: s });

const written: Scenario = {
  name: "Заявка",
  steps: [
    { do: "command", value: "start", expect: "Записать" },
    { do: "press", value: "Записаться" },
    { do: "press", value: "Стрижка", expect: "зовут" },
    { do: "send", value: "Асель" },
    { do: "send", value: "+77011234567", expect: "Спасибо", expect_owner: "Асель" },
  ],
};

async function ready(spec = salonSpec(), scenarios = [written], auto?: true): Promise<Draft> {
  const { results } = await runChecks(spec, scenarios, NOW);
  return {
    ...newDraft("d1", new Date(NOW), "Салон"),
    phase: "ready",
    built: { spec, scenarios, ...(auto ? { auto } : {}) },
    results,
  };
}
const edit = async (d: Draft, change: (s: BotSpec) => BotSpec) => {
  const r = await manualEdit(d, diffSpec(d.built!.spec, change(structuredClone(d.built!.spec))));
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.draft;
};
const allOk = (d: Draft) => d.results.every((r) => r.ok);

describe("схема руками", () => {
  it("убранный шаг заменяет его продолжение, а кнопка в конец разговора уходит с ним", () => {
    const mid = removeStep(salonSpec(), "ask_name")!;
    expect(mid.steps.choose_service).toMatchObject({ next: "ask_phone" });
    // Ответа больше нет: он уходит и из текстов, и из записи в таблицу.
    expect(mid.steps.ask_phone).toMatchObject({ text: { ru: "Ваш телефон?" } });
    expect(mid.steps.notify).toMatchObject({
      text: { ru: "Новая заявка: {service.name}, {phone}" },
    });
    expect(mid.steps.save_request).toMatchObject({ values: { phone: "{phone}" } });
    expect(checkSpec(mid).ok).toBe(true);
    const end = removeStep(salonSpec(), "operator")!;
    expect(end.steps.hello).toMatchObject({ buttons: [{ go: "choose_service" }] });
    expect(hardIssues(end)).toEqual([]);
    const first = removeStep(salonSpec(), "hello")!;
    expect(first).toMatchObject({ start: "choose_service", commands: { start: "choose_service" } });
  });

  it("шаг меняется местами со следующим и возвращается обратно", () => {
    const down = moveDown(salonSpec(), "ask_name")!;
    expect(down.steps.choose_service).toMatchObject({ next: "ask_phone" });
    expect(down.steps.ask_phone).toMatchObject({ next: "ask_name" });
    expect(down.steps.ask_name).toMatchObject({ next: "save_request" });
    expect(checkSpec(down).ok).toBe(true);
    expect(moveUp(down, "ask_name")).toEqual(salonSpec());
    expect(moveDown(salonSpec(), "notify")).toBeNull();
    expect(moveUp(salonSpec(), "hello")).toBeNull();
  });

  it("порядок показа идёт от начала вглубь, недостижимые в конце", () => {
    const spec = salonSpec();
    spec.steps.lost = { type: "end" };
    const order = stepOrder(spec);
    expect(order.slice(0, 3).map((s) => [s.id, s.depth])).toEqual([
      ["hello", 0],
      ["choose_service", 1],
      ["operator", 1],
    ]);
    expect(order.at(-1)).toEqual({ id: "lost", depth: null });
  });
});

describe("правка без ИИ", () => {
  it("переименованная кнопка, строка и текст не роняют проверку, отмена возвращает всё", async () => {
    const before = await ready();
    expect(allOk(before)).toBe(true);
    const after = await edit(before, (s) => {
      const hello = s.steps.hello as { buttons: Array<{ text: object }> };
      hello.buttons[0]!.text = { ru: "Оставить заявку", kk: "Өтінім" };
      s.tables.services!.rows![0]!.name = "Укладка";
      (s.steps.done as { text: object }).text = { ru: "Ждём вас, {name}!", kk: "Күтеміз!" };
      return s;
    });
    expect(allOk(after)).toBe(true);
    expect(JSON.stringify(after.built!.scenarios)).toContain("Оставить заявку");
    const back = await undoEdit(after);
    expect(back.built).toEqual(before.built);
    expect(back.undo).toEqual([]);
  });

  it("правку уже вернули руками: отмена на сервере берёт предыдущую", async () => {
    const say = (ru: string) => {
      const s = salonSpec();
      (s.steps.done as { text: { ru: string } }).text.ru = ru;
      return s;
    };
    const d = await ready(say("Раз"));
    const past = (ru: string) => ({ ...d.built!, spec: say(ru), instruction: "", at: NOW });
    const undone = await undoEdit({ ...d, undo: [past("Ноль"), past("Раз")] });
    expect(undone.built!.spec.steps.done).toMatchObject({ text: { ru: "Ноль" } });
    expect(undone.undo).toEqual([]);
    // Возвращаться некуда: описание остаётся, пустая запись уходит.
    const same = await undoEdit({ ...d, undo: [past("Раз")] });
    expect(same.built).toEqual(d.built);
    expect(same.undo).toEqual([]);
  });

  it("правка, которая ломает разговор, сохраняется, но проверка красная, пока её не обновят", async () => {
    const d = await edit(await ready(), (s) => removeStep(s, "ask_name")!);
    expect(allOk(d)).toBe(false);
    const fixed = await rebuildChecks(d);
    expect(allOk(fixed)).toBe(true);
    expect(fixed.built!.scenarios.length).toBeGreaterThan(0);
  });

  it("битую схему не сохраняет, а недостижимый шаг сохраняет", async () => {
    const d = await ready();
    const bad = await manualEdit(d, { steps: { done: null } });
    expect(bad).toMatchObject({ ok: false, issues: [{ code: "unknown_step" }] });
    expect(await manualEdit(d, "мусор")).toMatchObject({ ok: false });
    const lost = await manualEdit(d, { steps: { extra: { type: "end", text: two("Пока") } } });
    expect(lost).toMatchObject({ ok: true, draft: { built: { spec: { steps: { extra: {} } } } } });
  });

  it("пустая правка не занимает место в отмене", async () => {
    const d = await ready();
    expect(await manualEdit(d, {})).toEqual({ ok: true, draft: d });
  });

  it("у готового бота проверки идут вслед за схемой", async () => {
    const spec = salonSpec();
    const d = await ready(spec, await walkScenarios(spec, NOW), true);
    const after = await edit(d, (s) => removeStep(s, "ask_name")!);
    expect(allOk(after)).toBe(true);
    expect(after.built!.auto).toBe(true);
    expect((await undoEdit(after)).built).toEqual(d.built);
  });
});

describe("готовые боты", () => {
  const pairs = { ru: ["ru", "kk"], kk: ["kk", "ru"], uz: ["uz", "ru"], en: ["en", "ru"] } as const;
  it.each(TEMPLATE_IDS)("%s: описание верное, разговоры проходят до конца", async (id) => {
    for (const [locale, languages] of Object.entries(pairs)) {
      const spec = templateSpec(id, { locale: locale as "ru", name: "Салон", utcOffset: "+05:00" });
      expect(checkSpec(spec), `${id} ${locale}`).toMatchObject({ ok: true });
      expect(spec.bot.languages).toEqual(languages);
      const scenarios = await walkScenarios(spec, NOW);
      const { ok, results } = await runChecks(spec, scenarios, NOW);
      expect(ok, JSON.stringify(results.filter((r) => !r.ok))).toBe(true);
    }
  });

  it("обход доходит до оплаты, брони и записки продавцу", async () => {
    const run = async (id: (typeof TEMPLATE_IDS)[number]) => {
      const spec = templateSpec(id, { locale: "ru", name: "Салон", utcOffset: "+05:00" });
      const { results } = await runChecks(spec, await walkScenarios(spec, NOW), NOW);
      return results.map((r) => r.transcript.join("\n")).join("\n");
    };
    expect(await run("tickets")).toMatch(/owner_confirms[\s\S]*билет/i);
    expect(await run("booking")).toMatch(/! [\s\S]*\d\d:\d\d/);
    expect(await run("requests")).toMatch(/> photo[\s\S]*! /);
    expect(await run("shop")).toMatch(/> app[\s\S]*owner_confirms[\s\S]*Заказ №1 оплачен/);
    expect(await run("hall")).toMatch(/> app[\s\S]*owner_confirms[\s\S]*Места А1 ваши/);
  });

  it("незаполненные места видны, после замены их нет", () => {
    const spec = templateSpec("tickets", { locale: "ru", name: "Салон", utcOffset: "+05:00" });
    expect(blanks(spec).steps.length).toBeGreaterThan(0);
    const full = JSON.parse(JSON.stringify(spec).replace(/‹[^›]*›/g, "Абая 1")) as BotSpec;
    expect(blanks(full)).toEqual({ steps: [], tables: [] });
  });
});
