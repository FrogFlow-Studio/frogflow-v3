import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { catalogShelf } from "./seller-day";
import { pgliteV4, v4Db } from "../test/pg";

/**
 * Вторник: снимок товара обещает фото только когда оно есть; «написал → оплатил»
 * считает написавших и оплативших из них, без обрезки списка.
 */
const A = "a1740000-0000-4000-8000-000000000174";
let pg: PGlite;

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
});
afterAll(async () => pg?.close());

describe("полка каталога", () => {
  it("без фото снимок фото не обещает, с фото — обещает", () => {
    const bare = catalogShelf({
      title: "Ручка",
      priceMinor: 150000,
      currency: "KZT",
      lang: "ru",
      photo: false,
    });
    expect(bare).toContain("1500.00 KZT");
    expect(bare).not.toContain("Фото");
    const shot = catalogShelf({
      title: "Ручка",
      priceMinor: 150000,
      currency: "KZT",
      lang: "ru",
      photo: true,
    });
    expect(shot).toContain("Фото");
  });
});

describe("написал → оплатил", () => {
  it("писавший без оплаты не попадает в оплативших", async () => {
    const buyer = (
      await pg.query<{ id: string }>(
        "insert into v4.buyers (bot_id, country, language) values ($1, 'KZ', 'ru') returning id",
        [A],
      )
    ).rows[0]!.id;
    await pg.query(
      `insert into v4.messages (bot_id, buyer_id, channel, direction, author, text)
       values ($1, $2, 'telegram', 'in', 'buyer', 'здравствуйте')`,
      [A, buyer],
    );
    const row = (await pgliteV4(pg, { botId: A }).call("growth_pulse", { p_bot_id: A }))[0]
      ?.growth_pulse as { wrote: number; paid: number };
    expect(row.wrote).toBe(1);
    expect(row.paid).toBe(0);
  });
});
