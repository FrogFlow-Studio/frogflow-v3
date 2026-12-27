import { describe, expect, it } from "vitest";
import { checkSpec } from "@/core/builder/check";
import type { BotSpec } from "@/core/builder/spec";
import { runFormula } from "@/core/builder/spec/formula";
import { said } from "@/core/builder/engine/words";
import { MemoryStore, simChat } from "./sim";

const t = (ru: string) => ({ ru });
const say = (ru: string, next?: string) =>
  next ? { type: "message", text: t(ru), next } : { type: "end", text: t(ru) };

function bot(steps: Record<string, unknown>, more: Record<string, unknown> = {}): BotSpec {
  const r = checkSpec({
    specVersion: 1,
    bot: { name: "Тест", languages: ["ru"], defaultLanguage: "ru" },
    start: Object.keys(steps)[0],
    steps,
    ...more,
  });
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.spec;
}
const codes = (steps: Record<string, unknown>, more: Record<string, unknown> = {}) => {
  const r = checkSpec({
    specVersion: 1,
    bot: { name: "Тест", languages: ["ru"], defaultLanguage: "ru" },
    start: Object.keys(steps)[0],
    steps,
    ...more,
  });
  return r.ok ? [] : r.issues.map((i) => i.code);
};
const texts = (list: Array<{ text: string }>) => list.map((m) => m.text);

/** Часы, которые тест переводит сам. Пояс +05:00. */
function clock(iso: string) {
  let at = new Date(iso);
  return {
    now: () => at,
    add: (minutes: number) => (at = new Date(at.getTime() + minutes * 60_000)),
    set: (x: string) => (at = new Date(x)),
  };
}

describe("несколько условий и веток", () => {
  const spec = bot({
    age: { type: "ask", text: t("Возраст?"), input: "number", saveAs: "age", next: "city" },
    city: {
      type: "ask",
      text: t("Город?"),
      input: "choice",
      choices: [
        { value: "ala", text: t("Алматы") },
        { value: "ast", text: t("Астана") },
      ],
      saveAs: "city",
      next: "fork",
    },
    fork: {
      type: "choose",
      cases: [
        {
          mode: "all",
          if: [
            { var: "age", op: "gte", value: 18 },
            { var: "city", op: "eq", value: "ala" },
          ],
          go: "both",
        },
        {
          mode: "any",
          if: [
            { var: "age", op: "gte", value: 60 },
            { var: "city", op: "eq", value: "ala" },
          ],
          go: "one",
        },
      ],
      else: "none",
    },
    both: say("Взрослый из Алматы"),
    one: say("Одно из двух"),
    none: say("Ни одного"),
  });
  it.each([
    ["20", "Алматы", "Взрослый из Алматы"],
    ["10", "Алматы", "Одно из двух"],
    ["70", "Астана", "Одно из двух"],
    ["20", "Астана", "Ни одного"],
  ])("%s лет, %s: %s", async (age, city, answer) => {
    const chat = simChat(spec);
    await chat.command("start");
    await chat.send(age);
    expect(texts(await chat.press(city))).toEqual([answer]);
  });

  it("столбец выбранной строки, слово внутри ответа и дата", async () => {
    const s = bot(
      {
        pick: {
          type: "pick",
          text: t("Что?"),
          from: "goods",
          label: "name",
          saveAs: "item",
          next: "say",
        },
        say: { type: "ask", text: t("Пожелание?"), input: "text", saveAs: "wish", next: "day" },
        day: { type: "ask", text: t("Когда?"), input: "date", saveAs: "day", next: "fork" },
        fork: {
          type: "choose",
          cases: [
            {
              mode: "all",
              if: [
                { var: "item", field: "price", op: "gt", value: 1000 },
                { var: "wish", op: "has", value: "Срочно" },
                { var: "day", op: "lte", value: "2026-12-31" },
              ],
              go: "yes",
            },
          ],
          else: "no",
        },
        yes: say("Дорого и срочно"),
        no: say("Обычный"),
      },
      {
        tables: {
          goods: {
            label: t("Товары"),
            fields: {
              name: { type: "text", label: t("Имя") },
              price: { type: "money", label: t("Цена") },
            },
            rows: [{ name: "Торт", price: 5000 }],
          },
        },
      },
    );
    const run = async (wish: string, day: string) => {
      const chat = simChat(s);
      await chat.command("start");
      await chat.pressFirst();
      await chat.send(wish);
      return texts(await chat.send(day));
    };
    expect(await run("мне срочно!", "30.12.2026")).toEqual(["Дорого и срочно"]);
    expect(await run("мне срочно!", "02.01.2027")).toEqual(["Обычный"]);
    expect(await run("не спешу", "30.12.2026")).toEqual(["Обычный"]);
  });

  it("по времени и дню недели владельца", async () => {
    const s = bot({
      fork: {
        type: "choose",
        cases: [
          {
            mode: "all",
            if: [
              { var: "now", field: "clock", op: "gte", value: 900 },
              { var: "now", field: "clock", op: "lt", value: 1800 },
              { var: "now", field: "day", op: "lte", value: 5 },
            ],
            go: "open",
          },
        ],
        else: "closed",
      },
      open: say("Открыто"),
      closed: say("Закрыто"),
    });
    const at = async (iso: string) => {
      const chat = simChat(s, { now: () => new Date(iso), utcOffset: "+05:00" });
      return texts(await chat.command("start"));
    };
    // 25.12.2026 — пятница, 26-е — суббота; 04:00 UTC это 09:00 в Алматы.
    expect(await at("2026-12-25T04:00:00Z")).toEqual(["Открыто"]);
    expect(await at("2026-12-25T13:00:00Z")).toEqual(["Закрыто"]);
    expect(await at("2026-12-26T05:00:00Z")).toEqual(["Закрыто"]);
  });
});

describe("метки и счётчики", () => {
  const spec = bot(
    {
      menu: {
        type: "message",
        text: t("Баллы: {calc.score}"),
        buttons: [
          { text: t("Стать VIP"), go: "vip" },
          { text: t("Ещё балл"), go: "plus" },
          { text: t("Кто я"), go: "fork" },
          { text: t("Уйти"), go: "leave" },
        ],
      },
      vip: { type: "tag", add: ["vip"], next: "menu" },
      leave: { type: "tag", remove: ["vip"], next: "menu" },
      plus: { type: "calc", set: "score", expr: "{calc.score} + 10 / 4", next: "menu" },
      fork: {
        type: "choose",
        cases: [
          { mode: "all", if: [{ var: "tags", field: "vip", op: "set" }], go: "yes" },
          { mode: "all", if: [{ var: "calc", field: "score", op: "eq", value: 0 }], go: "zero" },
        ],
        else: "no",
      },
      yes: say("Вы VIP"),
      zero: say("Пока ноль"),
      no: say("Обычный"),
    },
    { tags: { vip: "VIP" }, counters: { score: "Баллы" } },
  );
  it("два клиента с разными метками идут разными путями, /start метку и счётчик не стирает", async () => {
    const store = new MemoryStore();
    const a = simChat(spec, { store, chatId: "1" });
    const b = simChat(spec, { store, chatId: "2" });
    expect(texts(await a.command("start"))).toEqual(["Баллы: 0"]);
    await b.command("start");
    await a.press("Стать VIP");
    expect(texts(await a.press("Ещё балл"))).toEqual(["Баллы: 2.5"]);
    expect(texts(await a.press("Ещё балл"))).toEqual(["Баллы: 5"]);
    expect(texts(await a.press("Кто я"))).toEqual(["Вы VIP"]);
    expect(texts(await b.press("Кто я"))).toEqual(["Пока ноль"]);
    expect(texts(await a.command("start"))).toEqual(["Баллы: 5"]);
    await a.press("Уйти");
    expect(texts(await a.press("Кто я"))).toEqual(["Обычный"]);
  });

  it("счёт: порядок действий, скобки, ответы клиента; ошибка вместо чужого кода", () => {
    const vars = { n: 3, item: { price: "1 500" }, word: "нет" };
    expect(runFormula("2 + 3 * 4", vars)).toBe(14);
    expect(runFormula("(2 + 3) * -{n}", vars)).toBe(-15);
    expect(runFormula("{item.price} * {n} * 0,9", vars)).toBe(4050);
    expect(runFormula("{word} + {nothing} + 1", vars)).toBe(1);
    expect(runFormula("5 / 0", vars)).toBe(0);
    for (const bad of ["2 +", "alert(1)", "{n", "1 2", "", "()"])
      expect(runFormula(bad, vars), bad).toBeNull();
  });

  it("неизвестная метка, счётчик и непонятная формула не проходят проверку", () => {
    const end = { end: { type: "end" } };
    expect(codes({ a: { type: "tag", add: ["x"], next: "end" }, ...end })).toContain("unknown_tag");
    expect(codes({ a: { type: "calc", set: "x", expr: "1", next: "end" }, ...end })).toContain(
      "unknown_counter",
    );
    expect(
      codes(
        { a: { type: "calc", set: "x", expr: "1 +", next: "end" }, ...end },
        { counters: { x: "X" } },
      ),
    ).toContain("bad_formula");
  });
});

describe("слова клиента", () => {
  const steps = {
    menu: { type: "message", text: t("Меню"), buttons: [{ text: t("Имя"), go: "name" }] },
    name: { type: "ask", text: t("Как вас зовут?"), input: "text", saveAs: "name", next: "age" },
    age: { type: "ask", text: t("Возраст?"), input: "number", saveAs: "age", next: "bye" },
    bye: say("Пока, {name}"),
    price: say("От 5000"),
    huh: say("Не понял, нажмите кнопку"),
  };
  const more = {
    words: [{ any: ["цена", "сколько стоит"], go: "price" }],
    fallback: "huh",
  };
  it("узнаёт слово, фразу и опечатку, но не похожее слово", () => {
    const yes = ["Цена", "какая цена?", "цына", "сколько стоит торт", "сколко стоет"];
    for (const x of yes) expect(said(x, ["цена", "сколько стоит"]), x).toBe(true);
    for (const x of ["сцена", "сколько вас", "", "стоит ли сколько-то ждать"])
      expect(said(x, ["цена", "сколько стоит"]), x).toBe(false);
  });
  it("отвечает на слово и возвращается к вопросу; не понял — свой ответ", async () => {
    const chat = simChat(bot(steps, more));
    await chat.command("start");
    expect(texts(await chat.send("какая цена?"))).toEqual(["От 5000"]);
    expect(texts(await chat.send("абракадабра"))).toEqual(["Не понял, нажмите кнопку"]);
    await chat.press("Имя");
    // Ответ на текстовый вопрос важнее слов: клиента и правда могут звать как угодно.
    expect(texts(await chat.send("Цена"))).toEqual(["Возраст?"]);
    expect(texts(await chat.send("а сколько стоит?"))).toEqual(["От 5000"]);
    expect(texts(await chat.send("20"))).toEqual(["Пока, Цена"]);
    // Разговор окончен: непонятное получает свой ответ, а не начало заново.
    expect(texts(await chat.send("ыыы"))).toEqual(["Не понял, нажмите кнопку"]);
  });
  it("новый клиент без /start всё равно видит начало", async () => {
    const chat = simChat(bot(steps, more));
    expect(texts(await chat.send("здравствуйте"))).toEqual(["Меню"]);
  });
  it("бот без слов и своего ответа работает как раньше", async () => {
    const { price: _p, huh: _h, ...rest } = steps;
    const chat = simChat(bot(rest));
    await chat.command("start");
    expect(texts(await chat.send("цена"))).toEqual(["Пожалуйста, выберите вариант кнопкой ниже."]);
  });
});

it("случайная ветка держит доли", async () => {
  const spec = bot({
    dice: {
      type: "random",
      options: [
        { share: 80, go: "often" },
        { share: 20, go: "rare" },
      ],
    },
    often: say("Часто"),
    rare: say("Редко"),
  });
  const at = async (x: number) =>
    texts(await simChat(spec, { random: () => x }).command("start"))[0];
  expect(await at(0)).toBe("Часто");
  expect(await at(0.79)).toBe("Часто");
  expect(await at(0.8)).toBe("Редко");
  expect(await at(0.999)).toBe("Редко");
});

describe("клиент замолчал", () => {
  const spec = bot({
    name: {
      type: "ask",
      text: t("Как вас зовут?"),
      input: "text",
      saveAs: "name",
      next: "bye",
      nudge: { minutes: 30, run: "ping" },
    },
    ping: say("Вы ещё здесь?"),
    bye: say("Привет, {name}"),
  });
  it("напоминает один раз и ждёт ответа на тот же вопрос", async () => {
    const c = clock("2026-12-26T05:00:00Z");
    const chat = simChat(spec, { now: c.now });
    await chat.command("start");
    c.add(29);
    expect(await chat.runJobs()).toEqual([]);
    c.add(2);
    expect(texts(await chat.runJobs())).toEqual(["Вы ещё здесь?"]);
    c.add(600);
    expect(await chat.runJobs()).toEqual([]);
    expect(texts(await chat.send("Аня"))).toEqual(["Привет, Аня"]);
  });
  it("ответил — напоминания нет; повторил вопрос — срок заново", async () => {
    const c = clock("2026-12-26T05:00:00Z");
    const chat = simChat(spec, { now: c.now });
    await chat.command("start");
    c.add(20);
    await chat.command("start");
    c.add(20);
    expect(await chat.runJobs()).toEqual([]);
    await chat.send("Аня");
    c.add(600);
    expect(await chat.runJobs()).toEqual([]);
    expect(chat.store.jobs.size).toBe(0);
  });
  it("пока отвечает человек, бот не напоминает", async () => {
    const c = clock("2026-12-26T05:00:00Z");
    const chat = simChat(spec, { now: c.now });
    await chat.command("start");
    await chat.event({ kind: "seller_reply" });
    c.add(60);
    expect(await chat.runJobs()).toEqual([]);
  });
});

describe("повтор по расписанию", () => {
  const spec = bot({
    menu: {
      type: "message",
      text: t("Меню"),
      buttons: [
        { text: t("Подписаться"), go: "every" },
        { text: t("Хватит"), go: "stop" },
      ],
    },
    every: {
      type: "schedule",
      at: "now",
      time: "10:00",
      weekday: 1,
      repeat: "week",
      times: 3,
      run: "news",
      next: "ok",
    },
    stop: { type: "unschedule", key: "every", next: "ok" },
    ok: say("Хорошо"),
    news: say("Новости недели"),
  });
  it("по понедельникам в 10:00, три раза и всё", async () => {
    const c = clock("2026-12-26T05:00:00Z"); // суббота 10:00 в Алматы
    const chat = simChat(spec, { now: c.now, utcOffset: "+05:00" });
    await chat.command("start");
    await chat.press("Подписаться");
    expect([...chat.store.jobs.values()].map((j) => j.at)).toEqual(["2026-12-28T05:00:00.000Z"]);
    for (const day of ["2026-12-28", "2027-01-04", "2027-01-11"]) {
      c.set(`${day}T05:00:30Z`);
      expect(texts(await chat.runJobs()), day).toEqual(["Новости недели"]);
      expect(await chat.runJobs(), day).toEqual([]);
    }
    c.set("2027-01-18T05:00:30Z");
    expect(await chat.runJobs()).toEqual([]);
  });
  it("проспали две недели — одно сообщение, а не три; отмена снимает повтор", async () => {
    const c = clock("2026-12-26T05:00:00Z");
    const chat = simChat(spec, { now: c.now, utcOffset: "+05:00" });
    await chat.command("start");
    await chat.press("Подписаться");
    c.set("2027-01-06T05:00:00Z");
    expect(await chat.runJobs()).toHaveLength(1);
    expect([...chat.store.jobs.values()].map((j) => j.at)).toEqual(["2027-01-11T05:00:00.000Z"]);
    await chat.command("start");
    await chat.press("Хватит");
    c.set("2027-03-01T05:00:00Z");
    expect(await chat.runJobs()).toEqual([]);
  });
});

describe("общий кусок", () => {
  const spec = bot({
    menu: {
      type: "message",
      text: t("Меню"),
      buttons: [
        { text: t("Заявка"), go: "a" },
        { text: t("Вопрос"), go: "b" },
      ],
    },
    a: { type: "call", run: "who", next: "adone" },
    b: { type: "call", run: "who", next: "bdone" },
    who: { type: "ask", text: t("Имя?"), input: "text", saveAs: "name", next: "tel" },
    tel: { type: "ask", text: t("Телефон?"), input: "phone", saveAs: "tel", next: "back" },
    back: { type: "end" },
    adone: say("Заявка от {name}"),
    bdone: say("Вопрос от {name}"),
  });
  it("возвращается туда, откуда позвали", async () => {
    const chat = simChat(spec);
    for (const [button, answer] of [
      ["Заявка", "Заявка от Аня"],
      ["Вопрос", "Вопрос от Аня"],
    ] as const) {
      await chat.command("start");
      await chat.press(button);
      await chat.send("Аня");
      expect(texts(await chat.send("+77010000000"))).toEqual([answer]);
    }
  });
  it("бросил кусок на середине и начал заново — старый возврат забыт", async () => {
    const chat = simChat(spec);
    await chat.command("start");
    await chat.press("Заявка");
    await chat.command("start");
    await chat.press("Вопрос");
    await chat.send("Аня");
    expect(texts(await chat.send("+77010000000"))).toEqual(["Вопрос от Аня"]);
  });
});

describe("ссылки с разным началом", () => {
  const spec = bot(
    { menu: say("Меню"), sale: say("Скидка") },
    { tags: { insta: "Из Instagram" }, links: { sale_10: { go: "sale", tag: "insta" } } },
  );
  it("ведёт в свой шаг, ставит метку и помнит первый источник", async () => {
    const chat = simChat(spec);
    expect(texts(await chat.command("start", "sale_10"))).toEqual(["Скидка"]);
    const conv = await chat.store.getConversation("1001");
    expect(conv?.vars.tags).toEqual({ insta: true });
    expect(conv?.vars._src).toBe("sale_10");
    expect(texts(await chat.command("start"))).toEqual(["Меню"]);
    expect(texts(await chat.command("start", "old_link"))).toEqual(["Меню"]);
    expect((await chat.store.getConversation("1001"))?.vars._src).toBe("sale_10");
  });
  it("код друга занять нельзя, шаг и метка должны быть", () => {
    const s = { menu: say("Меню") };
    expect(codes(s, { links: { r_15: { go: "menu" } } })).toContain("link_reserved");
    expect(codes(s, { links: { x: { go: "nope" } } })).toContain("unknown_step");
    expect(codes(s, { links: { x: { go: "menu", tag: "nope" } } })).toContain("unknown_tag");
  });
});

describe("замкнутый круг ловится до запуска", () => {
  const set = { var: "user", op: "set" };
  it("круг без остановки", () => {
    expect(codes({ a: say("Раз", "b"), b: say("Два", "a") })).toContain("endless_loop");
    expect(
      codes({
        a: { type: "branch", if: set, then: "b", else: "c" },
        b: say("Два", "a"),
        c: say("Конец"),
      }),
    ).toContain("endless_loop");
  });
  it("круг, где бот ждёт клиента или считает до предела, разрешён", () => {
    expect(
      codes({
        a: { type: "ask", text: t("?"), input: "text", saveAs: "x", next: "b" },
        b: say("Ещё", "a"),
      }),
    ).toEqual([]);
    expect(
      codes(
        {
          a: { type: "calc", set: "n", expr: "{calc.n} + 1", next: "b" },
          b: {
            type: "branch",
            if: { var: "calc", field: "n", op: "gte", value: 3 },
            then: "c",
            else: "a",
          },
          c: say("Конец"),
        },
        { counters: { n: "Счёт" } },
      ),
    ).toEqual([]);
  });
});
