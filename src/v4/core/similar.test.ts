import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { placeOrder, saveProduct, touchBuyer } from "./platform";
import { pgliteV4, v4Db } from "../test/pg";
import { defaultSimilarMaterials, setSimilarMaterials, similarMaterials } from "./similar";
import { setProductLinks } from "../seller/product-links";
import { notificationButtons, notificationLine } from "../jobs/notify";
import type { QueuedNotification } from "./cases/cases";

/**
 * «Похожие материалы» (145), как в v3 (core/similar): через N дней после выдачи —
 * текст и до трёх товаров из «С этим берут» купленных; уже купленное, архивное и
 * заказы вне окна [N; N + 3] не берутся; один раз на заказ; у покупателя — только
 * самый новый заказ; ночью, без настройки и заблокированному — нет.
 */
const A = "a5a5a5a5-0000-4000-8000-00000000a145";
const B = "b5b5b5b5-0000-4000-8000-00000000b145";
let pg: PGlite;
const db = (bot = A) => pgliteV4(pg, { botId: bot });
const svc = () => pgliteV4(pg);
const DAY = 86_400_000;
// 12:00 по Алматы (UTC+5).
const NOON = new Date("2027-03-15T07:00:00Z");
let n = 0;
let main = "";
let rel: string[] = [];

async function product(title: string) {
  const p = await saveProduct(db(), { botId: A, title, kind: "file", priceMinor: 100_000 });
  if (!p.ok) throw new Error(p.code);
  await pg.query("update v4.products set status = 'active' where id = $1", [p.value]);
  return p.value;
}

async function buyerWith(name: string | null) {
  const id = await touchBuyer(db(), {
    botId: A,
    channel: "telegram",
    externalId: `sm-${++n}`,
    country: "KZ",
  });
  await pg.query("update v4.buyers set name = $2 where id = $1", [id, name]);
  return id;
}

async function order(buyerId: string, productIds: string[], fulfilledAt: Date | null) {
  const o = await placeOrder(db(), { botId: A, buyerId, country: "KZ", productIds, by: "bot" });
  if (!o.ok) throw new Error(o.code);
  if (fulfilledAt) {
    await pg.query("update v4.orders set status = 'fulfilled' where id = $1", [o.value.id]);
    await pg.query(
      "insert into v4.order_events (bot_id, order_id, kind, created_by, created_at) values ($1, $2, 'fulfilled', 'test', $3)",
      [A, o.value.id, fulfilledAt.toISOString()],
    );
  }
  return o.value.id;
}

const queue = async (now: Date) =>
  Number(
    (await svc().call("queue_similar", { p_bot_id: A, p_now: now.toISOString() }))[0]
      ?.queue_similar,
  );

const sent = async (buyerId: string) =>
  (
    await pg.query<{ order_id: string; params: Record<string, unknown> }>(
      "select order_id, params from v4.notifications where bot_id = $1 and kind = 'similar' and params->>'buyer_id' = $2 order by created_at, id",
      [A, buyerId],
    )
  ).rows;

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
  main = await product("Курс акварели");
  rel = [await product("Кисти"), await product("Бумага"), await product("Краски")];
  const links = await setProductLinks(db(), {
    botId: A,
    productId: main,
    related: rel,
    by: "seller",
  });
  expect(links).toEqual({ ok: true });
}, 60_000);
afterAll(async () => pg.close());

describe("настройка", () => {
  it("по умолчанию выключено, 7 дней; неверное — отказ без записи; чужой магазин — отказ", async () => {
    expect(await similarMaterials(db(), A)).toEqual(defaultSimilarMaterials());
    expect(await setSimilarMaterials(db(), A, { enabled: true, days: 0, text: "x" })).toEqual({
      ok: false,
      code: "similar_bad",
    });
    expect(await setSimilarMaterials(db(), A, { enabled: true, days: 5, text: " " })).toEqual({
      ok: false,
      code: "similar_bad",
    });
    await expect(
      setSimilarMaterials(db(B), A, { enabled: true, days: 5, text: "x" }),
    ).rejects.toThrow();
    expect(await similarMaterials(db(), A)).toEqual(defaultSimilarMaterials());
  });
});

describe("крон", () => {
  it("выключено — ничего; включено — текст с именем и товары, кроме купленного; один раз", async () => {
    const who = await buyerWith("Аня");
    await order(who, [rel[1]!], new Date(NOON.getTime() - 30 * DAY));
    const o = await order(who, [main], new Date(NOON.getTime() - 5 * DAY));
    expect(await queue(NOON)).toBe(0);
    const r = await setSimilarMaterials(db(), A, {
      enabled: true,
      days: 5,
      text: "{name}, к покупке пригодится:",
    });
    expect(r.ok).toBe(true);
    expect(await queue(new Date(NOON.getTime() + 10 * 3_600_000))).toBe(0); // 22:00 — ночь
    expect(await queue(NOON)).toBeGreaterThanOrEqual(1);
    const got = await sent(who);
    expect(got).toHaveLength(1);
    expect(got[0]!.order_id).toBe(o);
    expect(got[0]!.params.text).toBe("Аня, к покупке пригодится:");
    const ids = (got[0]!.params.products as { id: string }[]).map((x) => x.id);
    expect(ids).toEqual([rel[0], rel[2]]);
    await queue(new Date(NOON.getTime() + 3_600_000));
    expect(await sent(who)).toHaveLength(1);
    const q = {
      kind: "similar",
      audience: "buyer",
      params: got[0]!.params,
    } as unknown as QueuedNotification;
    expect(notificationLine(q, "ru")).toBe("Аня, к покупке пригодится:");
    expect(notificationButtons(q, "ru")).toEqual([
      { label: "Кисти", data: `open:${rel[0]}` },
      { label: "Краски", data: `open:${rel[2]}` },
      { label: "🔕 Отписаться", data: "unsub" },
    ]);
  });

  it("вне окна, без подходящих товаров, заблокированному и при заказе новее — нет", async () => {
    const early = await buyerWith("Б");
    await order(early, [main], new Date(NOON.getTime() - 3 * DAY));
    const late = await buyerWith("В");
    await order(late, [main], new Date(NOON.getTime() - 9 * DAY));
    const nothing = await buyerWith("Г");
    await order(nothing, [rel[0]!], new Date(NOON.getTime() - 5 * DAY));
    const blocked = await buyerWith("Д");
    await order(blocked, [main], new Date(NOON.getTime() - 5 * DAY));
    await db().call("block_buyer", {
      p_bot_id: A,
      p_buyer_id: blocked,
      p_reason: "спам",
      p_by: "seller",
    });
    const newer = await buyerWith("Е");
    await order(newer, [main], new Date(NOON.getTime() - 6 * DAY));
    await order(newer, [rel[0]!], new Date(NOON.getTime() - 1 * DAY));
    await queue(NOON);
    for (const b of [early, late, nothing, blocked, newer]) expect(await sent(b)).toEqual([]);
  });

  it("без имени — приветствие на языке покупателя", async () => {
    const anon = await buyerWith(null);
    await order(anon, [main], new Date(NOON.getTime() - 5 * DAY));
    await queue(NOON);
    const got = await sent(anon);
    expect(got).toHaveLength(1);
    const q = {
      kind: "similar",
      audience: "buyer",
      params: got[0]!.params,
    } as unknown as QueuedNotification;
    expect(notificationLine(q, "ru")).toBe("Здравствуйте, к покупке пригодится:");
    expect(notificationLine(q, "en")).toBe("Hello, к покупке пригодится:");
  });
  it("товары тех же категорий — после «С этим берут» (153, как v3)", async () => {
    const book = await product("Книга");
    const pens = await product("Ручки");
    const cat = (
      await pg.query<{ id: string }>(
        "insert into v4.categories (bot_id, name) values ($1, 'Канцелярия') returning id",
        [A],
      )
    ).rows[0]!.id;
    await pg.query(
      "update v4.products set category_ids = array[$1::uuid] where id = any($2::uuid[])",
      [cat, [book, pens]],
    );
    const who = await buyerWith("Оля");
    await order(who, [book], new Date(NOON.getTime() - 5 * DAY));
    await queue(NOON);
    const got = await sent(who);
    expect((got[0]!.params.products as { id: string }[]).map((x) => x.id)).toEqual([pens]);
  });
});
