import { describe, expect, it } from "vitest";
import { checkSpec } from "@/core/builder/check";
import { walkScenarios } from "@/core/builder/build/walk";
import { runScenario } from "@/core/builder/build/scenarios";
import type { BotSpec } from "@/core/builder/spec";
import {
  checkText,
  fitsSample,
  parseEmail,
  parseIin,
  parsePeriod,
  parseTime,
  timeSlots,
  type AskStep,
} from "@/core/builder/spec/answers";
import { simChat } from "./sim";

const NOW = "2026-12-26T07:00:00Z";
const now = () => new Date(NOW);
const t = (ru: string) => ({ ru });
const pair = [
  { value: "a", text: t("Стрижка") },
  { value: "b", text: t("Окрашивание") },
  { value: "c", text: t("Укладка") },
];
const make = (steps: Record<string, unknown>, more: Record<string, unknown> = {}) =>
  checkSpec({
    specVersion: 1,
    bot: { name: "Тест", languages: ["ru"], defaultLanguage: "ru" },
    start: Object.keys(steps)[0],
    steps: { ...steps, done: { type: "end", text: t("Итог: {v}") } },
    ...more,
  });
function bot(steps: Record<string, unknown>, more?: Record<string, unknown>): BotSpec {
  const r = make(steps, more);
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.spec;
}
const ask = (input: string, more: Record<string, unknown> = {}) => ({
  type: "ask",
  text: t("Вопрос?"),
  input,
  saveAs: "v",
  next: "done",
  ...more,
});
const one = (input: string, more: Record<string, unknown> = {}) =>
  simChat(bot({ q: ask(input, more) }), { now });
const last = (list: Array<{ text: string }>) => list.at(-1)?.text ?? "";
const labels = (list: Array<{ buttons?: Array<{ text: string }> }>) =>
  (list.at(-1)?.buttons ?? []).map((b) => b.text);

describe("разбор ответов", () => {
  it("почта", () => {
    expect(parseEmail(" Asel@Mail.KZ ")).toBe("asel@mail.kz");
    for (const bad of ["asel", "a@b", "a b@c.kz", "a@@c.kz", "a@c.kz, b@c.kz"])
      expect(parseEmail(bad)).toBeNull();
  });
  it("ИИН с контрольной цифрой и датой", () => {
    expect(parseIin("900101 300017")).toBe("900101300017");
    for (const bad of ["900101300018", "901301300017", "90010130001", "900101900017"])
      expect(parseIin(bad)).toBeNull();
  });
  it("время", () => {
    expect(["9", "9:30", "09.30", "930", "1430"].map(parseTime)).toEqual([
      "09:00",
      "09:30",
      "09:30",
      "09:30",
      "14:30",
    ]);
    expect(["25", "9:75", "утром"].map(parseTime)).toEqual([null, null, null]);
  });
  it("промежуток дат", () => {
    expect(parsePeriod("01.01.2027 - 05.01.2027")).toEqual({
      from: "2027-01-01",
      to: "2027-01-05",
    });
    expect(parsePeriod("с 1.01.2027 по 5.01.2027")).not.toBeNull();
    expect(parsePeriod("05.01.2027 - 01.01.2027")).toBeNull();
  });
  it("образец: 0 цифра, A буква", () => {
    expect(fitsSample("123 abc 02", "000 AAA 00")).toBe(true);
    expect(fitsSample("123ABC02", "000 AAA 00")).toBe(true);
    expect(fitsSample("12 ABC 02", "000 AAA 00")).toBe(false);
    expect(fitsSample("KZ-1", "KZ-0")).toBe(true);
    expect(fitsSample("RU-1", "KZ-0")).toBe(false);
  });
  it("границы называют число, которое нужно", () => {
    const q = (input: string, check: object) => ask(input, { check }) as unknown as AskStep;
    const why = (s: AskStep, x: string) => checkText(s, x, "2026-12-26");
    expect(why(q("text", { min: 3 }), "ок")).toMatchObject({ issue: "tooShort", n: 3 });
    expect(why(q("text", { max: 3 }), "долго")).toMatchObject({ issue: "tooLong", n: 3 });
    expect(why(q("number", { min: 1, max: 9 }), "0")).toMatchObject({ issue: "tooSmall", n: 1 });
    expect(why(q("number", { min: 1, max: 9 }), "10")).toMatchObject({ issue: "tooBig", n: 9 });
    expect(why(q("date", { min: 0 }), "25.12.2026")).toMatchObject({
      issue: "tooEarly",
      n: "26.12.2026",
    });
    expect(why(q("date", { min: 0, max: 7 }), "03.01.2027")).toMatchObject({ issue: "tooLate" });
    expect(why(q("date", { min: 0 }), "26.12.2026")).toEqual({ ok: true, value: "2026-12-26" });
    expect(why(q("time", { min: 9, max: 18 }), "8:30")).toMatchObject({
      issue: "tooEarly",
      n: "09:00",
    });
  });
  it("кнопок со временем не больше, чем примет Telegram", () => {
    const all = timeSlots(ask("time", { check: { min: 0, max: 24 } }) as unknown as AskStep);
    expect(all).toHaveLength(24);
    expect(all.at(-1)).toBe("23:00");
    expect(timeSlots(ask("time") as unknown as AskStep).slice(0, 2)).toEqual(["09:00", "09:30"]);
  });
});

describe("вопросы в чате", () => {
  it("не подошло: бот говорит почему, а со своим текстом ошибки — словами владельца", async () => {
    const chat = one("email");
    await chat.command("start");
    expect(last(await chat.send("нет почты"))).toContain("@");
    expect(last(await chat.send("a@b.kz"))).toBe("Итог: a@b.kz");
    const own = one("number", { check: { min: 18 }, error: t("Нам нужен взрослый гость.") });
    await own.command("start");
    expect(last(await own.send("12"))).toBe("Нам нужен взрослый гость.");
    expect(last(await own.send("18"))).toBe("Итог: 18");
  });

  it("несколько вариантов: галочки ставятся на месте, «Готово» отдаёт выбор", async () => {
    const chat = one("many", { choices: pair });
    expect(labels(await chat.command("start"))).toEqual([
      "Стрижка",
      "Окрашивание",
      "Укладка",
      "Готово",
    ]);
    const marked = await chat.press("Окрашивание");
    expect(marked[0]!.edit).toBeDefined();
    expect(labels(marked)).toEqual(["Стрижка", "✅ Окрашивание", "Укладка", "Готово"]);
    await chat.press("Стрижка");
    await chat.press("✅ Окрашивание");
    await chat.press("Укладка");
    expect(last(await chat.press("Готово"))).toBe("Итог: Стрижка, Укладка");
  });

  it("галочек не больше и не меньше, чем велел владелец", async () => {
    const chat = one("many", { choices: pair, check: { min: 2, max: 2 } });
    await chat.command("start");
    await chat.press("Стрижка");
    expect(last(await chat.press("Готово"))).toContain("2");
    await chat.press("Укладка");
    expect(last(await chat.press("Окрашивание"))).toContain("2");
    expect(last(await chat.press("Готово"))).toBe("Итог: Стрижка, Укладка");
  });

  it("по отмеченному варианту ведёт условие", async () => {
    const chat = simChat(
      bot({
        q: ask("many", { choices: pair, next: "fork" }),
        fork: {
          type: "branch",
          if: { var: "v", field: "b", op: "set" },
          then: "yes",
          else: "done",
        },
        yes: { type: "end", text: t("Краска") },
      }),
      { now },
    );
    await chat.command("start");
    await chat.press("Окрашивание");
    expect(last(await chat.press("Готово"))).toBe("Краска");
  });

  it("оценка кнопками или числом", async () => {
    const chat = one("rating");
    const out = await chat.command("start");
    expect(labels(out)).toEqual(["1 ⭐", "2 ⭐", "3 ⭐", "4 ⭐", "5 ⭐"]);
    expect(out[0]!.buttons!.map((b) => b.join)).toEqual([false, true, true, true, true]);
    expect(last(await chat.send("6"))).toContain("5");
    expect(last(await chat.press("4 ⭐"))).toBe("Итог: 4");
    const ten = one("rating", { scale: 10 });
    expect(labels(await ten.command("start"))).toHaveLength(10);
    expect(last(await ten.send("9"))).toBe("Итог: 9");
  });

  it("календарь: листается на месте, прошлых дней не предлагает", async () => {
    const chat = one("date", { calendar: true, check: { min: 0 } });
    const out = await chat.command("start");
    expect(labels(out)).toContain("Декабрь 2026");
    const days = out[0]!.buttons!.filter((b) => b.data?.startsWith("c:q:d"));
    expect(days.map((b) => b.text)).toEqual(["26", "27", "28", "29", "30", "31"]);
    const next = await chat.press("›");
    expect(next[0]!.edit).toBeDefined();
    expect(labels(next)).toContain("Январь 2027");
    expect(last(await chat.press("15"))).toBe("Итог: 15.01.2027");
  });

  it("дату можно написать словами; клиент видит её по-людски, таблица хранит как раньше", async () => {
    const chat = simChat(
      bot(
        {
          q: ask("date", { next: "s" }),
          s: { type: "save", table: "leads", values: { day: "{v}" }, next: "done" },
        },
        {
          tables: {
            leads: { label: t("Заявки"), fields: { day: { type: "date", label: t("День") } } },
          },
        },
      ),
      { now },
    );
    await chat.command("start");
    expect(last(await chat.send("5.1.2027"))).toBe("Итог: 05.01.2027");
    expect((await chat.store.listRows("leads"))[0]).toMatchObject({ day: "2027-01-05" });
  });

  it("время кнопками", async () => {
    const chat = one("time", { check: { min: 10, max: 12 } });
    expect(labels(await chat.command("start"))).toEqual([
      "10:00",
      "10:30",
      "11:00",
      "11:30",
      "12:00",
    ]);
    expect(last(await chat.press("11:30"))).toBe("Итог: 11:30");
  });

  it("промежуток дат: первый день, потом последний", async () => {
    const chat = simChat(
      bot({
        q: ask("period", { check: { min: 0 } }),
        done: { type: "end", text: t("{v}, ночей {v.days}") },
      } as never),
      { now },
    );
    await chat.command("start");
    const second = await chat.press("28");
    expect(second[0]!.edit).toBeDefined();
    expect(second[0]!.text).toContain("28.12.2026");
    expect(last(await chat.press("31"))).toBe("Итог: 28.12.2026 – 31.12.2026");
  });

  it("голос, видео, файл: принимает своё и просит, когда прислали другое", async () => {
    for (const [input, kind, wrong] of [
      ["voice", "voice", "photo"],
      ["video", "video_note", "document"],
      ["file", "document", null],
    ] as const) {
      const chat = one(input);
      await chat.command("start");
      if (wrong)
        expect(
          last(await chat.event({ kind: "file", file: { id: "x", kind: wrong }, messageId: 4 })),
        ).not.toContain("Итог");
      expect(
        last(await chat.event({ kind: "file", file: { id: "x", kind }, messageId: 5 })),
      ).toContain("Итог");
    }
  });

  it("голосовое уходит продавцу как есть, фото — альбомом", async () => {
    const note = (input: string) =>
      simChat(
        bot({
          q: ask(input, { next: "n" }),
          n: { type: "notify_owner", text: t("Заявка"), photo: "v", next: "done" },
        }),
        { now },
      );
    const voice = note("voice");
    await voice.command("start");
    await voice.event({ kind: "file", file: { id: "x", kind: "voice" }, messageId: 77 });
    expect(voice.outbox.ownerMessages[0]).toMatchObject({ text: "Заявка", forward: 77 });
    const photos = note("photos");
    await photos.command("start");
    const pic = (id: string) =>
      photos.event({ kind: "file", file: { id, kind: "photo", grouped: true } });
    expect(await pic("p1")).toHaveLength(1);
    // Остальные кадры альбома: на каждый отдельно не отвечаем.
    expect(await pic("p2")).toHaveLength(0);
    await photos.press("Готово");
    expect(photos.outbox.ownerMessages[0]).toMatchObject({ photos: ["p1", "p2"] });
  });

  it("столько фото, сколько нужно: лишнего не ждёт", async () => {
    const chat = one("photos", { check: { min: 2, max: 2 } });
    await chat.command("start");
    const pic = (id: string) => chat.event({ kind: "file", file: { id, kind: "photo" } });
    await pic("p1");
    expect(last(await chat.press("Готово"))).toContain("2");
    expect(last(await pic("p2"))).toContain("Итог");
  });
});

const form = (more: Record<string, unknown> = {}) => ({
  hi: { type: "message", text: t("Привет"), buttons: [{ text: t("Анкета"), go: "name" }] },
  name: ask("text", {
    text: t("Как вас зовут?"),
    saveAs: "name",
    back: true,
    next: "phone",
    ...more,
  }),
  phone: ask("phone", {
    text: t("Телефон?"),
    saveAs: "phone",
    back: true,
    skip: true,
    next: "who",
  }),
  who: ask("choice", {
    text: t("Кто вы?"),
    saveAs: "who",
    back: true,
    choices: [
      { value: "kid", text: t("Ребёнок") },
      { value: "adult", text: t("Взрослый") },
    ],
    next: "fork",
  }),
  fork: {
    type: "branch",
    if: { var: "who", op: "eq", value: "kid" },
    then: "parent",
    else: "sure",
  },
  parent: ask("text", { text: t("Имя родителя?"), saveAs: "parent", next: "sure" }),
  sure: { type: "review", text: t("Проверьте ответы"), next: "saved" },
  saved: { type: "end", text: t("Готово, {name}") },
});
const formBot = (more?: Record<string, unknown>) => {
  const { hi, ...rest } = form(more);
  const r = checkSpec({
    specVersion: 1,
    bot: { name: "Тест", languages: ["ru"], defaultLanguage: "ru" },
    start: "hi",
    steps: { hi, ...rest },
  });
  if (!r.ok) throw new Error(JSON.stringify(r.issues));
  return r.spec;
};

describe("анкета", () => {
  it("«Назад» ведёт к прошлому вопросу, с первого — к сообщению с кнопками", async () => {
    const chat = simChat(formBot(), { now });
    await chat.command("start");
    await chat.press("Анкета");
    await chat.send("Асель");
    // Под вопросом о телефоне место занято кнопкой «Поделиться номером»: «Назад» стоит рядом с ней.
    expect(last(await chat.send("← Назад"))).toBe("Как вас зовут?");
    expect(last(await chat.press("← Назад"))).toBe("Привет");
  });

  it("«Пропустить» оставляет ответ пустым", async () => {
    const chat = simChat(formBot(), { now });
    await chat.command("start");
    await chat.press("Анкета");
    const phone = await chat.send("Асель");
    expect(phone[0]!.request?.more).toEqual(["← Назад", "Пропустить"]);
    expect(last(await chat.send("Пропустить"))).toBe("Кто вы?");
    expect((await chat.store.getConversation("1001"))!.vars.phone).toBeNull();
  });

  it("старая кнопка «Назад» под полем ввода не становится ответом", async () => {
    const chat = one("text");
    await chat.command("start");
    expect(last(await chat.send("← Назад"))).toBe("Вопрос?");
  });

  it("итог показывает ответы словами; исправление одного не заставляет отвечать заново", async () => {
    const chat = simChat(formBot(), { now });
    await chat.command("start");
    await chat.press("Анкета");
    await chat.send("Асель");
    await chat.send("Пропустить");
    const sum = last(await chat.press("Взрослый"));
    expect(sum).toBe(
      "Проверьте ответы\n\nКак вас зовут?\nАсель\n\nТелефон?\n—\n\nКто вы?\nВзрослый",
    );
    expect(labels(await chat.press("Изменить"))).toEqual([
      "Как вас зовут?",
      "Телефон?",
      "Кто вы?",
      "← Назад",
    ]);
    expect(last(await chat.press("Как вас зовут?"))).toBe("Как вас зовут?");
    const again = last(await chat.send("Айгерим"));
    expect(again).toContain("Айгерим");
    expect(again).toContain("Взрослый");
    expect(last(await chat.press("Всё верно"))).toBe("Готово, Айгерим");
  });

  it("исправление, которое меняет ветку, спрашивает только новое и убирает лишнее", async () => {
    const chat = simChat(formBot(), { now });
    await chat.command("start");
    await chat.press("Анкета");
    await chat.send("Асель");
    await chat.send("Пропустить");
    await chat.press("Взрослый");
    await chat.press("Изменить");
    await chat.press("Кто вы?");
    expect(last(await chat.press("Ребёнок"))).toBe("Имя родителя?");
    expect(last(await chat.send("Марат"))).toContain("Имя родителя?\nМарат");
    await chat.press("Изменить");
    await chat.press("Кто вы?");
    expect(last(await chat.press("Взрослый"))).not.toContain("Имя родителя");
  });

  it("ушёл из исправления в другое место: старая анкета его не догоняет", async () => {
    const chat = simChat(formBot(), { now });
    await chat.command("start");
    await chat.press("Анкета");
    await chat.send("Асель");
    await chat.send("Пропустить");
    await chat.press("Взрослый");
    await chat.press("Изменить");
    await chat.press("Как вас зовут?");
    await chat.command("start");
    await chat.press("Анкета");
    expect(last(await chat.send("Дана"))).toBe("Телефон?");
  });

  it("известное не спрашивает и после /start, а «Изменить» даёт поправить", async () => {
    const chat = simChat(formBot({ known: true }), { now });
    await chat.command("start");
    await chat.press("Анкета");
    await chat.send("Асель");
    await chat.command("start");
    expect(last(await chat.press("Анкета"))).toBe("Телефон?");
    await chat.send("Пропустить");
    expect(last(await chat.press("Взрослый"))).toContain("Асель");
    await chat.press("Изменить");
    expect(last(await chat.press("Как вас зовут?"))).toBe("Как вас зовут?");
    expect(last(await chat.send("Дана"))).toContain("Дана");
  });

  it("проверочные разговоры проходят анкету сами", async () => {
    const spec = formBot();
    const list = await walkScenarios(spec, NOW);
    expect(list.length).toBeGreaterThan(0);
    for (const s of list) expect((await runScenario(spec, s, NOW)).ok).toBe(true);
    expect(JSON.stringify(list)).toContain("Всё верно");
  });

  it("проверочные разговоры умеют отвечать на вопрос любого вида", async () => {
    for (const input of [
      "email",
      "iin",
      "time",
      "period",
      "rating",
      "file",
      "voice",
      "video",
      "photos",
      "many",
    ]) {
      const spec = bot({
        q: ask(input, input === "many" ? { choices: pair, check: { min: 2 } } : {}),
      });
      const [first] = await walkScenarios(spec, NOW);
      const r = await runScenario(spec, first!, NOW);
      expect([input, r.failure, r.transcript.at(-1)?.startsWith("< Итог")]).toEqual([
        input,
        undefined,
        true,
      ]);
    }
  });
});

describe("анкета на одной странице", () => {
  const page = bot({
    f: { type: "form", text: t("Заполните анкету"), next: "name" },
    name: ask("text", { text: t("Имя?"), saveAs: "name", next: "when" }),
    when: ask("date", { text: t("Когда?"), saveAs: "when", check: { min: 0 }, next: "what" }),
    what: ask("many", { text: t("Что?"), choices: pair, saveAs: "v", next: "pic" }),
    pic: ask("photo", { text: t("Фото?"), saveAs: "pic", next: "done" }),
  });
  const send = (chat: ReturnType<typeof simChat>, answers: object) =>
    chat.event({ kind: "web_app", data: JSON.stringify({ answers }) });

  it("открывает страницу, а ответы со страницы ведут к тому, чего на ней не спросить", async () => {
    const chat = simChat(page, { now });
    const out = await chat.command("start");
    expect(out[0]!.request).toMatchObject({ kind: "web_app", more: ["Ответить в чате"] });
    expect(out[0]!.request!.url).toContain("/form?");
    expect(last(await send(chat, { name: "Асель", when: "2027-01-05", what: ["a", "c"] }))).toBe(
      "Фото?",
    );
    const vars = (await chat.store.getConversation("1001"))!.vars;
    expect(vars).toMatchObject({ name: "Асель", when: "2027-01-05", v: { a: true, c: true } });
  });

  it("негодный ответ со страницы переспрашивает в чате только его", async () => {
    const chat = simChat(page, { now });
    await chat.command("start");
    expect(last(await send(chat, { name: "Асель", when: "2020-01-05", what: ["a"] }))).toBe(
      "Когда?",
    );
    expect(last(await chat.send("05.01.2027"))).toBe("Фото?");
  });

  it("можно ответить и в чате", async () => {
    const chat = simChat(page, { now });
    await chat.command("start");
    expect(last(await chat.send("Ответить в чате"))).toBe("Имя?");
  });

  it("мусор вместо ответов ничего не ломает", async () => {
    const chat = simChat(page, { now });
    await chat.command("start");
    expect(last(await chat.event({ kind: "web_app", data: "{oops" }))).toBe("Имя?");
  });
});

describe("проверка описания", () => {
  const codes = (steps: Record<string, unknown>) => {
    const r = make(steps);
    return r.ok ? [] : r.issues.map((i) => i.code);
  };
  it("находит вопросы, на которые нельзя ответить", () => {
    expect(codes({ q: ask("many") })).toContain("choices_required");
    expect(codes({ q: ask("number", { check: { min: 5, max: 1 } }) })).toContain("check_range");
    expect(codes({ q: ask("many", { choices: pair, check: { min: 4 } }) })).toContain(
      "check_range",
    );
  });
  it("итог без вопросов и страница без вопросов бесполезны", () => {
    const v = ask("text", { next: "done" });
    expect(codes({ r: { type: "review", text: t("Итог"), next: "q" }, q: v })).toContain(
      "review_empty",
    );
    expect(codes({ f: { type: "form", text: t("Анкета"), next: "p" }, p: ask("photo") })).toContain(
      "form_empty",
    );
  });
});
