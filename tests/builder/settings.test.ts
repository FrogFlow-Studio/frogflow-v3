import { describe, expect, it } from "vitest";
import { hardIssues } from "@/core/builder/build/issues";
import { addStep, STEP_KINDS, type StepKind } from "@/core/builder/build/palette";
import {
  addChoice,
  addTable,
  conditionVars,
  newQuestion,
  readQuiz,
  readWhen,
  removeChoice,
  removeColumn,
  removeTable,
  renameColumn,
  setCommand,
  setCondition,
  setLanguages,
  setQuiz,
  setSetting,
  setWhen,
  stepSettings,
  type Setting,
  type SettingValue,
} from "@/core/builder/build/settings";
import { addButton } from "@/core/builder/build/buttons";
import { templateSpec } from "@/core/builder/build/templates";
import { varsBefore } from "@/core/builder/build/vars";
import { blanks } from "@/core/builder/build/edit";
import { checkSpec } from "@/core/builder/check";
import type { BotSpec } from "@/core/builder/spec";
import { simChat } from "./sim";

const o = { utcOffset: "+05:00" };
const blank = () => templateSpec("blank", { locale: "ru", name: "Мой бот", ...o });
const add = (s: BotSpec, kind: StepKind, after = "hello", slot = "button:new") =>
  addStep(s, after, slot, kind, o)!;
const step = <T>(s: BotSpec, id: string) => s.steps[id] as unknown as T;

/** Другое допустимое значение: то, что владелец мог бы поставить. */
function other(s: Setting): SettingValue {
  switch (s.kind) {
    case "number":
      return s.max;
    case "bool":
      return !s.value;
    case "time":
      return s.key === "open" ? "08:00" : "21:30";
    case "days":
      return [7, 1, 1];
    case "line":
      return s.key === "channel" ? "@my_club" : "Привет, {user.name}";
    case "text":
      return { ru: "Новый текст", kk: "Жаңа мәтін" };
    case "amount":
      return 700;
    case "select":
      return s.options.at(-1)!;
    case "columns":
      return s.value.slice(0, 1);
    case "long":
      return "Доставка по Алматы 1500 ₸";
    case "tables":
      return s.options.slice(0, 1);
    case "cells":
      return Object.fromEntries(Object.keys(s.value).map((k) => [k, "Новое"]));
    case "url":
      return "https://example.com/a.jpg";
    case "media":
      return { kind: "photo", url: "https://example.com/a.jpg" };
    case "pairs":
      return [{ name: "phone", value: "{user.name}" }];
    case "ways":
      return [{ text: { ru: "Курьер", kk: "Курьер" }, price: 700, ask: "address" }];
    case "cards":
    case "place":
      return null;
    case "plain":
      if (s.key === "breaks") return "13:00-14:00";
      if (s.key === "daysOff") return "31.12.2026";
      if (s.key === "tips") return "5, 15";
      if (s.key === "link") return "https://t.me/+AbCd";
      return s.mode === "tel" ? "+7 701 111 22 33" : "Айгуль";
  }
}

describe("настройки шага руками", () => {
  it.each(STEP_KINDS)("%s: каждую настройку можно поменять, бот остаётся рабочим", (kind) => {
    // Найденная строка нужна шагам, которые её меняют.
    const saved = add(add(blank(), "remind").spec, "ask");
    const kept = add(saved.spec, "save", saved.last, saved.lastSlot);
    const base = add(kept.spec, "find", kept.last, kept.lastSlot);
    const r = add(base.spec, kind, base.last, base.lastSlot);
    for (const id of Object.keys(r.spec.steps))
      for (const s of stepSettings(r.spec, id)) {
        // Карточки и точка на карте правятся своими действиями: tests/builder/media.test.ts.
        if (s.kind === "cards" || s.kind === "place") continue;
        const next = setSetting(r.spec, id, s.key, other(s));
        expect(next, `${id}.${s.key}`).not.toBeNull();
        // Единственный вопрос анкеты стал таким, что страница его не покажет: об этом и говорим.
        const form = r.spec.steps[r.id]!;
        const only = form.type === "form" && form.next === id && s.key === "input";
        const known = only ? ["form_empty"] : [];
        expect(
          hardIssues(next).map((x) => x.code),
          `${id}.${s.key}`,
        ).toEqual(known);
        const again = stepSettings(next!, id).find((x) => x.key === s.key);
        if (s.kind !== "select" && s.kind !== "days")
          expect(again?.value, `${id}.${s.key}`).toEqual(other(s));
      }
  });

  it("отправка в сервис: поля собраны из ответов, ожидание ответа приносит запасной выход", () => {
    const asked = add(blank(), "phone");
    const r = add(asked.spec, "send", asked.last, asked.lastSlot);
    const params = (s: BotSpec) =>
      step<{ params: Record<string, unknown>; onFail?: string }>(s, r.id);
    expect(params(r.spec).params.fields).toHaveLength(2);
    // Пока адреса нет, бот не запускается.
    expect(blanks(r.spec).steps).toContain(r.id);
    expect(setSetting(r.spec, r.id, "url", "http://192.168.0.1/x")).toBeNull();
    const twice = [
      { name: "Имя", value: "" },
      { name: "Имя", value: "" },
    ];
    expect(setSetting(r.spec, r.id, "fields", twice)).toBeNull();

    const waits = setSetting(r.spec, r.id, "wait", true)!;
    expect(waits.steps[params(waits).onFail!]?.type).toBe("handoff");
    const got = setSetting(waits, r.id, "returns", "Order ID, price")!;
    expect(params(got).params.returns).toEqual(["order_id", "price"]);
    const said = add(got, "message", r.id, "next");
    expect(varsBefore(said.spec, said.id).map((v) => v.ref)).toContain("reply_1.order_id");
    expect(params(setSetting(got, r.id, "wait", false)!).params).not.toHaveProperty("returns");
  });

  it("не принимает то, с чем блок не работает", () => {
    const b = add(blank(), "booking");
    const slot = Object.keys(b.spec.steps).find(
      (id) => step<{ block?: string }>(b.spec, id).block === "booking.slots",
    )!;
    expect(setSetting(b.spec, slot, "close", "09:00")).toBeNull();
    expect(setSetting(b.spec, slot, "workDays", [])).toBeNull();
    expect(setSetting(b.spec, slot, "stepMinutes", 1)).toBeNull();
    expect(setSetting(b.spec, slot, "nope", 1)).toBeNull();
    expect(
      setSetting(b.spec, "hello", "media", { kind: "photo", url: "javascript:alert(1)" }),
    ).toBeNull();
  });

  it("срок доступа: появляется шаг, который закроет канал, и уходит вместе со сроком", () => {
    const a = add(blank(), "access");
    const before = Object.keys(a.spec.steps).sort();
    const id = a.last;
    const on = setSetting(a.spec, id, "days", 30)!;
    const expire = step<{ params: { onExpire: string } }>(on, id).params.onExpire;
    expect(step(on, expire)).toMatchObject({ block: "access.revoke" });
    expect(checkSpec(on)).toMatchObject({ ok: true });
    const off = setSetting(on, id, "days", null)!;
    expect(step<{ params: object }>(off, id).params).not.toHaveProperty("onExpire");
    expect(checkSpec(off)).toMatchObject({ ok: true });
    expect(Object.keys(off.steps).sort()).toEqual(before);
  });

  it("срок доступа меняет канал вместе с шагом, который его закроет", () => {
    const a = add(blank(), "access");
    const on = setSetting(a.spec, a.last, "days", 30)!;
    const next = setSetting(on, a.last, "channel", "@my_club")!;
    const expire = step<{ params: { onExpire: string } }>(next, a.last).params.onExpire;
    expect(step(next, expire)).toMatchObject({ params: { channel: "@my_club" } });
  });
});

describe("варианты, развилка, время", () => {
  it("варианты добавляются и убираются, меньше двух не остаётся", () => {
    const c = add(blank(), "choice");
    const three = addChoice(c.spec, c.id)!;
    expect(step<{ choices: unknown[] }>(three, c.id).choices).toHaveLength(3);
    const two = removeChoice(three, c.id, 0)!;
    expect(removeChoice(two, c.id, 0)).toBeNull();
    const again = addChoice(two, c.id)!;
    const values = step<{ choices: Array<{ value: string }> }>(again, c.id).choices.map(
      (x) => x.value,
    );
    expect(new Set(values).size).toBe(3);
  });

  it("викторина: убрали вариант до правильного — правильный остаётся тем же", () => {
    const p = add(blank(), "poll");
    let s = addChoice(p.spec, p.id)!;
    s = setSetting(s, p.id, "correct", "2")!;
    expect(step(removeChoice(s, p.id, 0)!, p.id)).toMatchObject({ correct: 1 });
    expect(step(removeChoice(s, p.id, 2)!, p.id)).not.toHaveProperty("correct");
  });

  it("развилка по ответу: клиент идёт туда, куда выбрал владелец", async () => {
    const c = add(blank(), "choice");
    const n = add(c.spec, "number", c.last, c.lastSlot);
    const b = add(n.spec, "branch", n.last, n.lastSlot);
    const names = conditionVars(b.spec, b.id).flatMap((v) => (v.as ? [] : v.name));
    expect(names).toEqual(["choice_1", "number_1"]);
    const s = setCondition(b.spec, b.id, { var: "number_1", op: "gte", value: "18" })!;
    expect(step(s, b.id)).toMatchObject({ if: { var: "number_1", op: "gte", value: 18 } });
    expect(setCondition(s, b.id, { value: "много" })).toBeNull();
    const chat = simChat(s, {});
    await chat.command("start");
    await chat.pressData(`g:${c.id}`);
    await chat.pressFirst();
    const then = step<{ then: string }>(s, b.id).then;
    await chat.send("20");
    expect(chat.outbox.sent.map((m) => m.text)).toContain(
      step<{ text: { ru: string } }>(s, then).text.ru,
    );
  });

  it("сменили вопрос у развилки — сравнение и значение подходят новому", () => {
    const c = add(blank(), "choice");
    const p = add(c.spec, "photo", c.last, c.lastSlot);
    const b = add(p.spec, "branch", p.last, p.lastSlot);
    const byPhoto = setCondition(b.spec, b.id, { var: "photo_1" })!;
    expect(step(byPhoto, b.id)).toMatchObject({ if: { var: "photo_1", op: "set" } });
    const byChoice = setCondition(byPhoto, b.id, { var: "choice_1" })!;
    expect(step(byChoice, b.id)).toMatchObject({
      if: { var: "choice_1", op: "eq", value: "option_1" },
    });
  });

  it("время: от «сейчас» только вперёд, от записи и до, и после", () => {
    const r = add(blank(), "remind");
    const s = setWhen(r.spec, r.id, { amount: 3, unit: "days" })!;
    expect(step(s, r.id)).toMatchObject({ at: "now", offsetMinutes: 4320 });
    expect(setWhen(s, r.id, { base: "booking" })).toBeNull();
    expect(setWhen(s, r.id, { amount: 0 })).toBeNull();
    const b = add(blank(), "booking");
    const rb = add(b.spec, "remind", b.last, b.lastSlot);
    const day = setWhen(rb.spec, rb.id, { amount: 1, unit: "days" })!;
    expect(readWhen(day.steps[rb.id])).toEqual({
      base: "booking",
      amount: 1,
      unit: "days",
      before: true,
    });
    const now = setWhen(day, rb.id, { base: "now" })!;
    expect(step(now, rb.id)).toMatchObject({ at: "now", offsetMinutes: 1440 });
  });

  it("викторина: вопросы и итоги", () => {
    const q = add(blank(), "quiz");
    const quiz = readQuiz(q.spec.steps[q.id])!;
    const s = setQuiz(q.spec, q.id, {
      questions: [...quiz.questions, newQuestion(q.spec)],
      results: [...quiz.results, { min: 2, key: "top", text: { ru: "Отлично", kk: "Тамаша" } }],
    })!;
    expect(hardIssues(s)).toEqual([]);
    expect(readQuiz(s.steps[q.id])!.questions).toHaveLength(2);
    expect(setQuiz(s, q.id, { ...quiz, questions: [] })).toBeNull();
  });
});

describe("кнопка-ссылка, команда, языки", () => {
  it("кнопка-ссылка и команда меню", () => {
    const s = addButton(
      blank(),
      "hello",
      { ru: "Сайт", kk: "Сайт" },
      { kind: "url", url: "https://example.com" },
    )!.spec;
    expect(hardIssues(s)).toEqual([]);
    expect(addButton(s, "hello", { ru: "x", kk: "x" }, { kind: "url", url: "example" })).toBeNull();
    const m = add(s, "message");
    const c = setCommand(m.spec, m.id, "/Price")!;
    expect(c.commands).toEqual({ start: "hello", price: m.id });
    expect(setCommand(c, "hello", "price")).toBeNull();
    expect(setCommand(c, "hello", "start")).toBeNull();
    expect(setCommand(c, m.id, "")!.commands).toEqual({ start: "hello" });
  });

  it("новый язык получает тексты основного, убранный уходит отовсюду", () => {
    const shop = add(add(blank(), "shop").spec, "quiz").spec;
    const more = setLanguages(shop, ["ru", "kk", "en"])!;
    expect(checkSpec(more)).toMatchObject({ ok: true });
    const one = setLanguages(more, ["en"], "en")!;
    expect(checkSpec(one)).toMatchObject({ ok: true });
    expect(JSON.stringify(one)).not.toContain('"kk":');
    expect(setLanguages(more, ["kk"])).toBeNull();
  });
});

describe("свои таблицы", () => {
  const table = () =>
    addTable(blank(), "Курсы", [
      { label: "Название", type: "text" },
      { label: "Цена", type: "money" },
      { label: "Дней", type: "number" },
    ])!;

  it("таблица с нуля, выбор из неё; занятую убрать нельзя", () => {
    const t = table();
    expect(checkSpec(t.spec)).toMatchObject({ ok: true });
    const filled = structuredClone(t.spec);
    filled.tables[t.key]!.rows = [{ col_1: "Гитара", col_2: 5000, col_3: 10 }];
    const p = add(filled, "pick");
    expect(step(p.spec, p.id)).toMatchObject({ from: t.key, label: "col_1" });
    expect(removeTable(p.spec, t.key)).toBeNull();
    expect(removeTable(t.spec, t.key)!.tables).toEqual({});
  });

  it("столбцы переименовываются; нужный шагу убрать нельзя", () => {
    const t = table();
    t.spec.tables[t.key]!.rows = [{ col_1: "Гитара", col_2: 5000, col_3: 10 }];
    const p = add(t.spec, "pick");
    const pay = add(p.spec, "transfer", p.last, p.lastSlot);
    expect(removeColumn(pay.spec, t.key, "col_1")).toBeNull();
    expect(removeColumn(pay.spec, t.key, "col_2")).toBeNull();
    const less = removeColumn(pay.spec, t.key, "col_3")!;
    expect(Object.keys(less.tables[t.key]!.fields)).toEqual(["col_1", "col_2"]);
    expect(less.tables[t.key]!.rows).toEqual([{ col_1: "Гитара", col_2: 5000 }]);
    const named = renameColumn(less, t.key, "col_1", "ru", "Курс")!;
    expect(named.tables[t.key]!.fields.col_1!.label.ru).toBe("Курс");
  });
});
