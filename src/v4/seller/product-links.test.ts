import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CheckoutShop } from "../channels/checkout-card";
import { emptyMemory, shopTurn } from "../channels/shop-turn";
import { pgliteV4, v4Db } from "../test/pg";
import { productLinks, setProductLinks } from "./product-links";

/**
 * Допродажа в карточке (064): продавец связывает папку с маркерами — покупатель на
 * карточке папки видит «С этим берут: Маркеры» и кнопку «+ Маркеры», нажатие
 * открывает карточку маркеров; в Direct кнопок не больше трёх. Сам с собой, чужой,
 * архивный и больше трёх — отказ; архивный связанный товар не показывается; чужой
 * магазин связей не меняет.
 */
const A = "a3a3a3a3-0000-4000-8000-000000006501";
const B = "b3b3b3b3-0000-4000-8000-000000006502";
let pg: PGlite;
const ids: Record<string, string> = {};
const shop: CheckoutShop = {
  physical: false,
  flowers: false,
  countries: [
    { id: "KZ", label: { ru: "Казахстан", kk: "Қазақстан", en: "Kazakhstan", uz: "Qozog'iston" } },
  ],
  payMethods: [{ id: "kaspi", label: { ru: "Kaspi", kk: "Kaspi", en: "Kaspi", uz: "Kaspi" } }],
  zones: [],
  dates: [],
  minDate: "2026-12-01",
};

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
  const add = async (bot: string, key: string, title: string) => {
    ids[key] = (
      await pg.query<{ id: string }>(
        "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, $2, 'file', 5000) returning id",
        [bot, title],
      )
    ).rows[0]!.id;
  };
  await add(A, "folder", "Папка");
  await add(A, "markers", "Маркеры");
  await add(A, "pens", "Ручки");
  await add(A, "glue", "Клей");
  await add(A, "tape", "Скотч");
  await add(A, "old", "Старый товар");
  await add(B, "foreign", "Чужой");
  await pg.query("update v4.products set status = 'archived', archived_at = now() where id = $1", [
    ids.old,
  ]);
}, 60_000);
afterAll(async () => pg?.close());

const set = (bot: string, related: string[], product = ids.folder!) =>
  setProductLinks(pgliteV4(pg, { botId: bot }), {
    botId: bot,
    productId: product,
    related,
    by: "seller",
  });

describe("с этим берут v4", () => {
  it("отказы: сам с собой, чужой, архивный, повтор, больше трёх", async () => {
    expect(await set(A, [ids.folder!])).toEqual({ ok: false, code: "bad_related" });
    expect(await set(A, [ids.foreign!])).toEqual({ ok: false, code: "bad_related" });
    expect(await set(A, [ids.old!])).toEqual({ ok: false, code: "bad_related" });
    expect(await set(A, [ids.pens!, ids.pens!])).toEqual({ ok: false, code: "bad_related" });
    expect(await set(A, [ids.markers!, ids.pens!, ids.glue!, ids.tape!])).toEqual({
      ok: false,
      code: "too_many",
    });
    expect(await set(B, [ids.markers!])).toEqual({ ok: false, code: "no_product" });
  });

  it("сохранить заменяет список; выдача по порядку", async () => {
    expect(await set(A, [ids.pens!, ids.glue!])).toEqual({ ok: true });
    expect(await set(A, [ids.markers!, ids.pens!])).toEqual({ ok: true });
    expect(await productLinks(pgliteV4(pg, { botId: A }), A, ids.folder!)).toEqual([
      { id: ids.markers, title: "Маркеры" },
      { id: ids.pens, title: "Ручки" },
    ]);
  });

  it("покупатель видит «С этим берут» и открывает маркеры кнопкой", async () => {
    const db = pgliteV4(pg);
    const turn = (data: string, channel: "telegram" | "instagram" = "telegram") =>
      shopTurn(db, {
        botId: A,
        channel,
        chatId: channel === "telegram" ? "9001" : "ig-9001",
        shop,
        memory: emptyMemory(),
        tap: { kind: "button", data },
      });
    const folder = await turn(`open:${ids.folder}`);
    if (folder.delivery?.op !== "send") throw new Error("нет карточки");
    expect(folder.delivery.card.text).toContain("С этим берут: Маркеры, Ручки");
    const plus = folder.delivery.card.buttons.find((b) => b.label === "+ Маркеры");
    expect(plus?.data).toBe(`open:${ids.markers}`);
    const markers = await turn(plus!.data);
    if (markers.delivery?.op !== "send") throw new Error("нет карточки маркеров");
    expect(markers.delivery.card.text.startsWith("Маркеры\n")).toBe(true);

    const direct = await turn(`open:${ids.folder}`, "instagram");
    if (direct.delivery?.op !== "send") throw new Error("нет карточки Direct");
    expect(direct.delivery.card.buttons.length).toBeLessThanOrEqual(3);
    expect(direct.delivery.card.buttons.map((b) => b.label)).toContain("+ Маркеры");
  });

  it("без модуля «Апсейл и кросс-сейл» карточка без «С этим берут» и кнопок «+»", async () => {
    const card = await shopTurn(pgliteV4(pg), {
      botId: A,
      channel: "telegram",
      chatId: "9002",
      shop: { ...shop, modules: { upsell: false } },
      memory: emptyMemory(),
      tap: { kind: "button", data: `open:${ids.folder}` },
    });
    if (card.delivery?.op !== "send") throw new Error("нет карточки");
    expect(card.delivery.card.text).not.toContain("С этим берут");
    expect(card.delivery.card.buttons.some((b) => b.label.startsWith("+ "))).toBe(false);
  });

  it("архивный связанный товар пропадает из карточки", async () => {
    await pg.query(
      "update v4.products set status = 'archived', archived_at = now() where id = $1",
      [ids.pens],
    );
    expect(
      (await productLinks(pgliteV4(pg, { botId: A }), A, ids.folder!)).map((r) => r.title),
    ).toEqual(["Маркеры"]);
  });
});
