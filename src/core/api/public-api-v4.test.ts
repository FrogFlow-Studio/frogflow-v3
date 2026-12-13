import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import { saveProduct } from "@/v4/core/platform";
import { handleV4Api, parseProductPatch } from "./public-api-v4";

/**
 * PATCH /api/v1/products/<id> у магазина на v4 (129, этап 9.9), как в v3: остаток
 * (null — без склада), цена, «в продаже» у варианта; ключ «только чтение» — 403;
 * отказ — до любой записи.
 */
const A = "a0a0a0a0-0000-4000-8000-00000000a129";
const B = "b0b0b0b0-0000-4000-8000-00000000a129";
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });
const url = new URL("https://x/api/v1/products");
let top = "";
let variant = "";

const patch = (id: string, body: unknown, scope = "write") =>
  handleV4Api(db(), A, "PATCH", ["products", id], url, {
    scope,
    body: async () => (typeof body === "string" ? body : JSON.stringify(body)),
  });

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT'), ($2, 'KZT')", [
    A,
    B,
  ]);
  const p = await saveProduct(db(), {
    botId: A,
    title: "Футболка",
    kind: "file",
    priceMinor: 500_000,
  });
  if (!p.ok) throw new Error(p.code);
  top = p.value;
  variant = String(
    (
      await db().call("save_variant", {
        p_bot_id: A,
        p_parent_id: top,
        p_label: "M",
        p_price_minor: 520_000,
      })
    )[0]?.save_variant,
  );
}, 60_000);
afterAll(async () => pg.close());

describe("PATCH товара v4 через API", () => {
  it("ключ «только чтение» — 403, ничего не меняется", async () => {
    expect(await patch(top, { price: 1 }, "read")).toEqual({
      status: 403,
      body: { error: "read_only_key" },
    });
  });

  it("остаток и цена основного товара; null — без склада", async () => {
    const r = await patch(top, { stock: 7, price: 4500.5 });
    expect(r).toEqual({
      status: 200,
      body: {
        product: {
          id: top,
          parent_id: null,
          name: "Футболка",
          price: 4500.5,
          active: true,
          stock: 7,
        },
      },
    });
    // Повтор того же — то же самое (пересчёт, а не приход).
    expect((await patch(top, { stock: 7 })).body).toMatchObject({ product: { stock: 7 } });
    const moves = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.stock_moves where bot_id = $1 and product_id = $2 and created_by = 'api'",
      [A, top],
    );
    expect(moves.rows[0]!.n).toBe(1);
    expect((await patch(top, { stock: null })).body).toMatchObject({ product: { stock: null } });
  });

  it("вариант: цена и «снять с продажи»; основной — active 409; отказ раньше записи", async () => {
    expect((await patch(variant, { price: 6000, active: false })).body).toMatchObject({
      product: { id: variant, parent_id: top, price: 6000, active: false },
    });
    expect((await patch(variant, { active: true })).body).toMatchObject({
      product: { active: true },
    });
    expect(await patch(top, { price: 1, active: false })).toEqual({
      status: 409,
      body: { error: "active_not_on_v4" },
    });
    expect((await patch(top, { stock: 0 })).body).toMatchObject({ product: { price: 4500.5 } });
    expect((await patch(variant, { stock: null })).status).toBe(409);
  });

  it("чужой и несуществующий товар — 404; плохое тело — 400", async () => {
    const other = await saveProduct(pgliteV4(pg, { botId: B }), {
      botId: B,
      title: "Чужой",
      kind: "file",
      priceMinor: 100,
    });
    if (!other.ok) throw new Error(other.code);
    expect((await patch(other.value, { price: 1 })).status).toBe(404);
    expect((await patch("not-a-uuid", { price: 1 })).status).toBe(404);
    expect((await patch(top, "{")).body).toEqual({ error: "bad_json" });
    expect(parseProductPatch("{}")).toMatchObject({ ok: false, answer: { status: 400 } });
    expect(parseProductPatch('{"stock": -1}')).toMatchObject({
      ok: false,
      answer: { body: { error: "bad_stock" } },
    });
    expect(parseProductPatch('{"price": "1"}')).toMatchObject({
      ok: false,
      answer: { body: { error: "bad_price" } },
    });
  });
});

describe("покупатели и один заказ v4 через API (151)", () => {
  const get = (parts: string[], q = "") =>
    handleV4Api(db(), A, "GET", parts, new URL(`https://x/api/v1/${parts.join("/")}${q}`));

  it("покупатели страницами по id, каналы и баллы; один заказ по номеру и uuid", async () => {
    const { placeOrder } = await import("@/v4/core/platform");
    const buyers: string[] = [];
    for (const [i, ext] of ["t151a", "t151b", "t151c"].entries()) {
      const b = (
        await pg.query<{ id: string }>(
          "insert into v4.buyers (bot_id, name, language) values ($1, $2, 'ru') returning id",
          [A, `Покупатель ${i}`],
        )
      ).rows[0]!.id;
      await pg.query(
        "insert into v4.buyer_channels (bot_id, channel, external_id, buyer_id) values ($1, 'telegram', $2, $3)",
        [A, ext, b],
      );
      buyers.push(b);
    }
    buyers.sort();
    const first = await get(["customers"], "?limit=2");
    expect(first.status).toBe(200);
    const body = first.body as {
      customers: { id: string; channels: unknown[]; points: number }[];
      next_after: string | null;
    };
    expect(body.customers.map((c) => c.id)).toEqual(buyers.slice(0, 2));
    expect(body.customers[0]!.channels).toHaveLength(1);
    expect(body.next_after).toBe(buyers[1]);
    const rest = (await get(["customers"], `?limit=2&after=${body.next_after}`)).body as {
      customers: { id: string }[];
      next_after: string | null;
    };
    expect(rest.customers.map((c) => c.id)).toEqual([buyers[2]]);
    expect(rest.next_after).toBeNull();
    expect((await get(["customers"], "?after=nope")).status).toBe(400);

    const o = await placeOrder(db(), {
      botId: A,
      buyerId: buyers[0]!,
      country: "KZ",
      productIds: [variant],
      by: "bot",
    });
    if (!o.ok) throw new Error(o.code);
    const byNo = await get(["orders", String(o.value.no)]);
    expect(byNo).toMatchObject({
      status: 200,
      body: { order: { id: o.value.id, no: o.value.no, money_state: "unpaid" } },
    });
    expect((await get(["orders", o.value.id])).body).toEqual(byNo.body);
    expect((await get(["orders", "999999"])).status).toBe(404);
    expect((await get(["orders", "abc"])).status).toBe(404);
    // Чужой магазин заказ не видит.
    const foreign = await handleV4Api(
      pgliteV4(pg, { botId: B }),
      B,
      "GET",
      ["orders", String(o.value.no)],
      new URL("https://x/api/v1/orders/1"),
    );
    expect(foreign.status).toBe(404);
  });
});
