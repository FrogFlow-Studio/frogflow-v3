import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgliteV4, v4Db } from "../test/pg";
import { cleanContactLink, contactLink, setContactLink } from "./contact-link";

/**
 * Ссылка «связаться с продавцом» (167), как v3 admin_contact_link: одна строка
 * до 200 знаков, пустая — убрать; чужой магазин не меняется.
 */
const A = "c0c0c0c0-0000-4000-8000-00000000c167";
const B = "d0d0d0d0-0000-4000-8000-00000000d167";
let pg: PGlite;
const asA = () => pgliteV4(pg, { botId: A });

beforeAll(async () => {
  pg = await v4Db();
  for (const id of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [id]);
}, 60_000);
afterAll(async () => pg.close());

describe("ссылка «связаться с продавцом»", () => {
  it("пусто по умолчанию; задать, обрезав пробелы; убрать пустой строкой", async () => {
    expect(await contactLink(asA(), A)).toBeNull();
    expect(await setContactLink(asA(), { botId: A, link: "  @shop_help  " })).toBe(true);
    expect(await contactLink(asA(), A)).toBe("@shop_help");
    expect(await setContactLink(asA(), { botId: A, link: "" })).toBe(true);
    expect(await contactLink(asA(), A)).toBeNull();
    expect(await setContactLink(asA(), { botId: A, link: null })).toBe(true);
    expect(await contactLink(asA(), A)).toBeNull();
  });

  it("длиннее 200 знаков или в несколько строк — не записывается, прежняя остаётся", async () => {
    await setContactLink(asA(), { botId: A, link: "https://t.me/shop" });
    expect(await setContactLink(asA(), { botId: A, link: "x".repeat(201) })).toBe(false);
    expect(await setContactLink(asA(), { botId: A, link: "@a\n@b" })).toBe(false);
    expect(cleanContactLink("x".repeat(200))).toBe("x".repeat(200));
    expect(await contactLink(asA(), A)).toBe("https://t.me/shop");
    // И база сама не пускает строку с переносом мимо функции.
    await expect(
      pg.query("update v4.shops set contact_link = 'a' || chr(10) || 'b' where bot_id = $1", [A]),
    ).rejects.toThrow();
  });

  it("чужой магазин ссылку не меняет", async () => {
    await expect(setContactLink(asA(), { botId: B, link: "@evil" })).rejects.toThrow();
    expect(await contactLink(pgliteV4(pg, { botId: B }), B)).toBeNull();
  });
});
