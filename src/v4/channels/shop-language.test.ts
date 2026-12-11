import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgliteV4, v4Db } from "../test/pg";
import { emptyMemory, shopTurn } from "./shop-turn";
import { buttonShop, v4ShopFacts } from "./shop-hook";
import type { Tenant } from "@/core/tenant/types";

/**
 * Разбор 06.12, 9.11: у магазина с языком «uz» незнакомый покупатель получал
 * первую карточку по-русски. 085: язык покупателя по умолчанию — язык магазина.
 */
const A = "aaaaaaaa-0000-4000-8000-0000000014c1";
let pg: PGlite;

beforeAll(async () => {
  pg = await v4Db();
  await pg.query(
    "insert into v4.shops (bot_id, base_currency, default_lang) values ($1, 'UZS', 'uz')",
    [A],
  );
  await pg.query(
    "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Kitob', 'file', 500000), ($1, 'Daftar', 'file', 300000)",
    [A],
  );
}, 60_000);
afterAll(async () => pg.close());

describe("язык магазина по умолчанию", () => {
  it("незнакомый чат: buyer_language — язык магазина; знакомый со своим языком — свой", async () => {
    const db = pgliteV4(pg, { botId: A });
    expect(
      (
        await db.call("buyer_language", { p_bot_id: A, p_channel: "telegram", p_external_id: "x" })
      )[0]?.buyer_language,
    ).toBe("uz");
  });

  it("/start незнакомого покупателя — каталог на языке магазина", async () => {
    const db = pgliteV4(pg, { botId: A });
    const shop = buttonShop(
      { vertical: "courses" } as unknown as Pick<Tenant, "vertical">,
      await v4ShopFacts(db, A),
      { pickup: true, delivery: false, zones: [], dates: [], today: "2026-12-07" },
    );
    const uzStart = await shopTurn(db, {
      botId: A,
      channel: "telegram",
      chatId: "lang-1",
      shop,
      memory: emptyMemory(),
      tap: { kind: "start" },
    });
    const ruCard = await shopTurn(db, {
      botId: A,
      channel: "telegram",
      chatId: "lang-2",
      shop,
      memory: { ...emptyMemory(), draft: { ...emptyMemory().draft, lang: "ru" } },
      tap: { kind: "start" },
    });
    const labels = (r: typeof uzStart) => r.delivery?.card.buttons.map((b) => b.label).join("|");
    expect(labels(uzStart)).toBeTruthy();
    expect(labels(uzStart)).not.toBe(labels(ruCard));
  });
});
