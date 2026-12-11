import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Tenant } from "@/core/tenant/types";
import { pgliteV4, v4Db } from "../test/pg";
import { buttonShop, runShopHook, v4ShopFacts, type CardPost, type ShopEvent } from "./shop-hook";

/**
 * Direct показывает три кнопки (разбор 06.12, 11.1–11.2): на шаге языка
 * English не было, из длинного списка дат — только три первые. Теперь шаг
 * с большим числом вариантов перечисляет их номерами, и номер — это нажатие.
 */
const A = "aaaaaaaa-0000-4000-8000-0000000011d1";
let pg: PGlite;
let product = "";
const courses = { vertical: "courses" } as unknown as Pick<Tenant, "vertical">;

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  await pg.query(
    `insert into v4.payment_methods (bot_id, kind, country, currency, details)
     values ($1, 'transfer', 'KZ', 'KZT', 'Kaspi Gold 4400 4301 1234 5678')`,
    [A],
  );
  product = (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Гайд', 'file', 500000) returning id",
      [A],
    )
  ).rows[0]!.id;
}, 60_000);
afterAll(async () => pg.close());

function direct(chatId: string) {
  const seen: { text: string; data: string[] }[] = [];
  const send = async (m: CardPost) => {
    seen.push({ text: m.text, data: m.buttons.map((b) => b.data) });
    return { outcome: "sent" as const, messageId: `m${seen.length}` };
  };
  let n = 0;
  const tap = async (t: ShopEvent["tap"]) => {
    n += 1;
    const facts = await v4ShopFacts(pgliteV4(pg, { botId: A }), A);
    const shop = buttonShop(courses, facts, {
      pickup: true,
      delivery: true,
      zones: [],
      dates: [],
      today: "2026-12-07",
    });
    return runShopHook(pgliteV4(pg, { botId: A }), {
      botId: A,
      shop,
      send,
      event: {
        eventId: `${chatId}-${n}`,
        channel: "instagram",
        chatId,
        windowOpen: true,
        tap: t,
        conversationId: `conv-${chatId}`,
      } as ShopEvent,
    });
  };
  return { seen, tap, last: () => seen.at(-1)! };
}

describe("Direct: варианты шага по номерам", () => {
  it("шаг языка: кнопок три, в тексте все четыре; «3» выбирает English", async () => {
    const c = direct("ig-choices-1");
    await c.tap({ kind: "button", data: `open:${product}` });
    // Дойти до шага языка: нажать «Купить» с карточки товара.
    const card = c.seen.find((s) => s.data.some((d) => d.startsWith("offer:")));
    expect(card).toBeTruthy();
    await c.tap({ kind: "button", data: card!.data.find((d) => d.startsWith("offer:"))! });
    const step = c.last();
    expect(step.data.length).toBeLessThanOrEqual(3);
    expect(step.text).toContain("Или напишите номер:");
    expect(step.text).toMatch(/3\. English/);
    await c.tap({ kind: "text", text: "3" });
    // Язык выбран: следующий шаг уже на английском и без шага языка.
    expect(c.last().text).not.toContain("Или напишите номер:");
    expect(c.last().text).not.toMatch(/3\. English/);
    expect(c.last().text).not.toContain("Язык");
    expect(c.last().text).toMatch(/[A-Za-z]{4,}/);
  });
});
