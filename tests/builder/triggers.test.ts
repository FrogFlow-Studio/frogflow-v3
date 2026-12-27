import { describe, expect, it } from "vitest";
import { checkSpec } from "@/core/builder/check";
import { BotSpec } from "@/core/builder/spec";
import { groupAnswer, helloText } from "@/core/builder/engine/group";
import {
  addEvent,
  addGroupAnswer,
  removeEvent,
  removeGroupAnswer,
  setEvent,
  setGroupAnswer,
  setHumanCheck,
  setJoin,
  setWelcome,
} from "@/core/builder/build/triggers";
import { allVars, varsBefore } from "@/core/builder/build/vars";
import { simChat } from "./sim";

const ru = (text: string) => ({ ru: text });
const bot = (more: Record<string, unknown> = {}, steps: Record<string, unknown> = {}): BotSpec =>
  BotSpec.parse({
    specVersion: 1,
    bot: { name: "Связь", languages: ["ru"], defaultLanguage: "ru" },
    tables: {},
    start: "hi",
    steps: {
      hi: { type: "ask", text: ru("Как вас зовут?"), input: "text", saveAs: "name", next: "ok" },
      ok: { type: "end", text: ru("Привет, {name}") },
      ...steps,
    },
    ...more,
  });
const texts = (m: Array<{ text: string }>) => m.map((x) => x.text);
const signal = (id: string, data = {}, code = "shipped") =>
  ({ kind: "signal", chatId: "1001", code, id, data }) as const;

describe("событие от чужого сервиса", () => {
  const spec = bot(
    { events: [{ code: "shipped", go: "sent", fields: ["track"] }] },
    { sent: { type: "end", text: ru("Заказ в пути: {event.track}") } },
  );

  it("бот пишет клиенту, а его вопрос остаётся на месте", async () => {
    expect(checkSpec(spec)).toMatchObject({ ok: true });
    const chat = simChat(spec);
    await chat.command("start");
    const r = await chat.engine.process(signal("a1", { track: "KZ-7" }));
    expect(r).toMatchObject({ status: "ok", sent: 1 });
    expect(texts(chat.outbox.sent).at(-1)).toBe("Заказ в пути: KZ-7");
    expect(texts(await chat.send("Аня"))).toEqual(["Привет, Аня"]);
  });

  it("то же событие второй раз сообщения не шлёт, даже после /start и сразу дважды", async () => {
    const chat = simChat(spec);
    await chat.command("start");
    const both = await Promise.all([
      chat.engine.process(signal("a1")),
      chat.engine.process(signal("a1")),
    ]);
    expect(both.map((r) => r.status === "ok" && r.sent).sort()).toEqual([0, 1]);
    await chat.command("start");
    expect(await chat.engine.process(signal("a1"))).toMatchObject({ sent: 0 });
    expect(await chat.engine.process(signal("a2"))).toMatchObject({ sent: 1 });
  });

  it("чужой код и незнакомый клиент — ничего не происходит, разговор не заводится", async () => {
    const chat = simChat(spec);
    expect(await chat.engine.process(signal("a1"))).toMatchObject({ sent: 0, known: false });
    expect(await chat.store.getConversation("1001")).toBeNull();
    await chat.command("start");
    expect(await chat.engine.process(signal("a1", {}, "other"))).toMatchObject({ sent: 0 });
  });

  it("код события не повторяется, шаг должен быть", () => {
    const bad = checkSpec(
      bot({
        events: [
          { code: "x", go: "ok" },
          { code: "x", go: "nope" },
        ],
      }),
    );
    expect(bad.ok ? [] : bad.issues.map((i) => i.code)).toEqual(
      expect.arrayContaining(["event_twice", "unknown_step"]),
    );
  });
});

describe("заявка в закрытый канал", () => {
  const spec = bot(
    { join: { go: "ask_rules" } },
    {
      ask_rules: {
        type: "message",
        text: ru("Вы просите пустить вас в «{join.title}». Согласны с правилами?"),
        buttons: [
          { text: ru("Да"), go: "let_in" },
          { text: ru("Нет"), go: "refuse" },
        ],
      },
      let_in: { type: "block", block: "access.approve", next: "in", onFail: "ok" },
      refuse: { type: "block", block: "access.approve", params: { decline: true }, next: "out" },
      in: { type: "end", text: ru("Добро пожаловать") },
      out: { type: "end", text: ru("Тогда в другой раз") },
    },
  );
  const join = { kind: "join", chatId: "1001", channel: "-100500", title: "Клуб" } as const;

  it("бот спрашивает и принимает заявку, второе нажатие второй раз не принимает", async () => {
    expect(checkSpec(spec)).toMatchObject({ ok: true });
    const chat = simChat(spec);
    await chat.engine.process(join);
    expect(texts(chat.outbox.sent)).toEqual([
      "Вы просите пустить вас в «Клуб». Согласны с правилами?",
    ]);
    expect(texts(await chat.press("Да"))).toEqual(["Добро пожаловать"]);
    expect(chat.outbox.approved).toEqual([{ channel: "-100500", userId: "1001", approve: true }]);
    // Заявки больше нет: шаг уходит в запасной путь.
    await chat.press("Да");
    expect(chat.outbox.approved).toHaveLength(1);
  });

  it("отказ тоже доходит до Telegram, а сбой — до владельца", async () => {
    const chat = simChat(spec);
    await chat.engine.process(join);
    chat.outbox.failApprove = true;
    expect(texts(await chat.press("Нет"))).toEqual(["Тогда в другой раз"]);
    expect(chat.outbox.ownerNotes.join()).toContain("Клуб");
  });

  it("заявка переживает /start", async () => {
    const chat = simChat(spec);
    await chat.engine.process(join);
    await chat.command("start");
    await chat.engine.handle({ kind: "callback", chatId: "1001", data: "g:let_in" });
    expect(chat.outbox.approved).toHaveLength(1);
  });
});

describe("проверка подписки на канал", () => {
  const spec = bot(
    {},
    {
      hi: {
        type: "block",
        block: "channel.member",
        params: { channel: "@frog_news" },
        next: "in",
        onFail: "out",
      },
      ok: { type: "end" },
      in: { type: "end", text: ru("Вот подарок") },
      out: { type: "end", text: ru("Спросите администратора") },
    },
  );
  const one = {
    ...spec,
    steps: Object.fromEntries(Object.entries(spec.steps).filter(([k]) => k !== "ok")),
  };

  it("не подписан — просит подписаться, подписался — идёт дальше", async () => {
    expect(checkSpec(one)).toMatchObject({ ok: true });
    const chat = simChat(one);
    chat.outbox.member = () => false;
    const [m] = await chat.command("start");
    expect(m!.buttons!.map((b) => b.url ?? b.text)).toEqual([
      "https://t.me/frog_news",
      "Проверить подписку",
    ]);
    expect(texts(await chat.press("Проверить подписку"))[0]).toContain("Пока не вижу");
    chat.outbox.member = () => true;
    expect(texts(await chat.press("Проверить подписку"))).toEqual(["Вот подарок"]);
  });

  it("уже подписан — сразу дальше; проверить нельзя — запасной шаг и записка владельцу", async () => {
    const chat = simChat(one);
    expect(texts(await chat.command("start"))).toEqual(["Вот подарок"]);
    const blind = simChat(one);
    blind.outbox.member = () => null;
    expect(texts(await blind.command("start"))).toEqual(["Спросите администратора"]);
    expect(blind.outbox.ownerNotes.join()).toContain("@frog_news");
  });

  it("закрытому каналу нужна ссылка", () => {
    const at = (params: unknown) =>
      checkSpec({ ...one, steps: { ...one.steps, hi: { ...one.steps.hi, params } } });
    expect(at({ channel: "-100123" }).ok).toBe(false);
    expect(at({ channel: "-100123", link: "https://t.me/+abc" }).ok).toBe(true);
  });
});

describe("бот в группе", () => {
  const spec = bot({
    group: {
      welcome: ru("Привет, {user.name}! Правила в закрепе."),
      check: true,
      answers: [{ any: ["цена", "сколько стоит"], text: ru("Цены на сайте") }],
    },
  });
  it("приветствует по имени и отвечает на слова с опечаткой", () => {
    expect(checkSpec(spec)).toMatchObject({ ok: true });
    expect(helloText(spec, { name: "Аня", lang: "en" })).toEqual({
      text: "Привет, Аня! Правила в закрепе.",
    });
    expect(groupAnswer(spec, "подскажите, сколко стоит?", { name: "Аня" })).toEqual({
      i: 0,
      text: "Цены на сайте",
    });
    expect(groupAnswer(spec, "всем привет", { name: "Аня" })).toBeNull();
  });
});

describe("связи руками", () => {
  const ok = (spec: BotSpec | null) => {
    expect(spec && checkSpec(spec)).toMatchObject({ ok: true });
    return spec!;
  };
  const refs = (spec: BotSpec, id: string) => varsBefore(spec, id).map((v) => v.ref);

  it("событие: новый шаг, поля в тексте, бот пишет клиенту; убрали — шаг ушёл следом", async () => {
    const start = bot();
    const made = addEvent(start, " Order_Sent ", null)!;
    const spec = ok(setEvent(ok(made.spec), 0, { fields: "track, sum" }));
    expect(spec.events).toEqual([{ code: "order_sent", go: made.go, fields: ["track", "sum"] }]);
    expect(refs(spec, made.go)).toContain("event.track");
    expect(refs(spec, "ok")).not.toContain("event.track");
    expect(allVars(spec).map((v) => v.ref)).toContain("event.sum");
    const told = ok({
      ...spec,
      steps: {
        ...spec.steps,
        [made.go]: { ...spec.steps[made.go]!, text: ru("Трек {event.track}") } as never,
      },
    });
    const chat = simChat(told);
    await chat.command("start");
    await chat.engine.process(signal("1", { track: "KZ7" }, "order_sent"));
    expect(texts(chat.outbox.sent).at(-1)).toBe("Трек KZ7");
    expect(removeEvent(spec, 0)).toEqual(start);
  });

  it("событие: чужие буквы, повтор кода и лишние поля не проходят", () => {
    const { spec } = addEvent(bot(), "paid", null)!;
    expect(addEvent(spec, "paid", null)).toBeNull();
    expect(addEvent(spec, "оплата", null)).toBeNull();
    expect(addEvent(spec, "sent", "нет")).toBeNull();
    expect(setEvent(spec, 0, { fields: "трек" })).toBeNull();
    const two = addEvent(spec, "sent", "ok")!.spec;
    expect(setEvent(two, 1, { code: "paid" })).toBeNull();
    // Готовый шаг остаётся: он нужен и без события.
    expect(removeEvent(two, 1)!.steps.ok).toBeDefined();
  });

  it("заявка в канал: правила, кнопка, приём; выключили — цепочки нет", async () => {
    const start = bot();
    const spec = ok(setJoin(start, true));
    expect(refs(spec, spec.join!.go)).toContain("join.title");
    const chat = simChat(spec);
    const channel = "-1005550001";
    await chat.engine.process({ kind: "join", chatId: "1001", channel, title: "Клуб" });
    expect(chat.outbox.sent.at(-1)!.text).toContain("«Клуб»");
    const [said] = texts(await chat.press("Согласен с правилами"));
    expect(said).toContain("заявка принята");
    expect(chat.outbox.approved).toEqual([{ channel, userId: "1001", approve: true }]);
    expect(setJoin(spec, true)).toBe(spec);
    expect(setJoin(spec, null)).toEqual(start);
    expect(setJoin(spec, "ok")).toMatchObject({ join: { go: "ok" } });
    expect(setJoin(start, "нет")).toBeNull();
  });

  it("группа: приветствие, проверка и ответы; пустой раздел исчезает", () => {
    const start = bot();
    expect(setHumanCheck(start, true)).toBeNull();
    let spec = ok(setHumanCheck(ok(setWelcome(start, true)), true));
    expect(helloText(spec, { name: "Асель" })!.text).toContain("Асель");
    expect(spec.group!.check).toBe(true);
    spec = ok(addGroupAnswer(spec, "цена, прайс", "От 5 000"));
    expect(groupAnswer(spec, "какая цена?", { name: "Асель" })!.text).toBe("От 5 000");
    spec = ok(setGroupAnswer(spec, 0, { phrases: "адрес", text: { ru: "Абая 1" } }));
    expect(groupAnswer(spec, "адрес", { name: "Асель" })!.text).toBe("Абая 1");
    expect(addGroupAnswer(spec, " , ", "да")).toBeNull();
    expect(addGroupAnswer(spec, "да", " ")).toBeNull();
    // Без приветствия проверять нечем: проверка уходит вместе с ним.
    spec = setWelcome(spec, null);
    expect(spec.group).toEqual({ answers: [{ any: ["адрес"], text: { ru: "Абая 1" } }] });
    expect(removeGroupAnswer(spec, 0)).toEqual(start);
  });
});
