import { describe, expect, it } from "vitest";
import { validateSpec, type BotSpec, type Step } from "@/core/builder/spec";
import { simChat } from "./sim";

const ru = (s: string) => ({ ru: s });

function spec(steps: Record<string, Step>, extra: Partial<BotSpec> = {}): BotSpec {
  return {
    specVersion: 1,
    bot: { name: "Проба", languages: ["ru"], defaultLanguage: "ru" },
    tables: {},
    start: "a",
    steps: { ...steps, done: { type: "end", text: ru("Готово") } },
    ...extra,
  };
}

const texts = (out: Array<{ text: string }>) => out.map((m) => m.text);

describe("новые виды сообщений", () => {
  it("цвет кнопок, число в ряд и альбом доходят до отправки", async () => {
    const album = [
      { kind: "photo" as const, url: "https://x.kz/1.jpg" },
      { kind: "video" as const, url: "https://x.kz/2.mp4" },
    ];
    const s = spec({
      a: {
        type: "message",
        text: ru("Афиша"),
        album,
        columns: 2,
        buttons: [{ text: ru("Купить"), go: "done", style: "success" }],
      },
    });
    expect(validateSpec(s).issues).toEqual([]);
    const [m] = await simChat(s).command("start");
    expect(m).toMatchObject({
      album,
      columns: 2,
      buttons: [{ text: "Купить", data: "g:done", style: "success" }],
    });
  });

  it("номер: кнопка под полем ввода, контакт принимается, клавиатура убирается один раз", async () => {
    const s = spec({
      a: { type: "ask", input: "phone", text: ru("Номер?"), saveAs: "p", next: "b" },
      b: { type: "message", text: ru("Ваш номер {p}"), next: "done" },
    });
    const chat = simChat(s);
    const [ask] = await chat.command("start");
    expect(ask!.request).toEqual({ kind: "contact", text: "Поделиться номером" });
    const out = await chat.event({ kind: "contact", phone: "77011234567", own: true });
    expect(texts(out)).toEqual(["Ваш номер +77011234567", "Готово"]);
    expect(out.map((m) => m.removeKeyboard)).toEqual([true, undefined]);
  });

  it("номер можно и написать, если не просили подтверждённый", async () => {
    const s = spec({
      a: { type: "ask", input: "phone", text: ru("Номер?"), saveAs: "p", next: "done" },
    });
    const chat = simChat(s);
    await chat.command("start");
    expect(texts(await chat.send("+7 701 123 45 67"))).toEqual(["Готово"]);
  });

  it("own: ни написанный, ни чужой номер не проходят, свой проходит", async () => {
    const s = spec({
      a: { type: "ask", input: "phone", own: true, text: ru("Номер?"), saveAs: "p", next: "done" },
    });
    const chat = simChat(s);
    await chat.command("start");
    const typed = await chat.send("+7 701 123 45 67");
    expect(typed[0]!.text).toContain("ваш собственный номер");
    expect(typed[0]!.request?.kind).toBe("contact");
    const other = await chat.event({ kind: "contact", phone: "77019998877", own: false });
    expect(other[0]!.text).toContain("ваш собственный номер");
    expect(texts(await chat.event({ kind: "contact", phone: "77011234567", own: true }))).toEqual([
      "Готово",
    ]);
  });

  it("место сохраняется с ссылкой на карту, текст вместо места не проходит", async () => {
    const s = spec({
      a: { type: "ask", input: "location", text: ru("Где вы?"), saveAs: "geo", next: "b" },
      b: { type: "end", text: ru("{geo.map}") },
    });
    const chat = simChat(s);
    expect((await chat.command("start"))[0]!.request?.kind).toBe("location");
    expect((await chat.send("у дома"))[0]!.text).toContain("Отправить место");
    expect(texts(await chat.event({ kind: "location", lat: 43.25, lng: 76.9 }))).toEqual([
      "https://maps.google.com/?q=43.25,76.9",
    ]);
  });

  it("фото от клиента уходит продавцу вместе с запиской", async () => {
    const s = spec({
      a: { type: "ask", input: "photo", text: ru("Фото?"), saveAs: "pic", next: "b" },
      b: { type: "notify_owner", text: ru("Новая заявка"), photo: "pic", next: "done" },
    });
    expect(validateSpec(s).issues).toEqual([]);
    const chat = simChat(s);
    await chat.command("start");
    expect(texts(await chat.send("вот"))).toEqual(["Пришлите фото."]);
    expect(texts(await chat.event({ kind: "file", file: { id: "F1", kind: "photo" } }))).toEqual([
      "Готово",
    ]);
    expect(chat.outbox.ownerMessages).toEqual([
      { text: "Новая заявка", media: { kind: "photo", url: "F1" }, chat: "1001" },
    ]);
  });

  it("на лишние фото альбома бот не отвечает по разу на каждое", async () => {
    const s = spec({
      a: { type: "ask", input: "photo", text: ru("Фото?"), saveAs: "pic", next: "b" },
      b: { type: "ask", input: "text", text: ru("Имя?"), saveAs: "n", next: "done" },
    });
    const chat = simChat(s);
    await chat.command("start");
    const file = (id: string) => ({ id, kind: "photo" as const, grouped: true });
    expect(texts(await chat.event({ kind: "file", file: file("1") }))).toEqual(["Имя?"]);
    expect(await chat.event({ kind: "file", file: file("2") })).toEqual([]);
    expect(await chat.event({ kind: "file", file: file("3") })).toEqual([]);
  });

  it("опрос: ответ ведёт дальше; отзыв, чужой голос и повтор ничего не делают", async () => {
    const s = spec({
      a: {
        type: "poll",
        text: ru("Когда удобно?"),
        options: [
          { value: "am", text: ru("Утром") },
          { value: "pm", text: ru("Вечером") },
        ],
        saveAs: "when",
        next: "b",
      },
      b: { type: "message", text: ru("Выбрано {when}"), next: "done" },
    });
    expect(validateSpec(s).issues).toEqual([]);
    const chat = simChat(s);
    const [m] = await chat.command("start");
    expect(m!.poll).toEqual({ step: "a", options: ["Утром", "Вечером"] });
    expect(texts(await chat.send("вечером"))).toEqual(["Выберите ответ в опросе выше."]);
    expect(await chat.event({ kind: "poll", pollId: "poll1", options: [] })).toEqual([]);
    expect(await chat.event({ kind: "poll", pollId: "другой", options: [1] })).toEqual([]);
    const stranger = simChat(s, { chatId: "2", store: chat.store });
    expect(await stranger.event({ kind: "poll", pollId: "poll1", options: [1] })).toEqual([]);
    expect(texts(await chat.event({ kind: "poll", pollId: "poll1", options: [1] }))).toEqual([
      "Выбрано Вечером",
      "Готово",
    ]);
    expect(await chat.event({ kind: "poll", pollId: "poll1", options: [0] })).toEqual([]);
  });

  it("длинный список показывается страницами, выбор на второй странице работает", async () => {
    const rows = Array.from({ length: 45 }, (_, i) => ({ name: `Город ${i + 1}` }));
    const s = spec(
      {
        a: {
          type: "pick",
          from: "cities",
          label: "name",
          text: ru("Город?"),
          saveAs: "c",
          next: "b",
        },
        b: { type: "end", text: ru("{c.name}") },
      },
      {
        tables: {
          cities: {
            title: ru("Города"),
            fields: { name: { type: "text", title: ru("Имя") } },
            rows,
          },
        },
      } as unknown as Partial<BotSpec>,
    );
    const chat = simChat(s);
    const [p1] = await chat.command("start");
    expect(p1!.buttons).toHaveLength(21);
    const [p2] = await chat.press("Ещё");
    expect(p2!.buttons![0]!.text).toBe("Город 21");
    const [p3] = await chat.press("Ещё");
    expect(p3!.buttons!.map((b) => b.text)).toEqual([
      "Город 41",
      "Город 42",
      "Город 43",
      "Город 44",
      "Город 45",
    ]);
    expect(texts(await chat.press("Город 43"))).toEqual(["Город 43"]);
  });
});

describe("проверка описания: новые виды", () => {
  const codes = (s: BotSpec) => validateSpec(s).issues.map((i) => i.code);
  it("пределы опроса", () => {
    const poll = (over: object) =>
      spec({
        a: {
          type: "poll",
          text: ru("В"),
          options: [
            { value: "1", text: ru("1") },
            { value: "2", text: ru("2") },
          ],
          saveAs: "x",
          next: "done",
          ...over,
        } as Step,
      });
    expect(codes(poll({}))).toEqual([]);
    expect(codes(poll({ correct: 2 }))).toEqual(["poll_limits"]);
    expect(codes(poll({ text: ru("я".repeat(301)) }))).toEqual(["poll_limits"]);
    expect(codes(poll({ explanation: ru("я".repeat(201)) }))).toEqual(["poll_limits"]);
  });
  it("файл и альбом вместе, оплата без payments, перевод без реквизитов", () => {
    const album = [1, 2].map((n) => ({ kind: "photo" as const, url: `https://x.kz/${n}.jpg` }));
    expect(
      codes(
        spec({
          a: { type: "message", text: ru("А"), media: album[0]!, album, next: "done" },
        }),
      ),
    ).toEqual(["media_and_album"]);
    expect(
      codes(
        spec({
          a: { type: "block", block: "pay.transfer", params: { amount: 100 }, next: "done" },
        }),
      ).sort(),
    ).toEqual(["payments_required", "transfer_details_required"]);
  });
});
