import { describe, expect, it } from "vitest";
import { validateSpec, type BotSpec, type Step } from "@/core/builder/spec";
import { parseMarkup } from "@/core/builder/spec/markup";
import { checkSpec } from "@/core/builder/check";
import { simChat } from "./sim";

const ru = (s: string) => ({ ru: s });
const spec = (steps: Record<string, Step>, extra: Partial<BotSpec> = {}): BotSpec => ({
  specVersion: 1,
  bot: { name: "Проба", languages: ["ru"], defaultLanguage: "ru" },
  tables: {},
  start: "a",
  steps: { ...steps, done: { type: "end", text: ru("Готово") } },
  ...extra,
});

/** Куски текста под пометками: так видно, что смещения верные. */
const marked = (src: string) => {
  const r = parseMarkup(src);
  return [r.text, r.marks.map((m) => [m.type, r.text.slice(m.offset, m.offset + m.length)])];
};

describe("оформление слов", () => {
  it("жирный, курсив, зачёркнутый, скрытый и ссылка", () => {
    expect(marked("**Скидка** __20%__ ~~1000~~ ||секрет|| [сайт](https://a.kz)")).toEqual([
      "Скидка 20% 1000 секрет сайт",
      [
        ["bold", "Скидка"],
        ["italic", "20%"],
        ["strikethrough", "1000"],
        ["spoiler", "секрет"],
        ["text_link", "сайт"],
      ],
    ]);
  });
  it("вложенное, цитата в несколько строк и эмодзи перед словом", () => {
    expect(marked("🎉 **очень __важно__**\n> раз\n> два\nдальше")).toEqual([
      "🎉 очень важно\nраз\nдва\nдальше",
      [
        ["bold", "очень важно"],
        ["italic", "важно"],
        ["blockquote", "раз\nдва"],
      ],
    ]);
  });
  it.each(["2 ** 3 ** 4", "**не закрыто", "[слово](javascript:alert)", "a_b_c", "** **"])(
    "«%s» остаётся как написано",
    (src) => expect(marked(src)).toEqual([src, []]),
  );
});

describe("сообщение клиенту", () => {
  it("ответ клиента не превращается в оформление, запасное слово встаёт вместо пустого", async () => {
    const s = spec({
      a: { type: "ask", input: "text", text: ru("Имя?"), saveAs: "n", next: "b" },
      b: { type: "message", text: ru("**{n}**, {city|друг}!"), next: "done" },
    });
    const chat = simChat(s);
    await chat.command("start");
    const [m] = await chat.send("__Ая__ [x](https://evil.kz)");
    expect(m!.text).toBe("__Ая__ [x](https://evil.kz), друг!");
    expect(m!.marks).toEqual([{ type: "bold", offset: 0, length: 27 }]);
  });

  it("сегодня, завтра, день недели и время идут по часам владельца", async () => {
    const s = spec({
      a: {
        type: "message",
        text: ru("{now.date} {now.tomorrow} {now.weekday} {now.time}"),
        next: "done",
      },
    });
    expect(checkSpec(s).ok).toBe(true);
    const at = { now: () => new Date("2026-12-31T20:30:00Z"), utcOffset: "+05:00" };
    const [m] = await simChat(s, at).command("start");
    expect(m!.text).toBe("01.01.2027 02.01.2027 пятница 01:30");
  });

  it("точка, адрес и контакт уходят своими сообщениями", async () => {
    const s = spec({
      a: {
        type: "place",
        lat: 43.2,
        lng: 76.8,
        title: ru("Кафе"),
        address: ru("Абая 1"),
        next: "b",
      },
      b: { type: "contact", phone: "+77010000000", name: "Айгуль", next: "done" },
    });
    expect(validateSpec(s).issues).toEqual([]);
    const out = await simChat(s).command("start");
    expect(out[0]).toMatchObject({
      place: { lat: 43.2, lng: 76.8, title: "Кафе", address: "Абая 1" },
    });
    expect(out[1]).toMatchObject({ contact: { phone: "+77010000000", name: "Айгуль" } });
  });

  it("сообщение удаляется в срок и один раз", async () => {
    let at = new Date("2026-12-26T10:00:00Z");
    const s = spec({
      a: {
        type: "message",
        text: ru("Код 123"),
        deleteAfter: 5,
        pin: true,
        typing: 2,
        next: "done",
      },
    });
    const chat = simChat(s, { now: () => at });
    const [m] = await chat.command("start");
    expect(m).toMatchObject({ pin: true, typing: 2, deleteAt: "2026-12-26T10:05:00.000Z" });
    const id = chat.outbox.idOf(m!)!;
    await chat.engine.runDueJobs();
    expect(chat.outbox.erased).toEqual([]);
    at = new Date("2026-12-26T10:06:00Z");
    await Promise.all([chat.engine.runDueJobs(), chat.engine.runDueJobs()]);
    await chat.engine.runDueJobs();
    expect(chat.outbox.erased).toEqual([{ chatId: "1001", ids: [id] }]);
  });
});

describe("файл без слов", () => {
  const file = (extra: object) =>
    validateSpec(spec({ a: { type: "message", text: ru(""), next: "done", ...extra } as Step })).ok;
  it("годится с файлом, а без файла или с кнопками под альбомом — нет", () => {
    const media = { kind: "video_note", url: "https://x.kz/1.mp4" };
    const album = [1, 2].map((n) => ({ kind: "photo", url: `https://x.kz/${n}.jpg` }));
    expect(file({ media })).toBe(true);
    expect(file({ album })).toBe(true);
    expect(file({})).toBe(false);
    expect(file({ album, buttons: [{ text: ru("Да"), go: "done" }] })).toBe(false);
  });
});

describe("карточки", () => {
  const items = [
    { value: "one", text: ru("**Букет**"), photo: "https://x.kz/1.jpg" },
    { value: "two", text: ru("Корзина"), photo: "https://x.kz/2.jpg" },
  ];
  const own = spec({
    a: { type: "cards", items, choose: ru("Беру"), saveAs: "c", next: "b" },
    b: { type: "message", text: ru("Выбор: {c}"), next: "done" },
  });

  it("листаются на месте по кругу и запоминают выбранную", async () => {
    expect(validateSpec(own).issues).toEqual([]);
    const chat = simChat(own);
    const [first] = await chat.command("start");
    expect(first).toMatchObject({ text: "Букет", media: { url: "https://x.kz/1.jpg" } });
    expect(first!.buttons!.map((b) => b.text)).toEqual(["Беру", "‹", "1 / 2", "›"]);
    const [second] = await chat.press("›");
    expect(second).toMatchObject({ text: "Корзина", edit: { id: chat.outbox.idOf(first!) } });
    const [again] = await chat.press("›");
    expect(again!.text).toBe("Букет");
    await chat.press("‹");
    expect((await chat.press("Беру")).map((m) => m.text)).toEqual(["Выбор: Корзина", "Готово"]);
  });

  it("из таблицы: текст по столбцам, дальше идёт вся строка", async () => {
    const s = spec(
      {
        a: {
          type: "cards",
          from: "goods",
          photo: "pic",
          text: ru("{g.title}: {g.price}"),
          choose: ru("Беру"),
          saveAs: "g",
          next: "b",
        },
        b: { type: "message", text: ru("{g.title} за {g.price}"), next: "done" },
      },
      {
        tables: {
          goods: {
            label: ru("Товары"),
            fields: {
              title: { type: "text", label: ru("Название") },
              price: { type: "money", label: ru("Цена") },
              pic: { type: "text", label: ru("Фото") },
            },
            rows: [
              { title: "Роза", price: 900, pic: "https://x.kz/r.jpg" },
              { title: "Лилия", price: 1200, pic: "нет" },
            ],
          },
        } as BotSpec["tables"],
      },
    );
    expect(validateSpec(s).issues).toEqual([]);
    const chat = simChat(s);
    const [m] = await chat.command("start");
    expect(m).toMatchObject({ text: "Роза: 900", media: { url: "https://x.kz/r.jpg" } });
    const [two] = await chat.press("›");
    // Со снимком на место без снимка Telegram не меняет: приходит новое сообщение.
    expect(two!.edit).toBeUndefined();
    expect(two!.media).toBeUndefined();
    expect((await chat.press("Беру"))[0]!.text).toBe("Лилия за 1200");
  });

  it("галерея без кнопки годится, а продолжение без кнопки — нет", () => {
    expect(
      validateSpec(
        spec({
          a: {
            type: "message",
            text: ru("x"),
            buttons: [
              { text: ru("Фото"), go: "g" },
              { text: ru("Всё"), go: "done" },
            ],
          },
          g: { type: "cards", items, saveAs: "c" },
        }),
      ).issues,
    ).toEqual([]);
    const bad = validateSpec(spec({ a: { type: "cards", items, saveAs: "c", next: "done" } }));
    expect(bad.issues.map((i) => i.code)).toContain("cards_choose");
  });
});
