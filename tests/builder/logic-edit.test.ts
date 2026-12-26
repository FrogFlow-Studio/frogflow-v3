import { describe, expect, it } from "vitest";
import { diffSpec, removeStep } from "@/core/builder/build/edit";
import {
  addCase,
  addLink,
  addName,
  addOption,
  addRule,
  addWords,
  branchToCases,
  moveCase,
  nameUsers,
  percents,
  putLink,
  readSum,
  removeCase,
  removeLink,
  removeName,
  removeOption,
  removeRule,
  removeWords,
  rename,
  setCaseMode,
  setFallback,
  setNudge,
  setRepeat,
  setRule,
  setShare,
  setSum,
  setTag,
  setWords,
  splitPhrases,
} from "@/core/builder/build/logic";
import { hardIssues } from "@/core/builder/build/manual";
import { addStep, type StepKind } from "@/core/builder/build/palette";
import { applyPatch } from "@/core/builder/build/patch";
import { caseVars, conditionVars } from "@/core/builder/build/settings";
import { templateSpec } from "@/core/builder/build/templates";
import { varsBefore } from "@/core/builder/build/vars";
import type { BotSpec, Step } from "@/core/builder/spec";
import { simChat } from "./sim";

/** Логика, собранная руками: правим описание и смотрим, что бот делает в разговоре. */
const o = { utcOffset: "+05:00" };
const blank = () => templateSpec("blank", { locale: "ru", name: "Мой бот", ...o });
const add = (s: BotSpec, kind: StepKind, after = "hello", slot = "button:new") =>
  addStep(s, after, slot, kind, o)!;
const the = <T extends Step["type"]>(s: BotSpec, id: string, type: T) => {
  const step = s.steps[id]!;
  if (step.type !== type) throw new Error(`${id}: ${step.type}`);
  return step as Extract<Step, { type: T }>;
};
const say = (s: BotSpec, id: string, ru: string): BotSpec => ({
  ...s,
  steps: { ...s.steps, [id]: { ...the(s, id, "message"), text: { ru, kk: ru } } },
});
const sent = (chat: ReturnType<typeof simChat>) => chat.outbox.sent.map((m) => m.text);

describe("несколько веток", () => {
  it("на каждый вариант ответа своя ветка, и клиенты идут по своим", async () => {
    const q = add(blank(), "choice");
    const c = add(q.spec, "choose", q.last, q.lastSlot);
    const step = the(c.spec, c.id, "choose");
    expect(step.cases.length).toBeGreaterThan(1);
    const s = say(say(c.spec, step.cases[0]!.go, "Путь один"), step.cases[1]!.go, "Путь два");
    expect(hardIssues(s)).toEqual([]);
    const walk = async (n: number) => {
      const chat = simChat(s, {});
      await chat.command("start");
      await chat.pressData(`g:${q.id}`);
      await chat.press(the(s, q.id, "ask").choices![n]!.text.ru!);
      return sent(chat);
    };
    expect(await walk(0)).toContain("Путь один");
    expect(await walk(1)).toContain("Путь два");
    expect(await walk(1)).not.toContain("Путь один");
  });

  it("два условия вместе и любое из двух — разные пути", async () => {
    const n = add(blank(), "number");
    const c = add(n.spec, "choose", n.last, n.lastSlot);
    const as = the(c.spec, n.id, "ask").saveAs;
    let s = setRule(c.spec, c.id, 0, 0, { var: as, op: "gte", value: "18" })!;
    s = addRule(s, c.id, 0)!;
    s = setRule(s, c.id, 0, 1, { var: as, op: "lte", value: "30" })!;
    s = say(s, the(s, c.id, "choose").cases[0]!.go, "Подходит");
    expect(hardIssues(s)).toEqual([]);
    const fits = async (spec: BotSpec, age: string) => {
      const chat = simChat(spec, {});
      await chat.command("start");
      await chat.pressData(`g:${n.id}`);
      await chat.send(age);
      return sent(chat).includes("Подходит");
    };
    expect([await fits(s, "20"), await fits(s, "40")]).toEqual([true, false]);
    const any = setCaseMode(s, c.id, 0, "any")!;
    expect(await fits(any, "40")).toBe(true);
    const one = removeRule(s, c.id, 0, 1)!;
    expect(await fits(one, "40")).toBe(true);
    expect(removeRule(one, c.id, 0, 0)).toBeNull();
  });

  it("ветку добавляют, двигают и убирают вместе с её сообщением", () => {
    const q = add(blank(), "number");
    const c = add(q.spec, "choose", q.last, q.lastSlot);
    const more = addCase(c.spec, c.id)!;
    const [first, second] = the(more, c.id, "choose").cases.map((x) => x.go);
    expect(hardIssues(more)).toEqual([]);
    const moved = moveCase(more, c.id, 1, -1)!;
    expect(the(moved, c.id, "choose").cases.map((x) => x.go)).toEqual([second, first]);
    expect(moveCase(moved, c.id, 0, -1)).toBeNull();
    const less = removeCase(more, c.id, 1)!;
    expect(less.steps).not.toHaveProperty(second!);
    expect(removeCase(less, c.id, 0)).toBeNull();
    let full = more;
    for (let i = 0; i < 20; i++) full = addCase(full, c.id) ?? full;
    expect(the(full, c.id, "choose").cases).toHaveLength(10);
    expect(hardIssues(full)).toEqual([]);
  });

  it("развилка «да/нет» становится веткой, условие и пути те же", () => {
    const q = add(blank(), "number");
    const b = add(q.spec, "branch", q.last, q.lastSlot);
    const was = the(b.spec, b.id, "branch");
    const s = branchToCases(b.spec, b.id)!;
    expect(the(s, b.id, "choose")).toEqual({
      type: "choose",
      cases: [{ mode: "all", if: [was.if], go: was.then }],
      else: was.else,
    });
    expect(hardIssues(s)).toEqual([]);
  });

  it("ветка по времени: днём и вечером бот отвечает по-разному", async () => {
    const c = add(blank(), "by_time");
    const s = say(c.spec, the(c.spec, c.id, "choose").else, "Закрыто");
    const closed = async (iso: string) => {
      const chat = simChat(s, { now: () => new Date(iso), utcOffset: "+05:00" });
      await chat.command("start");
      await chat.pressData(`g:${c.id}`);
      return sent(chat).includes("Закрыто");
    };
    expect(await closed("2026-12-28T07:00:00Z")).toBe(false);
    expect(await closed("2026-12-28T15:00:00Z")).toBe(true);
    const days = setRule(s, c.id, 0, 0, { var: "now.day", op: "lte", value: "5" })!;
    expect(the(days, c.id, "choose").cases[0]!.if[0]).toEqual({
      var: "now",
      field: "day",
      op: "lte",
      value: 5,
    });
    const names = caseVars(days, c.id).map((v) => v.name);
    expect(names).toEqual(expect.arrayContaining(["now.clock", "now.day"]));
  });
});

describe("случайная ветка", () => {
  it("доли решают, куда пойдёт клиент", async () => {
    const r = add(blank(), "random");
    const [a, b] = the(r.spec, r.id, "random").options.map((x) => x.go);
    let s = say(say(r.spec, a!, "Первый"), b!, "Второй");
    s = setShare(s, r.id, 0, 90)!;
    s = setShare(s, r.id, 1, 10)!;
    const at = async (random: number) => {
      const chat = simChat(s, { random: () => random });
      await chat.command("start");
      await chat.pressData(`g:${r.id}`);
      return sent(chat).includes("Второй");
    };
    expect([await at(0.85), await at(0.95)]).toEqual([false, true]);
    expect(percents([90, 10, 20])).toEqual([75, 8, 17]);
    expect(setShare(s, r.id, 0, 0)).toBeNull();
    const more = addOption(s, r.id)!;
    expect(hardIssues(more)).toEqual([]);
    expect(the(removeOption(more, r.id, 0)!, r.id, "random").options).toHaveLength(2);
    expect(removeOption(s, r.id, 0)).toBeNull();
  });
});

describe("метки и счётчики", () => {
  it("метку поставили в одном шаге, другой по ней ведёт иначе", async () => {
    const g = add(blank(), "tag");
    const tag = Object.keys(g.spec.tags!)[0]!;
    const b = add(g.spec, "branch");
    let s: BotSpec = {
      ...b.spec,
      steps: {
        ...b.spec.steps,
        [b.id]: { ...the(b.spec, b.id, "branch"), if: { var: "tags", field: tag, op: "set" } },
      },
    };
    s = say(s, the(s, b.id, "branch").then, "Вы свой");
    expect(conditionVars(s, b.id).map((v) => v.name)).toContain(`tags.${tag}`);
    expect(hardIssues(s)).toEqual([]);
    const chat = simChat(s, {});
    await chat.command("start");
    await chat.pressData(`g:${b.id}`);
    expect(sent(chat)).not.toContain("Вы свой");
    await chat.command("start");
    await chat.pressData(`g:${g.id}`);
    await chat.command("start");
    await chat.pressData(`g:${b.id}`);
    expect(sent(chat)).toContain("Вы свой");
    expect(nameUsers(s, "tags", tag).sort()).toEqual([g.id, b.id].sort());
    expect(removeName(s, "tags", tag)).toBeNull();
  });

  it("имена не повторяются, ненужное имя убирают", () => {
    const a = addName(blank(), "tags", " Купил ")!;
    expect(a.spec.tags).toEqual({ [a.key]: "Купил" });
    expect(addName(a.spec, "tags", "купил")).toBeNull();
    expect(addName(a.spec, "tags", "  ")).toBeNull();
    expect(rename(a.spec, "tags", a.key, "Оплатил")!.tags).toEqual({ [a.key]: "Оплатил" });
    expect(removeName(a.spec, "tags", a.key)).not.toHaveProperty("tags");
    const g = add(a.spec, "tag");
    const more = addName(g.spec, "tags", "Был у нас")!;
    const s = setTag(more.spec, g.id, more.key, "remove")!;
    expect(the(s, g.id, "tag")).toMatchObject({ add: [a.key], remove: [more.key] });
    expect(the(setTag(s, g.id, a.key, null)!, g.id, "tag")).not.toHaveProperty("add");
  });

  it("счётчик складывает, вычитает и считает формулой", async () => {
    const n = add(blank(), "number");
    const c = add(n.spec, "calc", n.last, n.lastSlot);
    const key = the(c.spec, c.id, "calc").set;
    expect(readSum(c.spec.steps[c.id])).toEqual({ how: "plus", by: "1" });
    const as = the(c.spec, n.id, "ask").saveAs;
    const plus = setSum(c.spec, c.id, { by: `{${as}}` })!;
    const m = add(plus, "message", c.last, c.lastSlot);
    const total = async (spec: BotSpec) => {
      const s = say(spec, m.id, `Итого {calc.${key}}`);
      expect(hardIssues(s)).toEqual([]);
      const chat = simChat(s, {});
      for (const x of ["2", "5"]) {
        await chat.command("start");
        await chat.pressData(`g:${n.id}`);
        await chat.send(x);
      }
      return sent(chat).filter((x) => x.startsWith("Итого"));
    };
    expect(varsBefore(m.spec, m.id).map((v) => v.ref)).toContain(`calc.${key}`);
    expect(await total(m.spec)).toEqual(["Итого 2", "Итого 7"]);
    expect(await total(setSum(m.spec, c.id, { how: "minus" })!)).toEqual(["Итого -2", "Итого -7"]);
    expect(await total(setSum(m.spec, c.id, { how: "is" })!)).toEqual(["Итого 2", "Итого 5"]);
    const formula = setSum(m.spec, c.id, { how: "formula" })!;
    const twice = setSum(formula, c.id, { by: `({${as}} + 1) * 2` })!;
    expect(readSum(twice.steps[c.id])!.how).toBe("formula");
    expect(await total(twice)).toEqual(["Итого 6", "Итого 12"]);
    expect(setSum(twice, c.id, { by: "2 +" })).toBeNull();
    expect(removeName(m.spec, "counters", key)).toBeNull();
  });
});

describe("клиент замолчал", () => {
  it("напоминание приходит один раз и только тому, кто не ответил", async () => {
    const q = add(blank(), "ask");
    const s0 = setNudge(q.spec, q.id, 60)!;
    const { run } = the(s0, q.id, "ask").nudge!;
    const s = say(s0, run, "Вы ещё здесь?");
    expect(hardIssues(s)).toEqual([]);
    const talk = async (answers: boolean) => {
      let at = new Date("2026-12-28T07:00:00Z");
      const chat = simChat(s, { now: () => at });
      await chat.command("start");
      await chat.pressData(`g:${q.id}`);
      if (answers) await chat.send("Да");
      for (const hours of [2, 30]) {
        at = new Date(Date.parse("2026-12-28T07:00:00Z") + hours * 3_600_000);
        await chat.runJobs();
      }
      return sent(chat).filter((x) => x === "Вы ещё здесь?").length;
    };
    expect([await talk(false), await talk(true)]).toEqual([1, 0]);
    expect(the(setNudge(s, q.id, 1440)!, q.id, "ask").nudge).toEqual({ minutes: 1440, run });
    const off = setNudge(s, q.id, null)!;
    expect(off.steps).not.toHaveProperty(run);
    expect(setNudge(s, q.id, 0)).toBeNull();
    expect(setNudge(s, "human", 60)).toBeNull();
  });
});

describe("повтор по расписанию", () => {
  it("каждую неделю в свой день и час, а потом столько раз, сколько сказал владелец", async () => {
    const r = add(blank(), "repeat");
    let s = setRepeat(r.spec, r.id, { time: "09:30", weekday: 5, times: 2 })!;
    s = say(s, the(s, r.id, "schedule").run, "Новости");
    expect(hardIssues(s)).toEqual([]);
    let at = new Date("2026-12-28T07:00:00Z"); // понедельник
    const chat = simChat(s, { now: () => at, utcOffset: "+05:00" });
    await chat.command("start");
    await chat.pressData(`g:${r.id}`);
    const news = () => sent(chat).filter((x) => x === "Новости").length;
    const go = async (iso: string) => {
      at = new Date(iso);
      await chat.runJobs();
      return news();
    };
    expect(await go("2027-01-01T04:29:00Z")).toBe(0);
    expect(await go("2027-01-01T04:31:00Z")).toBe(1);
    expect(await go("2027-01-08T04:31:00Z")).toBe(2);
    expect(await go("2027-01-15T04:31:00Z")).toBe(2);
  });

  it("повтор снимают и ставят, час и число раз проверяются", () => {
    const r = add(blank(), "repeat");
    const once = setRepeat(r.spec, r.id, { repeat: null })!;
    expect(the(once, r.id, "schedule")).toMatchObject({ offsetMinutes: 1440, time: "10:00" });
    expect(the(once, r.id, "schedule")).not.toHaveProperty("weekday");
    expect(hardIssues(once)).toEqual([]);
    const daily = setRepeat(once, r.id, { repeat: "day", time: null })!;
    expect(the(daily, r.id, "schedule")).toMatchObject({ offsetMinutes: 0, time: "10:00" });
    expect(setRepeat(daily, r.id, { times: 0 })).toBeNull();
    expect(setRepeat(daily, r.id, { time: "25:00" })).toBeNull();
  });
});

describe("слова клиента, «не понял» и ссылки", () => {
  it("бот отвечает на слово с опечаткой, а непонятое ловит своим ответом", async () => {
    const w = addWords(blank(), "цена, сколько стоит", null)!;
    let s = say(w.spec, w.go, "Цена 5000");
    s = setFallback(s, true)!;
    s = say(s, s.fallback!, "Не понял вас");
    expect(hardIssues(s)).toEqual([]);
    const chat = simChat(s, {});
    await chat.command("start");
    await chat.send("Скока стоит?");
    await chat.send("ценна");
    await chat.send("абракадабра");
    expect(sent(chat).slice(-2)).toEqual(["Цена 5000", "Не понял вас"]);
    expect(splitPhrases(" цена,\n цена; прайс ,")).toEqual(["цена", "прайс"]);
    expect(addWords(s, " , ", null)).toBeNull();
    expect(setWords(s, 0, { phrases: "прайс" })!.words![0]!.any).toEqual(["прайс"]);
    const off = setFallback(removeWords(s, 0)!, null)!;
    expect(off).not.toHaveProperty("words");
    expect(off).not.toHaveProperty("fallback");
    expect(Object.keys(off.steps)).toEqual(Object.keys(blank().steps));
  });

  it("ссылка начинает со своего шага и ставит метку", async () => {
    const m = add(blank(), "message");
    const tag = addName(say(m.spec, m.id, "Привет из Instagram"), "tags", "Instagram")!;
    let s = addLink(tag.spec, "insta")!;
    s = putLink(s, "insta", { code: "insta", go: m.id, tag: tag.key })!;
    expect(hardIssues(s)).toEqual([]);
    const chat = simChat(s, {});
    await chat.command("start", "insta");
    expect(sent(chat)[0]).toBe("Привет из Instagram");
    for (const code of ["r_12", "g", "привет", "", "insta"])
      expect(addLink(s, code), code).toBeNull();
    expect(putLink(s, "insta", { code: "ads", go: m.id })!.links).toEqual({ ads: { go: m.id } });
    expect(removeName(s, "tags", tag.key)).toBeNull();
    expect(removeLink(s, "insta")).not.toHaveProperty("links");
  });

  it("удалили шаг — слова и ссылки ведут дальше, а не в пустоту", () => {
    const m = add(blank(), "message");
    const s = addWords(addLink(m.spec, "ads")!, "цена", m.id)!.spec;
    const linked = putLink(s, "ads", { code: "ads", go: m.id })!;
    const gone = removeStep(linked, m.id)!;
    expect(hardIssues(gone)).toEqual([]);
    expect(JSON.stringify(gone)).not.toContain(`"${m.id}"`);
  });

  it("сохранение переносит всё новое на сервер", () => {
    const base = blank();
    const g = add(add(base, "tag").spec, "calc");
    const s = setFallback(addWords(addLink(g.spec, "ads")!, "цена", null)!.spec, true)!;
    expect(applyPatch(base, diffSpec(base, s))).toEqual(s);
    expect(applyPatch(s, diffSpec(s, base))).toEqual(base);
  });
});
