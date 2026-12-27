import { describe, expect, it } from "vitest";
import { blanks, diffSpec, filledByBot } from "@/core/builder/build/edit";
import { manualEdit } from "@/core/builder/build/manual";
import { newDraft, type Draft } from "@/core/builder/build/machine";
import { runChecks } from "@/core/builder/build/scenarios";
import {
  addColumn,
  addRow,
  removeRow,
  setCell,
  setChoiceText,
  setText,
} from "@/core/builder/build/screen";
import { addButton, removeButton, setButtonText } from "@/core/builder/build/buttons";
import { TEMPLATE_IDS, templateSpec } from "@/core/builder/build/templates";
import { walkScenarios } from "@/core/builder/build/walk";
import { checkSpec } from "@/core/builder/check";
import { phoneSession } from "@/core/builder/sim/phone";
import type { BotSpec } from "@/core/builder/spec";
import { salonSpec } from "./salon";

const NOW = "2026-12-25T06:00:00.000Z";
const opts = { locale: "ru" as const, name: "Студия", utcOffset: "+05:00" };

async function readyDraft(spec: BotSpec): Promise<Draft> {
  const scenarios = await walkScenarios(spec, NOW);
  const { results } = await runChecks(spec, scenarios, NOW);
  return {
    ...newDraft("d1", new Date(NOW), ""),
    phase: "ready",
    built: { spec, scenarios, auto: true },
    results,
  };
}

/** Заполняет все ‹места› готового бота, как сделал бы владелец. */
function fillBlanks(spec: BotSpec): BotSpec {
  return JSON.parse(JSON.stringify(spec).replace(/‹[^›]*›/g, "1234")) as BotSpec;
}

describe("тексты и кнопки руками", () => {
  it("текст шага меняется только на выбранном языке", () => {
    const spec = salonSpec();
    const out = setText(spec, spec.start, "ru", "Здравствуйте!")!;
    expect(out.steps[spec.start]).toMatchObject({ text: { ru: "Здравствуйте!" } });
    expect((out.steps[spec.start] as { text: { kk?: string } }).text.kk).toBe(
      (spec.steps[spec.start] as { text: { kk?: string } }).text.kk,
    );
    expect((spec.steps[spec.start] as { text: { ru?: string } }).text.ru).not.toBe("Здравствуйте!");
  });

  it("у шага без текста текст не появляется", () => {
    const spec = salonSpec();
    const branchless = Object.entries(spec.steps).find(([, s]) => !("text" in s));
    if (branchless) expect(setText(spec, branchless[0], "ru", "x")).toBeNull();
    expect(setText(spec, "нет_такого", "ru", "x")).toBeNull();
  });

  it("подпись кнопки, добавить и убрать кнопку", () => {
    const spec = salonSpec();
    const [id] = Object.entries(spec.steps).find(
      ([, s]) => s.type === "message" && (s.buttons?.length ?? 0) > 0,
    )!;
    const renamed = setButtonText(spec, id, 0, "ru", "Записаться сейчас")!;
    expect(
      (renamed.steps[id] as { buttons: Array<{ text: object }> }).buttons[0]!.text,
    ).toMatchObject({ ru: "Записаться сейчас" });
    const added = addButton(
      renamed,
      id,
      { ru: "Ещё", kk: "Тағы" },
      { kind: "go", to: spec.start },
    )!.spec;
    const n = (spec.steps[id] as { buttons: unknown[] }).buttons.length;
    expect((added.steps[id] as { buttons: unknown[] }).buttons).toHaveLength(n + 1);
    expect(checkSpec(added).ok).toBe(true);
    const back = removeButton(added, id, n)!;
    expect((back.steps[id] as { buttons: unknown[] }).buttons).toHaveLength(n);
  });

  it("варианты ответа в вопросе и опросе переименовываются", () => {
    const spec = templateSpec("survey", opts);
    const [id] = Object.entries(spec.steps).find(
      ([, s]) => (s.type === "ask" && s.choices?.length) || s.type === "poll",
    )!;
    const out = setChoiceText(spec, id, 0, "ru", "Отлично")!;
    const step = out.steps[id] as {
      choices?: Array<{ text: object }>;
      options?: Array<{ text: object }>;
    };
    expect((step.choices ?? step.options)![0]!.text).toMatchObject({ ru: "Отлично" });
  });
});

describe("таблицы руками", () => {
  it("строки таблицы владельца правятся с учётом типа поля", () => {
    const spec = templateSpec("booking", opts);
    const table = Object.keys(spec.tables).find((k) => !filledByBot(spec).has(k))!;
    const fields = spec.tables[table]!.fields;
    const money = Object.keys(fields).find((k) => fields[k]!.type === "money");
    const rows = spec.tables[table]!.rows?.length ?? 0;
    const more = addRow(spec, table)!;
    expect(more.tables[table]!.rows).toHaveLength(rows + 1);
    if (money) {
      const priced = setCell(more, table, rows, money, "12 500")!;
      expect(priced.tables[table]!.rows![rows]![money]).toBe(12500);
      expect(setCell(more, table, rows, money, "дорого")).toBeNull();
    }
    const fewer = removeRow(more, table, rows)!;
    expect(fewer.tables[table]!.rows).toHaveLength(rows);
    expect(setCell(spec, table, 99, Object.keys(fields)[0]!, "x")).toBeNull();
  });

  it("новый столбец в таблице владельца — пустой у каждой строки", () => {
    const spec = templateSpec("booking", opts);
    const table = Object.keys(spec.tables).find((k) => !filledByBot(spec).has(k))!;
    const r = addColumn(spec, table, "Длительность", "text")!;
    expect(r.spec.tables[table]!.fields[r.key]).toMatchObject({
      type: "text",
      label: { ru: "Длительность", kk: "Длительность" },
    });
    expect(checkSpec(r.spec).ok).toBe(true);
  });

  it("новый столбец в таблице бота: бот сам спрашивает клиента и пишет ответ", async () => {
    const spec = fillBlanks(templateSpec("requests", opts));
    const table = [...filledByBot(spec)].find((k) => spec.tables[k])!;
    const r = addColumn(spec, table, "Адрес", "text", "Ваш адрес?")!;
    expect(r.ask).toBeTruthy();
    const ask = r.spec.steps[r.ask!]!;
    expect(ask).toMatchObject({ type: "ask", input: "text", text: { ru: "Ваш адрес?" } });
    const save = Object.values(r.spec.steps).find((s) => s.type === "save" && s.table === table);
    expect(save).toMatchObject({ values: { [r.key]: `{${(ask as { saveAs: string }).saveAs}}` } });
    expect(checkSpec(r.spec).ok).toBe(true);
    // Правка проходит той же проверкой, что и с экрана, и бот остаётся рабочим.
    const d = await readyDraft(spec);
    const saved = await manualEdit(d, diffSpec(spec, r.spec));
    expect(saved.ok).toBe(true);
    if (saved.ok) expect(saved.draft.results.every((x) => x.ok)).toBe(true);
  });

  it("без вопроса столбец в таблицу бота не добавить: его некому заполнить", () => {
    const spec = templateSpec("requests", opts);
    const table = [...filledByBot(spec)].find((k) => spec.tables[k])!;
    const quiet = addColumn(spec, table, "Мастер", "text")!;
    // Без вопроса столбец заполняет сам владелец: лишнего шага в разговоре нет.
    expect(quiet.ask).toBeUndefined();
    expect(quiet.spec.steps).toEqual(spec.steps);
    expect(addColumn(spec, "нет", "Адрес", "text", "?")).toBeNull();
    expect(addColumn(spec, table, "  ", "text", "?")).toBeNull();
  });
});

describe("проба в телефоне", () => {
  it("каждый готовый бот отвечает на /start и ведёт по кнопкам", async () => {
    for (const id of TEMPLATE_IDS) {
      const spec = fillBlanks(templateSpec(id, opts));
      expect(blanks(spec)).toEqual({ steps: [], tables: [] });
      const phone = phoneSession(spec, { lang: "ru", now: new Date(NOW) });
      await phone.start();
      const first = phone.lines().filter((l) => l.from === "bot");
      expect(first.length, id).toBeGreaterThan(0);
      const button = first
        .flatMap((l) => (l.from === "bot" ? (l.msg.buttons ?? []) : []))
        .find((b) => b.data);
      if (button) {
        const before = phone.lines().length;
        await phone.press(button);
        expect(phone.lines().length, id).toBeGreaterThan(before + 1);
        expect(phone.lines()[before]).toMatchObject({ from: "me", text: button.text });
      }
    }
  });

  it("заявка доходит до продавца, а «Сначала» начинает заново", async () => {
    const spec = fillBlanks(templateSpec("requests", opts));
    const phone = phoneSession(spec, { lang: "ru", now: new Date(NOW) });
    await phone.start();
    for (let i = 0; i < 12 && !phone.lines().some((l) => l.from === "owner"); i++) {
      const waits = phone.waits();
      if (waits === "phone") await phone.contact();
      else if (waits === "location") await phone.location();
      else if (waits === "photo") await phone.photo();
      else if (waits === "text") await phone.say("Сломался телефон");
      else {
        const b = phone.buttons().find((x) => x.data);
        if (!b) break;
        await phone.press(b);
      }
    }
    expect(phone.lines().some((l) => l.from === "owner")).toBe(true);
    phone.restart();
    expect(phone.lines()).toEqual([]);
  });
});
