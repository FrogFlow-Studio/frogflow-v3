import { describe, expect, it } from "vitest";
import { metaEvents } from "./inbound";
import { choiceOf, pickChoice, render } from "./render";

const words = { choose: "Выбрать", write: "Напишите один из вариантов" };
const buttons = (...t: string[]) => t.map((text, i) => ({ text, data: `d${i}` }));

describe("ответ бота в Instagram и WhatsApp", () => {
  it("до трёх коротких кнопок остаются кнопками", () => {
    const r = render(
      { chatId: "ig_1", text: "Что дальше?", buttons: buttons("Да", "Нет") },
      "instagram",
      words,
    );
    expect(r.pieces).toEqual([
      {
        text: "Что дальше?",
        opts: {
          buttons: [
            { type: "postback", title: "Да", payload: "BOT:d0" },
            { type: "postback", title: "Нет", payload: "BOT:d1" },
          ],
        },
      },
    ]);
  });

  it("больше трёх в Instagram — варианты под номерами, номер находит свою кнопку", () => {
    const r = render(
      { chatId: "ig_1", text: "Меню", buttons: buttons("А", "Б", "В", "Г") },
      "instagram",
      words,
    );
    expect(r.pieces).toEqual([{ text: "Меню\n\n1. А\n2. Б\n3. В\n4. Г", opts: {} }]);
    expect(pickChoice("3", r.choices)).toEqual({ t: "В", d: "d2" });
    expect(pickChoice(" г ", r.choices)).toEqual({ t: "Г", d: "d3" });
    expect(pickChoice("5", r.choices)).toBeNull();
  });

  it("в WhatsApp до десяти — список, длинная подпись видна целиком", () => {
    const long = "Маникюр с покрытием и дизайном";
    const r = render(
      { chatId: "wa_1", text: "Услуга", buttons: buttons("А", "Б", "В", long) },
      "whatsapp",
      words,
    );
    const rows = JSON.stringify(r.pieces[0]!.opts.interactive);
    expect(rows).toContain('"id":"BOT:d3"');
    expect(rows).toContain(`"description":"${long}"`);
    // Номеров на экране нет: набранная цифра не выбирает ничего наугад.
    expect(pickChoice("4", r.choices)).toBeNull();
  });

  it("числа не нумеруются вторыми числами", () => {
    const r = render(
      { chatId: "ig_1", text: "День?", buttons: buttons("12", "13", "14", "15") },
      "instagram",
      words,
    );
    expect(r.pieces[0]!.text).toBe("День?\n\nНапишите один из вариантов: 12, 13, 14, 15");
    expect(pickChoice("13", r.choices)).toEqual({ t: "13", d: "d1" });
    expect(pickChoice("1", r.choices)).toBeNull();
  });

  it("ссылки в WhatsApp уходят строкой, приложение внутри чата пропадает", () => {
    const r = render(
      {
        chatId: "wa_1",
        text: "Сайт",
        buttons: [
          { text: "Открыть", url: "https://a.kz" },
          { text: "Календарь", app: "https://app" },
          { text: "Далее", data: "n" },
        ],
      },
      "whatsapp",
      words,
    );
    expect(r.pieces).toEqual([
      {
        text: "Сайт\n\nОткрыть: https://a.kz",
        opts: { buttons: [{ type: "postback", title: "Далее", payload: "BOT:n" }] },
      },
    ]);
  });

  it("длинный текст делится, кнопки остаются под последней частью", () => {
    const text = Array.from({ length: 30 }, (_, i) => `Строка ${i} ${"я".repeat(40)}`).join("\n");
    const r = render({ chatId: "ig_1", text, buttons: buttons("Да") }, "instagram", words);
    expect(r.pieces.length).toBeGreaterThan(1);
    expect(r.pieces.map((p) => p.text).join("\n")).toBe(text);
    expect(r.pieces.every((p) => p.text.length <= 640)).toBe(true);
    expect(r.pieces.filter((p) => p.opts.buttons)).toEqual([r.pieces.at(-1)]);
  });

  it("меню под полем ввода — обычные варианты: нажатие приходит текстом", () => {
    const r = render(
      { chatId: "ig_1", text: "Привет", menu: { rows: [["Афиша", "Билеты"]] } },
      "instagram",
      words,
    );
    expect(r.pieces[0]!.opts.buttons).toEqual([
      { type: "postback", title: "Афиша", payload: "SAY:Афиша" },
      { type: "postback", title: "Билеты", payload: "SAY:Билеты" },
    ]);
    expect(choiceOf("SAY:Афиша")).toEqual({ t: "Афиша" });
  });
});

describe("сообщение клиента", () => {
  const m = {
    text: "",
    postbackPayload: null,
    platform: "instagram" as const,
    senderName: "Айгуль",
    senderUsername: "aigul",
    senderPhone: "",
  };
  const kinds = (
    over: Omit<Partial<typeof m>, "postbackPayload"> & { postbackPayload?: string | null },
    shown = null as never,
  ) => metaEvents({ ...m, ...over }, "ig_1", shown, []).map((e) => e.event);

  it("кнопка, старт, команда и обычные слова", () => {
    expect(kinds({ postbackPayload: "BOT:go:x" })[0]).toMatchObject({
      kind: "callback",
      data: "go:x",
      userName: "Айгуль @aigul",
    });
    expect(kinds({ text: "Старт" })[0]).toMatchObject({ kind: "command", command: "start" });
    expect(kinds({ text: "/help" })[0]).toMatchObject({ kind: "command", command: "help" });
    expect(kinds({ postbackPayload: "CATALOG" })[0]).toMatchObject({
      kind: "command",
      command: "start",
    });
    expect(kinds({ text: "2" })[0]).toMatchObject({ kind: "text", text: "2" });
  });

  it("ответ на опрос", () => {
    expect(kinds({ postbackPayload: "BOT:poll:mabc:1" })[0]).toMatchObject({
      kind: "poll",
      pollId: "mabc",
      options: [1],
    });
  });
});
