import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saveProduct } from "../core/platform";
import { quizOf, setQuiz } from "../core/quiz";
import { pgliteV4, v4Db } from "../test/pg";
import type { CheckoutShop } from "./checkout-card";
import { runShopHook } from "./shop-hook";

/**
 * Квиз-подбор в чате (126, этап 9.6), как в v3: кнопка в каталоге, вопросы
 * кнопками, в Direct — номером; в конце — товары по тегам ответов; без модуля и
 * без квиза — обычный каталог.
 */
const A = "aeaeaeae-0000-4000-8000-00000000a126";
const shop: CheckoutShop = {
  physical: false,
  flowers: false,
  countries: [
    { id: "KZ", label: { ru: "Казахстан", kk: "Қазақстан", en: "Kazakhstan", uz: "Qozog'iston" } },
  ],
  payMethods: [
    { id: "transfer", label: { ru: "Перевод", kk: "Аударым", en: "Transfer", uz: "O'tkazma" } },
  ],
  zones: [],
  dates: [],
  minDate: "2026-12-10",
};
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });
const ids: Record<string, string> = {};

function chat(chatId: string, channel: "telegram" | "instagram" = "telegram", over = {}) {
  const calls: { text: string; buttons: { label: string; data: string }[] }[] = [];
  const send = async (m: { text: string; buttons: { label: string; data: string }[] }) => {
    calls.push({ text: m.text, buttons: m.buttons });
    return { outcome: "sent" as const, messageId: `m${calls.length}` };
  };
  let n = 0;
  const go = (tap: Parameters<typeof runShopHook>[1]["event"]["tap"]) =>
    runShopHook(db(), {
      botId: A,
      shop: { ...shop, ...over },
      send,
      event: { eventId: `${chatId}-${++n}`, channel, chatId, windowOpen: true, tap },
    });
  return {
    tap: (data: string) => go({ kind: "button", data }),
    say: (text: string) => go({ kind: "text", text }),
    last: () => calls.at(-1)!,
  };
}

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  for (const [k, title] of [
    ["dog", "Корм для собак"],
    ["cat", "Корм для кошек"],
    ["toy", "Мячик"],
  ] as const) {
    const p = await saveProduct(db(), { botId: A, title, kind: "file", priceMinor: 100_000 });
    if (!p.ok) throw new Error(p.code);
    ids[k] = p.value;
  }
}, 60_000);
afterAll(async () => pg.close());

describe("квиз в чате", () => {
  it("без квиза кнопки нет, «подбор» идёт дальше", async () => {
    const c = chat("q-none");
    await c.tap("back");
    expect(c.last().buttons.some((b) => b.data === "quiz")).toBe(false);
  });

  it("вопросы кнопками, в конце — товары по тегам", async () => {
    const saved = await setQuiz(db(), A, {
      intro: "Подберём корм",
      questions: [
        {
          text: "Кто у вас?",
          options: [
            { label: "Собака", tags: ["собак"] },
            { label: "Кошка", tags: ["кошек"] },
          ],
        },
        {
          text: "Что нужно?",
          options: [
            { label: "Еда", tags: ["корм"] },
            { label: "Игрушка", tags: ["мяч"] },
          ],
        },
        { text: "пустой", options: [] },
      ],
    });
    expect(saved.questions).toHaveLength(2);
    expect((await quizOf(db(), A)).intro).toBe("Подберём корм");

    const c = chat("q-tg");
    await c.tap("back");
    expect(c.last().buttons.some((b) => b.data === "quiz")).toBe(true);
    await c.tap("quiz");
    expect(c.last().text).toContain("Подберём корм");
    expect(c.last().text).toContain("Вопрос 1 из 2\nКто у вас?");
    await c.tap("qz:0:1");
    expect(c.last().text).toContain("Вопрос 2 из 2");
    // Старая кнопка второго шага с чужого номера вопроса — показывает текущий.
    await c.tap("qz:1:0");
    expect(c.last().text).toContain("Вот что подходит под ваши ответы:");
    expect(c.last().buttons.map((b) => b.data)[0]).toBe(`open:${ids.cat}`);
    await c.tap("qz:1:0");
    expect(c.last().text).toContain("Вопрос 1 из 2");
  });

  it("Direct: слово «подбор» и ответ номером", async () => {
    const c = chat("q-ig", "instagram");
    await c.say("подбор");
    expect(c.last().text).toContain("Кто у вас?");
    expect(c.last().text).toContain("1. Собака");
    await c.say("1");
    expect(c.last().text).toContain("Что нужно?");
    await c.say("2");
    expect(c.last().text).toContain("Мячик");
  });

  it("ничего не подошло — честно и с кнопками; без модуля — каталог", async () => {
    await setQuiz(db(), A, {
      intro: "",
      questions: [
        {
          text: "Цвет?",
          options: [
            { label: "Синий", tags: ["синий"] },
            { label: "Красный", tags: ["красный"] },
          ],
        },
      ],
    });
    const c = chat("q-none2");
    await c.tap("quiz");
    await c.tap("qz:0:0");
    expect(c.last().text).toContain("Под ваши ответы ничего не нашлось");
    const off = chat("q-off", "telegram", { modules: { quiz: false } });
    await off.tap("quiz");
    expect(off.last().text).not.toContain("Цвет?");
    await off.tap("back");
    expect(off.last().buttons.some((b) => b.data === "quiz")).toBe(false);
  });
});
