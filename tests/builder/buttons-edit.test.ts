import { describe, expect, it } from "vitest";
import {
  actionOf,
  addButton,
  addMenuButton,
  dropIn,
  duplicateButton,
  moveButton,
  moveIn,
  moveMenuButton,
  removeButton,
  removeMenuButton,
  setButtonAction,
  setButtonIcon,
  setButtonStyle,
  setButtonText,
  setButtonWhen,
  setMenuButton,
  setMenuText,
  setRemember,
} from "@/core/builder/build/buttons";
import { blanks, diffSpec, removeStep, stepOrder } from "@/core/builder/build/edit";
import { hardIssues } from "@/core/builder/build/issues";
import { applyPatch } from "@/core/builder/build/patch";
import { addStep } from "@/core/builder/build/palette";
import { runChecks } from "@/core/builder/build/scenarios";
import { buttonVars, conditionVars, setLanguages } from "@/core/builder/build/settings";
import { templateSpec } from "@/core/builder/build/templates";
import { walkScenarios } from "@/core/builder/build/walk";
import { checkSpec } from "@/core/builder/check";
import type { BotSpec, Step } from "@/core/builder/spec";
import { buttonRows } from "@/core/builder/spec/buttons";
import { simChat } from "./sim";

/** Владелец собирает кнопки сам: каждая правка оставляет бота рабочим. */
const NOW = "2026-12-25T06:00:00.000Z";
const blank = () =>
  templateSpec("blank", { locale: "ru", name: "Мой бот", utcOffset: "+05:00" }) as BotSpec;
const both = (v: string) => ({ ru: v, kk: v });
type Message = Extract<Step, { type: "message" }>;
const msg = (spec: BotSpec, id = "hello") => spec.steps[id] as Message;
const add = (spec: BotSpec, name: string, action: Parameters<typeof addButton>[3], id = "hello") =>
  addButton(spec, id, both(name), action)!.spec;
/** Ряды подписями: «A B | C». */
const look = (spec: BotSpec, id = "hello") => {
  const step = msg(spec, id);
  return buttonRows(step.buttons ?? [], step.columns)
    .map((row) => row.map((b) => b.text.ru).join(" "))
    .join(" | ");
};
/** Приветствие с кнопками A, B, C, все ведут к человеку; четвёртая — сам «человек». */
const abc = () => {
  let s = removeButton(blank(), "hello", 0)!;
  for (const n of ["A", "B", "C"]) s = add(s, n, { kind: "url", url: `https://e.com/${n}` });
  return s;
};

describe("место кнопки", () => {
  it("вниз и вверх: одна встаёт к соседнему ряду, из общего ряда выходит в свой", () => {
    expect(look(abc())).toBe("A | B | C");
    const one = moveButton(abc(), "hello", 1, "up")!;
    expect([look(one.spec), one.index]).toEqual(["A B | C", 1]);
    const left = moveButton(one.spec, "hello", 1, "left")!;
    expect([look(left.spec), left.index]).toEqual(["B A | C", 0]);
    const up = moveButton(left.spec, "hello", 0, "up")!;
    expect(look(up.spec)).toBe("B | A | C");
    // Все снова по одной: лишних меток в описании нет.
    expect(JSON.stringify(up.spec)).not.toContain("join");
    expect(moveButton(up.spec, "hello", 0, "up")).toBeNull();
    expect(moveButton(up.spec, "hello", 2, "down")).toBeNull();
    expect(moveButton(up.spec, "hello", 0, "left")).toBeNull();
  });

  it("перетащить: к другой кнопке или отдельным рядом", () => {
    const s = moveButton(abc(), "hello", 2, { at: 0, after: true })!;
    expect([look(s.spec), s.index]).toEqual(["A C | B", 1]);
    expect(look(moveButton(s.spec, "hello", 1, { row: 0 })!.spec)).toBe("C | A | B");
    expect(look(moveButton(s.spec, "hello", 0, { row: 2 })!.spec)).toBe("C | B | A");
    expect(moveButton(s.spec, "hello", 0, { at: 0, after: true })).toBeNull();
    const full = [[1, 2, 3, 4, 5, 6, 7, 8], [9]];
    expect(dropIn(full, 8, { at: 0, after: false })).toBeNull();
    // Полный ряд пропускаем целиком.
    expect(moveIn(full, 8, "up")).toEqual([[9], [1, 2, 3, 4, 5, 6, 7, 8]]);
  });

  it("прежние «кнопок в ряду» при перестановке становятся рядами", () => {
    const s = abc();
    s.steps.hello = { ...msg(s), columns: 2 };
    expect(look(s)).toBe("A B | C");
    const moved = moveButton(s, "hello", 2, "up")!.spec;
    expect(look(moved)).toBe("A B C");
    expect(msg(moved)).not.toHaveProperty("columns");
    expect(hardIssues(moved)).toEqual([]);
  });

  it("убрали первую в ряду: соседка не прыгает в чужой ряд", () => {
    const s = moveButton(abc(), "hello", 2, "up")!.spec;
    expect(look(s)).toBe("A | B C");
    expect(look(removeButton(s, "hello", 1)!)).toBe("A | C");
  });
});

describe("что делает кнопка", () => {
  it("любую кнопку можно переделать в любую, и бот остаётся рабочим", () => {
    let s = blank();
    for (const [action, kind] of [
      [{ kind: "url", url: "https://e.com" }, "url"],
      [{ kind: "app", url: "https://e.com/app" }, "app"],
      [{ kind: "copy" }, "copy"],
      [{ kind: "share" }, "share"],
      [{ kind: "back" }, "back"],
      [{ kind: "go", to: "human" }, "go"],
    ] as const) {
      const next = setButtonAction(s, "hello", 0, action);
      expect(next, kind).not.toBeNull();
      s = next!;
      expect(actionOf(msg(s).buttons![0]!)).toBe(kind);
      expect(hardIssues(s), kind).toEqual([]);
    }
    expect(msg(s)).toMatchObject({ buttons: [{ go: "human" }] });
    // Запасной выход, который понадобился ссылке, ушёл вместе со своим шагом.
    expect(msg(s)).not.toHaveProperty("next");
    expect(checkSpec(s)).toMatchObject({ ok: true });
  });

  it("плохой адрес не принимаем", () => {
    for (const url of ["", "e.com", "http://e.com", "https://", "https://e .com"])
      expect(setButtonAction(blank(), "hello", 0, { kind: "app", url }), url).toBeNull();
    expect(setButtonAction(blank(), "hello", 0, { kind: "go", to: "нет" })).toBeNull();
  });

  it("готовые «Назад» и «В начало» с подписями; что скопировать, владелец впишет до запуска", () => {
    const m = addStep(blank(), "hello", "button:new", "message", { utcOffset: "+05:00" })!;
    let s = addButton(m.spec, m.id, null, { kind: "back" })!.spec;
    s = addButton(s, m.id, null, { kind: "go", to: "hello" })!.spec;
    expect(look(s, m.id)).toBe("Назад | В начало");
    // Появились кнопки: бот ждёт нажатия, а не шлёт меню следом.
    expect(msg(s, m.id)).not.toHaveProperty("next");
    const c = addButton(blank(), "hello", null, { kind: "copy" })!;
    expect(blanks(c.spec).steps).toContain("hello");
    expect(addButton(blank(), "hello", null, { kind: "go", to: "human" })).toBeNull();
  });

  it("вид: цвет, значок, перевод подписи и текста", () => {
    let s = setButtonStyle(blank(), "hello", 0, "success")!;
    s = setButtonIcon(s, "hello", 0, " 5368324170671202286 ")!;
    expect(msg(s).buttons![0]).toMatchObject({ style: "success", icon: "5368324170671202286" });
    expect(setButtonIcon(s, "hello", 0, "смайлик")).toBeNull();
    s = setButtonStyle(setButtonIcon(s, "hello", 0, "")!, "hello", 0, null)!;
    expect(Object.keys(msg(s).buttons![0]!).sort()).toEqual(["go", "text"]);
    const c = setButtonAction(s, "hello", 0, { kind: "copy" })!;
    const t = setButtonText(c, "hello", 0, "kk", "KZ1", "copy")!;
    expect(msg(t).buttons![0]!.copy).toMatchObject({ kk: "KZ1" });
    expect(setButtonText(t, "hello", 0, "kk", "x", "share")).toBeNull();
  });
});

describe("кнопка запоминает и показывается по условию", () => {
  const sizes = () => {
    let s = blank();
    const m = addStep(s, "hello", "button:new", "message", { utcOffset: "+05:00" })!;
    s = m.spec;
    s = add(s, "Большой", { kind: "go", to: "hello" }, m.id);
    s = add(s, "Малый", { kind: "go", to: "hello" }, m.id);
    return { spec: setRemember(s, m.id, true)!, id: m.id };
  };

  it("запоминают все кнопки с шагом, и новые тоже; у каждой свой ответ", () => {
    const { spec, id } = sizes();
    const s = add(spec, "Средний", { kind: "go", to: "hello" }, id);
    const sets = msg(s, id).buttons!.map((b) => b.set);
    expect(new Set(sets.map((x) => x!.as)).size).toBe(1);
    expect(new Set(sets.map((x) => x!.value)).size).toBe(3);
    const twin = duplicateButton(s, id, 0)!;
    expect(look(twin.spec, id)).toBe("Большой | Большой | Малый | Средний");
    expect(twin.index).toBe(1);
    expect(hardIssues(twin.spec)).toEqual([]);
  });

  it("клиент нажал — в меню появилась кнопка по условию", async () => {
    const { spec, id } = sizes();
    const vars = buttonVars(spec).filter((v) => !v.as);
    expect(vars).toMatchObject([
      { options: [{ text: { ru: "Большой" } }, { text: { ru: "Малый" } }] },
    ]);
    const plus = addButton(spec, "hello", both("Доставка"), { kind: "url", url: "https://e.com" })!;
    const s = setButtonWhen(plus.spec, "hello", plus.index, {
      op: "eq",
      value: vars[0]!.options![0]!.value,
    })!;
    expect(hardIssues(s)).toEqual([]);
    const seen = async (size: string) => {
      const chat = simChat(s, {});
      await chat.command("start");
      const first = chat.outbox.sent.at(-1)!.buttons!.map((b) => b.text);
      await chat.pressData(`g:${id}`);
      await chat.press(size);
      return [first, chat.outbox.sent.at(-1)!.buttons!.map((b) => b.text)].map((x) =>
        x.includes("Доставка"),
      );
    };
    expect(await seen("Большой")).toEqual([false, true]);
    expect(await seen("Малый")).toEqual([false, false]);
    expect(
      msg(setButtonWhen(s, "hello", plus.index, null)!).buttons![plus.index],
    ).not.toHaveProperty("when");
  });

  it("развилка видит ответ с кнопок; перестали запоминать — условия и вставки ушли", () => {
    const { spec, id } = sizes();
    const as = msg(spec, id).buttons![0]!.set!.as;
    const next = addStep(spec, id, "button:0", "message", { utcOffset: "+05:00" })!;
    expect(conditionVars(next.spec, next.id).flatMap((v) => (v.as ? [] : v.name))).toEqual([as]);
    const s: BotSpec = {
      ...next.spec,
      steps: {
        ...next.spec.steps,
        [next.id]: { ...msg(next.spec, next.id), text: both(`Да, {${as}}`) },
      },
    };
    const w = setButtonWhen(s, "hello", 0, { var: as, op: "set" })!;
    expect(hardIssues(w)).toEqual([]);
    const off = setRemember(w, id, false)!;
    expect(JSON.stringify(off)).not.toContain(as);
    expect(hardIssues(off)).toEqual([]);
    expect(JSON.stringify(removeStep(w, id))).not.toContain(as);
  });
});

describe("постоянное меню", () => {
  const withMenu = () => {
    const m = addStep(blank(), "hello", "button:new", "message", { utcOffset: "+05:00" })!;
    const s = addMenuButton(m.spec, both("Цены"), m.id)!;
    return { spec: addMenuButton(s, both("Начало"), "hello")!, id: m.id };
  };

  it("завести, переставить, переименовать, убрать", () => {
    const { spec, id } = withMenu();
    expect(checkSpec(spec)).toMatchObject({ ok: true });
    expect(addMenuButton(spec, both("Цены"), "hello")).toBeNull();
    const m = moveMenuButton(spec, 1, "up")!;
    expect(buttonRows(m.spec.menu!.buttons)).toHaveLength(1);
    const t = setMenuButton(m.spec, 0, { lang: "kk", value: "Бағалар" })!;
    expect(t.menu!.buttons[0]!.text).toEqual({ ru: "Цены", kk: "Бағалар" });
    expect(setMenuButton(t, 0, { go: "human" })!.menu!.buttons[0]!.go).toBe("human");
    const h = setMenuText(setMenuText(t, "hint", "ru", "Р")!, "hint", "ru", "Раздел")!;
    expect(h.menu!.hint).toEqual({ ru: "Раздел", kk: "Раздел" });
    expect(setMenuText(h, "hint", "ru", "")!.menu).not.toHaveProperty("hint");
    expect(removeMenuButton(removeMenuButton(t, 0)!, 0)).not.toHaveProperty("menu");
    expect(stepOrder(spec).find((x) => x.id === id)!.depth).toBe(0);
  });

  it("меню сохраняется правкой, переживает смену языков и удаление шага", () => {
    const { spec, id } = withMenu();
    expect(applyPatch(blank(), diffSpec(blank(), spec))).toEqual(spec);
    expect(setLanguages(spec, ["ru", "en"], "ru")!.menu!.buttons[0]!.text).toEqual({
      ru: "Цены",
      en: "Цены",
    });
    const cut = removeStep(spec, id)!;
    expect(hardIssues(cut)).toEqual([]);
    expect(JSON.stringify(cut.menu)).not.toContain(id);
  });

  it("проверки проходят и по разделам меню", async () => {
    const { spec, id } = withMenu();
    // В шаг ведёт только меню.
    const s: BotSpec = {
      ...spec,
      steps: {
        ...spec.steps,
        hello: { ...msg(spec), buttons: msg(spec).buttons!.filter((b) => b.go !== id) },
      },
    };
    expect(checkSpec(s)).toMatchObject({ ok: true });
    const list = await walkScenarios(s, NOW);
    expect(list.map((x) => x.name)).toContain("Цены");
    const { results } = await runChecks(s, list, NOW);
    expect(results.filter((r) => !r.ok)).toEqual([]);
  });
});
