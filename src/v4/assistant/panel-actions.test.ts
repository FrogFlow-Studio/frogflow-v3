import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { placeOrder, saveProduct, touchBuyer } from "../core/platform";
import { pgliteV4, v4Db } from "../test/pg";
import { ASSISTANT_ACTIONS, type ActionCtx, undoAssistantAction } from "./actions";

/**
 * Действия, которые раньше всегда отвечали «сделайте в панели» (разбор 21.1, 21.4):
 * модель видела их доступными, а сделать они ничего не могли. Теперь они делают
 * то же, что кнопка панели, той же функцией.
 */
const A = "aaaaaaaa-0000-4000-8000-00000000a211";
let pg: PGlite;
const ctx = (): ActionCtx => ({
  db: pgliteV4(pg, { botId: A }),
  botId: A,
  actor: "admin:owner",
  role: "owner",
  modules: { gift_certificates: true, bundles: true },
});
const act = (name: string) => {
  const a = ASSISTANT_ACTIONS.find((x) => x.name === name);
  if (!a) throw new Error(name);
  return a;
};
let productId = "";
let buyerId = "";

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  const db = pgliteV4(pg, { botId: A });
  const p = await saveProduct(db, { botId: A, title: "Гайд", kind: "file", priceMinor: 500_000 });
  if (!p.ok) throw new Error(p.code);
  productId = p.value;
  buyerId = await touchBuyer(db, {
    botId: A,
    channel: "telegram",
    externalId: "211",
    country: "KZ",
  });
}, 60_000);
afterAll(async () => pg?.close());

describe("действия помощника вместо «сделайте в панели»", () => {
  it("issue_gift: сертификат с номиналом в рублях/тенге; тот же код второй раз — повтор", async () => {
    const r = await act("issue_gift").run(ctx(), {
      code: "GIFT211",
      amount: 5000,
      currency: "kzt",
    });
    expect(r).toMatchObject({
      ok: true,
      data: { code: "GIFT211", face_minor: 500_000, currency: "KZT" },
    });
    const row = await pg.query<{ face_minor: number; balance_minor: number }>(
      "select face_minor, balance_minor from v4.gift_codes where bot_id = $1 and code = 'GIFT211'",
      [A],
    );
    expect(row.rows).toEqual([{ face_minor: 500_000, balance_minor: 500_000 }]);
    expect(
      await act("issue_gift").run(ctx(), { code: "GIFT211", amount: 10, currency: "KZT" }),
    ).toEqual({
      ok: false,
      reason: "duplicate",
    });
    expect(await act("issue_gift").run(ctx(), { code: "G2", amount: 10, currency: "KZT" })).toEqual(
      {
        ok: false,
        reason: "bad_input",
      },
    );
  });

  it("redeem_gift: гасит на неоплаченный заказ покупателя один раз и просит подтверждения", async () => {
    expect(act("redeem_gift").confirm).toBe(true);
    await act("issue_gift").run(ctx(), {
      code: "RED211",
      amount: 1000,
      currency: "KZT",
      buyer_id: buyerId,
    });
    const o = await placeOrder(pgliteV4(pg, { botId: A }), {
      botId: A,
      buyerId,
      country: "KZ",
      productIds: [productId],
      by: "bot",
    });
    if (!o.ok) throw new Error(o.code);
    const input = { code: "RED211", order_id: o.value.id, buyer_id: buyerId };
    expect(await act("redeem_gift").run(ctx(), input)).toEqual({
      ok: true,
      data: { amount_minor: 100_000 },
    });
    expect(await act("redeem_gift").run(ctx(), input)).toEqual({
      ok: false,
      reason: "not_redeemed",
    });
  });

  it("set_notify_prefs: меняет только названные галочки, откат возвращает прежние", async () => {
    const allowed = async (k: string) =>
      (await pg.query<{ v: boolean }>("select v4.notify_allowed($1, $2) v", [A, k])).rows[0]!.v;
    const r = await act("set_notify_prefs").run(ctx(), { stock: false });
    expect(r).toMatchObject({
      ok: true,
      data: { receipts: true, questions: true, orders: true, stock: false },
    });
    expect(await allowed("stock")).toBe(false);
    expect(await allowed("orders")).toBe(true);
    expect(await act("set_notify_prefs").run(ctx(), {})).toEqual({
      ok: false,
      reason: "bad_input",
    });
    if (!r.ok) return;
    const undone = await act("set_notify_prefs").undo!(ctx(), {
      input: {},
      output: r.data,
      before: r.before,
    });
    expect(undone).toBe(true);
    expect(await allowed("stock")).toBe(true);
  });

  it("get_notify_prefs: показывает галочки как есть, снятая видна снятой", async () => {
    expect(await act("get_notify_prefs").run(ctx(), {})).toEqual({
      ok: true,
      data: { receipts: true, questions: true, orders: true, stock: true },
    });
    await act("set_notify_prefs").run(ctx(), { questions: false });
    expect(await act("get_notify_prefs").run(ctx(), {})).toMatchObject({
      data: { questions: false, stock: true },
    });
    await act("set_notify_prefs").run(ctx(), { questions: true });
  });

  it("save_bundle: набор с составом и ценой в рублях/тенге", async () => {
    const r = await act("save_bundle").run(ctx(), {
      title: "Набор 211",
      price: 4500,
      discount: 500,
      currency: "KZT",
      items: [{ product_id: productId, qty: 2 }],
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const id = (r.data as { bundle_id: string }).bundle_id;
    const row = await pg.query<{ title: string; price_minor: number; discount_minor: number }>(
      "select title, price_minor, discount_minor from v4.bundles where id = $1",
      [id],
    );
    expect(row.rows[0]).toEqual({
      title: "Набор 211",
      price_minor: 450_000,
      discount_minor: 50_000,
    });
    const items = await pg.query<{ product_id: string; qty: number }>(
      "select product_id, qty from v4.bundle_items where bundle_id = $1",
      [id],
    );
    expect(items.rows).toEqual([{ product_id: productId, qty: 2 }]);
    expect(
      await act("save_bundle").run(ctx(), {
        title: "Скидка больше цены",
        price: 10,
        discount: 20,
        currency: "KZT",
        items: [{ product_id: productId, qty: 1 }],
      }),
    ).toEqual({ ok: false, reason: "bad_input" });
    expect(
      await act("save_bundle").run(ctx(), {
        title: "x",
        price: 1,
        currency: "KZT",
        items: [{ product_id: "не id", qty: 1 }],
      }),
    ).toEqual({ ok: false, reason: "bad_input" });
  });

  it("откат чужого вида не задевает: undo журнала не находит несуществующую запись", async () => {
    expect(await undoAssistantAction(ctx(), 987654)).toEqual({ ok: false, reason: "not_found" });
  });
});

describe("откат не обещает вернуть сообщение покупателю (21.2)", () => {
  it("действия, которые пишут покупателю, помечены и говорят это в описании", () => {
    const marked = ASSISTANT_ACTIONS.filter((a) => a.sendsToBuyer).map((a) => a.name);
    expect(marked.sort()).toEqual([
      "announce_limited_offer",
      "broadcast",
      "hand_to_courier",
      "offer_to_case",
      "remind_unpaid",
      "reply_case",
      "send_tracking",
    ]);
    for (const a of ASSISTANT_ACTIONS.filter((x) => x.sendsToBuyer)) {
      expect(a.undo).toBeUndefined();
      expect(a.description).toContain("Отменить нельзя: сообщение уже у покупателя.");
    }
  });
});
