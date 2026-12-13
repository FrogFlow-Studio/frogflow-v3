import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parkedAgentModel, scriptedAgentModel, type ScriptedTurn } from "../../agent/model";
import { seedKopilka } from "../../test/kopilka";
import { pgliteV4, v4Db } from "../../test/pg";
import { REPLY_TEXTS } from "../buyer-texts";
import type { CheckoutShop } from "../checkout-card";
import { emptyMemory, shopTurn, type ShopAgent } from "../shop-turn";
import { agentButtons, TEXT_STEPS } from "./text";

/**
 * ИИ-продавец в ходе магазина (разбор 20.4): слова, которые не разобрал ни
 * каталог, ни поиск, ни уроки, ни воронка, получают ответ модели с кнопкой
 * «Купить», и нажатие кнопки ведёт в обычное оформление. Модель на стоянке или
 * ИИ выключен у магазина — ход как без ИИ: дело продавцу в Telegram.
 */

const K = "c0c0c0c0-0000-4000-8000-0000000009c1";
const shop: CheckoutShop = {
  physical: false,
  flowers: false,
  countries: [],
  payMethods: [],
  zones: [],
  dates: [],
  minDate: "2026-12-01",
};
const QUESTION = "подскажите что взять на первую неделю четверти";

let pg: PGlite;
let ids: Map<string, string>;
let n = 0;

beforeAll(async () => {
  pg = await v4Db();
  ids = await seedKopilka(pg, K);
  await pg.query("select v4.ai_credit($1, 'topup', 5000000, 'тест', 'operator')", [K]);
}, 60_000);
afterAll(() => pg.close());

const aiBuyer = (on: boolean) =>
  pg.query("update v4.shops set ai_features = $2 where bot_id = $1", [K, { buyer: on }]);

function agentOf(turns: ScriptedTurn[] | null): ShopAgent {
  return {
    model: turns ? scriptedAgentModel(turns) : parkedAgentModel,
    walletDb: pgliteV4(pg),
    markupBp: async () => 2500,
    externalId: `ev${++n}`,
  };
}

const turn = (chatId: string, data: { text?: string; press?: string }, agent?: ShopAgent) =>
  shopTurn(pgliteV4(pg, { botId: K }), {
    botId: K,
    channel: "telegram",
    chatId,
    shop,
    memory: { ...emptyMemory(), messageId: "m1" },
    tap: data.press ? { kind: "button", data: data.press } : { kind: "text", text: data.text! },
    ...(agent ? { agent } : {}),
  });

const textOf = (r: Awaited<ReturnType<typeof shopTurn>>) => r.delivery?.card.text ?? null;

const showPalette = (): ScriptedTurn[] => [
  {
    text: "Палитра средств выразительности — 1 700 KZT, плакаты на А4 или А3.",
    toolCalls: [
      {
        id: `t${++n}`,
        name: "show_offer",
        input: { product_ids: [ids.get("Палитра средств выразительности")!] },
      },
    ],
  },
  { text: "Оплата Kaspi-переводом, кнопка ниже." },
];

describe("ИИ-продавец в ходе магазина", () => {
  it("шаг стоит после разборов магазина и до дела продавцу", () => {
    const names = TEXT_STEPS.map(([name]) => name);
    expect(names.indexOf("agent")).toBeGreaterThan(names.indexOf("search"));
    expect(names.indexOf("agent")).toBeGreaterThan(names.indexOf("funnel"));
    expect(names.indexOf("agent")).toBeLessThan(names.indexOf("seller_case"));
  });

  it("неразобранные слова — ответ модели с кнопкой; нажатие — оформление этого товара", async () => {
    await aiBuyer(true);
    const r = await turn("701", { text: QUESTION }, agentOf(showPalette()));
    expect(r.silent).toBe(false);
    expect(textOf(r)).toContain("1 700 KZT");
    const buttons = r.delivery!.card.buttons;
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.data).toMatch(/^offer:[A-Z0-9]+$/);
    expect(buttons[0]!.label).toContain("Палитра средств выразительности");

    const pressed = await shopTurn(pgliteV4(pg, { botId: K }), {
      botId: K,
      channel: "telegram",
      chatId: "701",
      shop,
      memory: r.memory,
      tap: { kind: "button", data: buttons[0]!.data },
    });
    expect(pressed.silent).toBe(false);
    expect(pressed.memory.offerId).toBe(buttons[0]!.data.slice(6));
    expect(textOf(pressed)).toContain("Палитра средств выразительности");
    // Дела продавцу нет: ответил ИИ.
    const cases = await pg.query<{ c: number }>(
      "select count(*)::int c from v4.cases where bot_id = $1 and kind = 'seller_request'",
      [K],
    );
    expect(cases.rows[0]!.c).toBe(0);
  });

  it("повтор хода после проигранной записи памяти берёт тот же ответ, модель не зовёт", async () => {
    await aiBuyer(true);
    const agent = agentOf(showPalette());
    const first = await turn("702", { text: QUESTION }, agent);
    const again = await turn("702", { text: QUESTION }, agent);
    expect(textOf(again)).toBe(textOf(first));
    expect(again.delivery!.card.buttons).toEqual(first.delivery!.card.buttons);
    // Новое событие с тем же номером (повтор вебхука) — тишина, второго ответа нет.
    const dup = await turn("702", { text: QUESTION }, { ...agent, result: undefined });
    expect(dup.silent).toBe(true);
  });

  it("модель на стоянке — ход как без ИИ: «передал продавцу»", async () => {
    await aiBuyer(true);
    const r = await turn("703", { text: QUESTION }, agentOf(null));
    expect(textOf(r)).toBe(REPLY_TEXTS.handedOff.ru);
  });

  it("ИИ у магазина выключен — модель не зовётся, слова продавцу", async () => {
    await aiBuyer(false);
    const agent = agentOf([{ text: "не должно прозвучать" }]);
    const r = await turn("704", { text: QUESTION }, agent);
    expect(textOf(r)).toBe(REPLY_TEXTS.handedOff.ru);
    expect((agent.model as unknown as { requests: unknown[] }).requests).toHaveLength(0);
  });

  it("без ИИ в ходе (диспетчер сейчас) — как раньше", async () => {
    await aiBuyer(true);
    const r = await turn("705", { text: QUESTION });
    expect(textOf(r)).toBe(REPLY_TEXTS.handedOff.ru);
  });
});

describe("кнопки ответа ИИ", () => {
  it("предложение и товар — нажатия хода; без цели, пустые и повторы — прочь; не больше 6", () => {
    expect(
      agentButtons([
        { offerId: "AB12", label: " Купить " },
        { offerId: "AB12", label: "Купить ещё раз" },
        { productId: "p1", label: "Открыть" },
        { label: "Никуда" },
        { productId: "p2", label: "  " },
        ...Array.from({ length: 8 }, (_, i) => ({ productId: `q${i}`, label: `Товар ${i}` })),
      ]),
    ).toEqual([
      { label: "Купить", data: "offer:AB12" },
      { label: "Открыть", data: "open:p1" },
      { label: "Товар 0", data: "open:q0" },
      { label: "Товар 1", data: "open:q1" },
      { label: "Товар 2", data: "open:q2" },
      { label: "Товар 3", data: "open:q3" },
    ]);
  });
});
