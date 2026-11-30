import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { placeOrder, saveProduct, touchBuyer } from "@/v4/core/platform";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import { searchV4Panel } from "./v4-search.server";

/**
 * Поиск Ctrl+K v4 (055): заказ по номеру «#N» и «N», по имени покупателя, товар по
 * названию, покупатель по контакту; 5 + «есть ещё» без потерь; «%» в запросе —
 * буква, не «всё»; чужой магазин не находится; без функции — «не подключена».
 */
const A = "a5a5a5a5-0000-4000-8000-000000005501";
const B = "b5b5b5b5-0000-4000-8000-000000005502";
let pg: PGlite;
const ctx = { tenant: { id: A }, db: {} } as unknown as Pick<TenantContext, "db" | "tenant">;
const nos: number[] = [];

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
  const db = pgliteV4(pg, { botId: A });
  const vase = await saveProduct(db, {
    botId: A,
    title: "Ваза синяя",
    kind: "file",
    priceMinor: 1500,
  });
  if (!vase.ok) throw new Error(vase.code);
  for (let i = 1; i <= 7; i++) {
    const p = await saveProduct(db, {
      botId: A,
      title: `Курс ${i}`,
      kind: "file",
      priceMinor: 100,
    });
    if (!p.ok) throw new Error(p.code);
  }
  const dina = await touchBuyer(db, {
    botId: A,
    channel: "telegram",
    externalId: "dina_shop",
    country: "KZ",
    name: "Дина",
  });
  for (let i = 0; i < 3; i++) {
    const o = await placeOrder(db, {
      botId: A,
      buyerId: dina,
      country: "KZ",
      productIds: [vase.value],
      by: "bot",
    });
    if (!o.ok) throw new Error(o.code);
    nos.push(o.value.no);
  }
  const dbB = pgliteV4(pg, { botId: B });
  const other = await saveProduct(dbB, {
    botId: B,
    title: "Ваза чужая",
    kind: "file",
    priceMinor: 1,
  });
  if (!other.ok) throw new Error(other.code);
  await touchBuyer(dbB, {
    botId: B,
    channel: "telegram",
    externalId: "dina_b",
    country: "KZ",
    name: "Дина",
  });
}, 60_000);
afterAll(async () => pg?.close());

describe("поиск панели v4", () => {
  it("заказ по номеру с решёткой и без — первым", async () => {
    const db = pgliteV4(pg, { botId: A });
    for (const q of [`#${nos[1]}`, String(nos[1])]) {
      const r = await searchV4Panel(ctx, q, db);
      if (r.state !== "ready") throw new Error(r.state);
      expect(r.orders.map((o) => o.no)).toEqual([nos[1]]);
      expect(r.orders[0]!.buyerName).toBe("Дина");
      expect(r.orders[0]!.totalMinor).toBe(1500);
    }
  });

  it("имя покупателя: его заказы и он сам; чужая Дина не видна", async () => {
    const r = await searchV4Panel(ctx, "дин", pgliteV4(pg, { botId: A }));
    if (r.state !== "ready") throw new Error(r.state);
    expect(r.orders).toHaveLength(3);
    expect(r.buyers).toHaveLength(1);
    expect(r.buyers[0]!.contacts).toContain("telegram:dina_shop");
  });

  it("покупатель по контакту, товар по названию, чужой товар не виден", async () => {
    const db = pgliteV4(pg, { botId: A });
    const byContact = await searchV4Panel(ctx, "dina_s", db);
    if (byContact.state !== "ready") throw new Error(byContact.state);
    expect(byContact.buyers.map((b) => b.name)).toEqual(["Дина"]);
    const vase = await searchV4Panel(ctx, "ваза", db);
    if (vase.state !== "ready") throw new Error(vase.state);
    expect(vase.products.map((p) => p.title)).toEqual(["Ваза синяя"]);
    expect(vase.products[0]!.priceMinor).toBe(1500);
  });

  it("7 курсов: 5 и «есть ещё»; «%» — не «всё подряд»", async () => {
    const db = pgliteV4(pg, { botId: A });
    const r = await searchV4Panel(ctx, "курс", db);
    if (r.state !== "ready") throw new Error(r.state);
    expect(r.products).toHaveLength(5);
    expect(r.productsMore).toBe(true);
    const pct = await searchV4Panel(ctx, "%", db);
    if (pct.state !== "ready") throw new Error(pct.state);
    expect(pct.products).toEqual([]);
    expect(pct.orders).toEqual([]);
  });

  it("функции нет в базе — «не подключена», не сбой", async () => {
    const db = {
      call: async () => {
        throw new Error("Could not find the function v4.panel_search");
      },
    };
    expect(await searchV4Panel(ctx, "1", db)).toEqual({ state: "not_connected" });
  });
});
