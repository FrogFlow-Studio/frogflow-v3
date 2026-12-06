import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { roleAllows } from "@/core/auth/roles";
import { runShopHook } from "../channels/shop-hook";
import type { CheckoutShop } from "../channels/checkout-card";
import { productCard } from "../channels/card";
import { createOrder, recordPayment } from "../core/money/money";
import { buyerCardText } from "../screens/seller-day";
import { laneOf } from "@/core/tenant/directory";
import { pgliteV4, v4Db } from "../test/pg";
import { NOTIFY_TEXTS, notificationLine } from "../jobs/notify";
import { closeGiveaway, drawGiveaway, enterGiveaway, saveGiveaway } from "../core/giveaways";
import { earnPoints, bundleCard, dealStepText, profitByCurrency, showProfit } from "./milestone";

const A = "a1730000-0000-4000-8000-000000000001";
const OTHER = "b1730000-0000-4000-8000-000000000002";
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });

const shop: CheckoutShop = {
  physical: false,
  flowers: false,
  countries: [
    { id: "KZ", label: { ru: "Казахстан", kk: "Қазақстан", en: "Kazakhstan", uz: "Qozog'iston" } },
  ],
  payMethods: [{ id: "transfer", label: { ru: "Kaspi", kk: "Kaspi", en: "Kaspi", uz: "Kaspi" } }],
  zones: [],
  dates: [],
  minDate: "2026-12-20",
};

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT'), ($2, 'USD')", [
    A,
    OTHER,
  ]);
  await pg.query(
    `create table public.bot_users (
      bot_id uuid, user_key text, loyalty_points integer not null default 0,
      email text, email_confirmed boolean
    )`,
  );
}, 60_000);
afterAll(async () => pg?.close());

async function product(title: string, price: number, cost = 0): Promise<string> {
  const r = await pg.query<{ id: string }>(
    `insert into v4.products (bot_id, title, kind, base_price_minor, cost_minor)
     values ($1, $2, 'file', $3, $4) returning id`,
    [A, title, price, cost],
  );
  return r.rows[0]!.id;
}
async function buyer(): Promise<string> {
  const r = await pg.query<{ id: string }>(
    "insert into v4.buyers (bot_id, country, language) values ($1, 'KZ', 'ru') returning id",
    [A],
  );
  return r.rows[0]!.id;
}

describe("прибыль отдельно от выручки", () => {
  it("тенге и доллары не складываются, себестоимость не попадает в карточку", async () => {
    const pen = await product("Ручка", 10_000, 4_000);
    const who = await buyer();
    const o = await createOrder(db(), {
      botId: A,
      buyerId: who,
      country: "KZ",
      productIds: [pen],
      by: "t",
    });
    if (!o.ok) throw new Error(o.code);
    await recordPayment(db(), {
      botId: A,
      orderId: o.value.id,
      amountMinor: 10_000,
      currency: "KZT",
      method: "manual",
      externalRef: "p-kzt",
      by: "t",
    });
    await recordPayment(db(), {
      botId: A,
      orderId: o.value.id,
      amountMinor: 500,
      currency: "USD",
      method: "manual",
      externalRef: "p-usd",
      by: "t",
    });
    const rows = await profitByCurrency(db(), A);
    const kzt = rows.find((r) => r.currency === "KZT")!;
    const usd = rows.find((r) => r.currency === "USD")!;
    expect(kzt.revenue).toBe(10_000);
    expect(kzt.cost).toBe(4_000);
    expect(kzt.profit).toBe(6_000);
    expect(usd.revenue).toBe(500);
    expect(kzt.profit + usd.profit).not.toBe(kzt.revenue);
    expect(rows.some((r) => r.currency === "KZT+USD")).toBe(false);
    const card = productCard({
      title: "Ручка",
      totalMinor: 10_000,
      currency: "KZT",
      offerId: "ABCDEFGH",
    });
    expect(card.text).not.toContain("40.00");
    expect(card.text).not.toContain("4000");
    expect(showProfit(false)).toBe(false);
    expect(showProfit(true)).toBe(true);
    expect(roleAllows("accountant", "viewer")).toBe(true);
    expect(readFileSync("src/app/admin/v4-money.functions.ts", "utf8")).toContain(
      "requireAdminFinance({ v4: true })",
    );
  });
});

describe("набор", () => {
  it("одна карточка, один заказ, отмена возвращает остаток один раз", async () => {
    const a = await product("Альбом", 5_000, 9_999);
    const b = await product("Кисть", 3_000, 1);
    const who = await buyer();
    const saved = await db().call("save_bundle", {
      p_bot_id: A,
      p_title: "Набор художника",
      p_price_minor: 7_000,
      p_discount_minor: 1_000,
      p_currency: "KZT",
      p_items: [
        { product_id: a, qty: 1 },
        { product_id: b, qty: 2 },
      ],
    });
    const bundleId = String(saved[0]!.save_bundle);
    const sent: { text: string; buttons: string[] }[] = [];
    const card = bundleCard({
      title: "Набор художника",
      items: ["Альбом", "Кисть"],
      priceMinor: 7_000,
      discountMinor: 1_000,
      currency: "KZT",
      bundleId,
    });
    sent.push({ text: card.text, buttons: card.buttons.map((x) => x.data) });
    expect(sent[0]!.text).toContain("Набор художника");
    expect(sent[0]!.text).toContain("Скидка набора");
    expect(sent[0]!.text).not.toContain("9999");
    expect(sent[0]!.buttons).toEqual([`bundle:${bundleId}`]);
    for (const lang of ["ru", "kk", "en", "uz"] as const) {
      const line = bundleCard({
        title: "Набор",
        items: ["Альбом"],
        priceMinor: 100,
        discountMinor: 10,
        currency: "KZT",
        bundleId,
        lang,
      });
      expect(line.text.length).toBeGreaterThan(0);
      expect(line.buttons[0]!.label.length).toBeGreaterThan(0);
    }
    const first = await db().call("buy_bundle", {
      p_bot_id: A,
      p_buyer_id: who,
      p_bundle_id: bundleId,
      p_created_by: "bot",
    });
    const again = await db().call("buy_bundle", {
      p_bot_id: A,
      p_buyer_id: who,
      p_bundle_id: bundleId,
      p_created_by: "bot",
    });
    expect(again[0]!.buy_bundle).toBe(first[0]!.buy_bundle);
    const orders = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.orders where bot_id = $1 and bundle_id = $2",
      [A, bundleId],
    );
    expect(orders.rows[0]!.n).toBe(1);
    const orderId = String(first[0]!.buy_bundle);
    // Через общий создатель заказа (087): номер, страна покупателя, цена набора.
    const made = await pg.query<{
      no: number;
      country: string;
      subtotal_minor: string;
      promo_discount_minor: string;
      total_minor: string;
      currency: string;
    }>(
      "select no, country, subtotal_minor::text, promo_discount_minor::text, total_minor::text, currency from v4.orders where id = $1",
      [orderId],
    );
    expect(made.rows[0]).toMatchObject({
      country: "KZ",
      subtotal_minor: "7000",
      promo_discount_minor: "1000",
      total_minor: "6000",
      currency: "KZT",
    });
    const events = await pg.query<{ kind: string }>(
      "select kind from v4.order_events where order_id = $1 order by id",
      [orderId],
    );
    expect(events.rows.map((e) => e.kind)).toEqual(["created", "promo"]);
    await db().call("cancel_bundle", { p_bot_id: A, p_order_id: orderId, p_by: "seller" });
    await db().call("cancel_bundle", { p_bot_id: A, p_order_id: orderId, p_by: "seller" });
    const stock = await pg.query<{ qty: number }>(
      `select coalesce(sum(delta), 0)::int qty from v4.stock_moves
        where bot_id = $1 and product_id = $2`,
      [A, b],
    );
    expect(stock.rows[0]!.qty).toBe(0);
  });

  it("набор с товаром, снятым с продажи, или в чужой валюте заказа не создаёт (087)", async () => {
    const off = await product("Снятый", 1_000, 5);
    await pg.query(
      "update v4.products set status = 'archived', archived_at = now() where id = $1",
      [off],
    );
    const who = await buyer();
    const saved = await db().call("save_bundle", {
      p_bot_id: A,
      p_title: "Со снятым",
      p_price_minor: 1_000,
      p_discount_minor: 0,
      p_currency: "KZT",
      p_items: [{ product_id: off, qty: 1 }],
    });
    await expect(
      db().call("buy_bundle", {
        p_bot_id: A,
        p_buyer_id: who,
        p_bundle_id: String(saved[0]!.save_bundle),
        p_created_by: "bot",
      }),
    ).rejects.toThrow(/product_unavailable/);
    const ok = await product("Живой", 1_000, 5);
    const usd = await db().call("save_bundle", {
      p_bot_id: A,
      p_title: "В долларах",
      p_price_minor: 1_000,
      p_discount_minor: 0,
      p_currency: "USD",
      p_items: [{ product_id: ok, qty: 1 }],
    });
    await expect(
      db().call("buy_bundle", {
        p_bot_id: A,
        p_buyer_id: who,
        p_bundle_id: String(usd[0]!.save_bundle),
        p_created_by: "bot",
      }),
    ).rejects.toThrow(/bundle_currency/);
    const left = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.orders where bot_id = $1 and buyer_id = $2",
      [A, who],
    );
    expect(left.rows[0]!.n).toBe(0);
  });
});

describe("баллы", () => {
  it("прибавляются за оплаченный заказ в книгу баллов v4, public не трогают, два события — одна прибавка", async () => {
    await pg.query(
      "insert into public.bot_users (bot_id, user_key, loyalty_points, email, email_confirmed) values ($1, 'u1', 10, null, null)",
      [A],
    );
    const pen = await product("Блокнот", 2_000);
    const who = await buyer();
    const open = await createOrder(db(), {
      botId: A,
      buyerId: who,
      country: "KZ",
      productIds: [pen],
      by: "t",
    });
    if (!open.ok) throw new Error(open.code);
    expect(
      await earnPoints(db(), {
        botId: A,
        orderId: open.value.id,
        delta: 5,
        emailConfirmed: null,
      }),
    ).toBe(0);
    await recordPayment(db(), {
      botId: A,
      orderId: open.value.id,
      amountMinor: 2_000,
      currency: "KZT",
      method: "manual",
      externalRef: "pts-1",
      by: "t",
    });
    expect(
      await earnPoints(db(), {
        botId: A,
        orderId: open.value.id,
        delta: 5,
        emailConfirmed: false,
      }),
    ).toBe(0);
    expect(
      await earnPoints(db(), {
        botId: A,
        orderId: open.value.id,
        delta: 5,
        emailConfirmed: true,
      }),
    ).toBe(5);
    expect(
      await earnPoints(db(), {
        botId: A,
        orderId: open.value.id,
        delta: 5,
        emailConfirmed: true,
      }),
    ).toBe(0);
    const balance = await pg.query<{ b: number }>("select v4.points_balance($1, $2) b", [A, who]);
    expect(balance.rows[0]!.b).toBe(5);
    // v4 схему v3 не пишет: поле v1 осталось как было (2.13).
    const untouched = await pg.query<{ loyalty_points: number }>(
      "select loyalty_points from public.bot_users where user_key = 'u1'",
    );
    expect(untouched.rows[0]!.loyalty_points).toBe(10);
    const seen: string[] = [];
    const text = buyerCardText({
      orders: 1,
      blocked: false,
      language: "ru",
      channel: "telegram",
      points: 15,
    });
    seen.push(text);
    expect(seen[0]).toContain("Баллы: 15");
    expect(
      buyerCardText({
        orders: 1,
        blocked: false,
        language: "ru",
        channel: "telegram",
        points: 15,
        lang: "en",
      }),
    ).toContain("Points: 15");
  });
});

describe("сделка, розыгрыш, блокировка", () => {
  it("сделка одна, шаг доходит до покупателя, реквизиты не меняются", async () => {
    const pen = await product("Холст", 4_000);
    const who = await buyer();
    await pg.query(
      "insert into v4.payment_methods (bot_id, kind, country, currency, details) values ($1, 'transfer', 'KZ', 'KZT', 'Kaspi 1')",
      [A],
    );
    const first = await db().call("open_deal", { p_bot_id: A, p_buyer_id: who, p_product_id: pen });
    const second = await db().call("open_deal", {
      p_bot_id: A,
      p_buyer_id: who,
      p_product_id: pen,
    });
    expect(second[0]!.open_deal).toBe(first[0]!.open_deal);
    const list = await db().call("list_deals", { p_bot_id: A });
    const deals = list[0]!.list_deals as unknown[];
    expect(deals.length).toBeGreaterThanOrEqual(1);
    const step = await db().call("move_deal", {
      p_bot_id: A,
      p_deal_id: first[0]!.open_deal,
      p_step: "счёт",
    });
    const sent = [{ text: dealStepText(String(step[0]!.move_deal), "ru"), buttons: ["human"] }];
    expect(sent[0]!.text).toContain("счёт");
    expect(dealStepText("счёт", "kk")).not.toBe(dealStepText("счёт", "en"));
    const details = await pg.query<{ details: string }>(
      "select details from v4.payment_methods where bot_id = $1",
      [A],
    );
    expect(details.rows[0]!.details).toBe("Kaspi 1");
    expect(roleAllows("manager", "manager")).toBe(true);
    expect(roleAllows("accountant", "manager")).toBe(false);
    expect(readFileSync("migrations/v4/073-milestone.sql", "utf8")).not.toMatch(
      /холст с узлами|canvas/i,
    );
  });

  it("розыгрыш: одно сообщение победителю, неоплаченный не побеждает, чужой магазин не видит", async () => {
    const pen = await product("Приз", 1_000);
    const paidWho = await buyer();
    const unpaid = await buyer();
    const g = await saveGiveaway(
      db(),
      A,
      {
        title: "Весна",
        prize: "Ручка",
        endsAt: new Date(Date.now() + 86_400_000).toISOString(),
        winners: 2,
        requirePaid: true,
      },
      "seller",
    );
    if (!g.ok) throw new Error(g.reason);
    for (const who of [paidWho, unpaid])
      expect(await enterGiveaway(db(), { botId: A, giveawayId: g.id, buyerId: who })).toBe(
        "entered",
      );
    const paid = await createOrder(db(), {
      botId: A,
      buyerId: paidWho,
      country: "KZ",
      productIds: [pen],
      by: "t",
    });
    if (!paid.ok) throw new Error(paid.code);
    await createOrder(db(), {
      botId: A,
      buyerId: unpaid,
      country: "KZ",
      productIds: [pen],
      by: "t",
    });
    await recordPayment(db(), {
      botId: A,
      orderId: paid.value.id,
      amountMinor: 1_000,
      currency: "KZT",
      method: "manual",
      externalRef: "raffle-pay",
      by: "t",
    });
    expect(await closeGiveaway(db(), A, g.id)).toBe(true);
    const [first, again] = await Promise.all([
      drawGiveaway(db(), { botId: A, id: g.id, staff: [] }),
      drawGiveaway(db(), { botId: A, id: g.id, staff: [] }),
    ]);
    if (!first.ok || !again.ok) throw new Error("draw");
    expect(first.value.result.winners).toEqual([paidWho]);
    expect(again.value.result.winners).toEqual([paidWho]);
    const sent = await pg.query<{ n: string }>(
      "select count(*)::text n from v4.notifications where bot_id = $1 and kind = 'giveaway_won'",
      [A],
    );
    expect(sent.rows[0]!.n).toBe("1");
    expect(laneOf("v2") === "v4").toBe(false);
    const outsider = await drawGiveaway(pgliteV4(pg, { botId: OTHER }), {
      botId: OTHER,
      id: g.id,
      staff: [],
    });
    expect(outsider).toEqual({ ok: false, code: "bad_status" });
  });

  it("ссылка розыгрыша в боте: участие один раз, ответ на языке покупателя, без модуля — обычный /start", async () => {
    const g = await saveGiveaway(
      db(),
      A,
      {
        title: "Лето",
        prize: "Сертификат",
        conditions: "Подписка на канал",
        endsAt: new Date(Date.now() + 86_400_000).toISOString(),
        winners: 1,
      },
      "seller",
    );
    if (!g.ok) throw new Error(g.reason);
    const sent: string[] = [];
    const start = (eventId: string, chatId: string, mods?: CheckoutShop["modules"]) =>
      runShopHook(db(), {
        botId: A,
        shop: { ...shop, ...(mods ? { modules: mods } : {}) },
        event: {
          eventId,
          channel: "telegram",
          chatId,
          tap: { kind: "start", payload: `gw_${g.id}` },
        },
        send: async (m) => {
          sent.push(m.text);
          return { outcome: "sent", messageId: "m1" };
        },
      });
    await start("gw-1", "gw-chat", { giveaways: true });
    expect(sent.at(-1)).toContain("Вы участвуете в розыгрыше «Лето»");
    expect(sent.at(-1)).toContain("Подписка на канал");
    await start("gw-2", "gw-chat", { giveaways: true });
    expect(sent.at(-1)).toContain("уже участвуете");
    await start("gw-3", "gw-other", { shop: true });
    expect(sent.at(-1)).not.toContain("розыгрыш");
    const entries = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.giveaway_entries where giveaway_id = $1",
      [g.id],
    );
    expect(entries.rows[0]!.n).toBe(1);
    const won = notificationLine(
      {
        id: 1,
        botId: A,
        audience: "buyer",
        urgency: "now",
        kind: "giveaway_won",
        caseId: null,
        orderId: null,
        params: {
          title: "Лето",
          prize: "Сертификат",
          code: "GW12AB34CD",
          percent: 20,
          until: "2026-12-31T00:00:00Z",
        },
      } as unknown as Parameters<typeof notificationLine>[0],
      "ru",
    );
    expect(won).toContain("Вы выиграли розыгрыш «Лето»");
    expect(won).toContain("GW12AB34CD");
    expect(won).toContain("20%");
    for (const lang of ["kk", "en", "uz"] as const)
      expect(NOTIFY_TEXTS.giveawayWon[lang]).not.toBe(NOTIFY_TEXTS.giveawayWon.ru);
  });

  it("блок закрывает каталог, снятие открывает, история заказов на месте", async () => {
    const title = "Секретный";
    await product(title, 1_500);
    const sent: { text: string; buttons: string[] }[] = [];
    let buyerId = "";
    const say = async (eventId: string) => {
      const before = sent.length;
      const turn = await runShopHook(db(), {
        botId: A,
        shop,
        event: { eventId, channel: "telegram", chatId: "blk-1", tap: { kind: "start" } },
        send: async (m) => {
          sent.push({ text: m.text, buttons: m.buttons.map((b) => b.data) });
          return { outcome: "sent", messageId: "m1" };
        },
      });
      buyerId = turn.memory.buyerId ?? buyerId;
      return sent.slice(before);
    };
    const open = await say("blk-open");
    expect(open[0]!.text).toMatch(/1\//);
    const who = await buyer();
    const kept = await createOrder(db(), {
      botId: A,
      buyerId: who,
      country: "KZ",
      productIds: [await product("Старый", 100)],
      by: "t",
    });
    if (!kept.ok) throw new Error(kept.code);
    const beforeOrders = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.orders where buyer_id = $1",
      [who],
    );
    await db().call("block_buyer", {
      p_bot_id: A,
      p_buyer_id: buyerId,
      p_reason: "спам",
      p_by: "admin:anna",
    });
    const refused = await say("blk-no");
    expect(refused[0]!.text).toContain("каталог");
    expect(refused[0]!.text).not.toMatch(/1\//);
    expect(refused[0]!.buttons).toEqual(["human"]);
    const log = await pg.query<{ actor: string; detail: string }>(
      "select actor, detail from v4.team_log where bot_id = $1 and action = 'block' and buyer_id = $2",
      [A, buyerId],
    );
    expect(log.rows[0]).toEqual({ actor: "admin:anna", detail: "спам" });
    await db().call("unblock_buyer", { p_bot_id: A, p_buyer_id: buyerId, p_by: "admin:anna" });
    const back = await say("blk-yes");
    expect(back[0]!.text).toMatch(/1\//);
    const afterOrders = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.orders where buyer_id = $1",
      [who],
    );
    expect(afterOrders.rows[0]!.n).toBe(beforeOrders.rows[0]!.n);
  });

  it("один блок: заблокированный при переносе из v3 не видит каталог, блок панели видит ИИ, снятие снимает оба (090)", async () => {
    await product("Для переноса", 700);
    const sent: { text: string; buttons: string[] }[] = [];
    const turn = (eventId: string, chatId: string) =>
      runShopHook(db(), {
        botId: A,
        shop,
        event: { eventId, channel: "telegram", chatId, tap: { kind: "start" } },
        send: async (m) => {
          sent.push({ text: m.text, buttons: m.buttons.map((b) => b.data) });
          return { outcome: "sent", messageId: "m3" };
        },
      });
    const first = await turn("mv-1", "moved-1");
    const moved = first.memory.buyerId!;
    // Так перенос (022) переносит блок v3: только поле buyers.blocked_at.
    await pg.query("update v4.buyers set blocked_at = now(), blocked_by = 'v3' where id = $1", [
      moved,
    ]);
    await turn("mv-2", "moved-1");
    expect(sent.at(-1)!.buttons).toEqual(["human"]);
    expect(sent.at(-1)!.text).not.toMatch(/1\//);
    await db().call("unblock_buyer", { p_bot_id: A, p_buyer_id: moved, p_by: "admin:anna" });
    await turn("mv-3", "moved-1");
    expect(sent.at(-1)!.text).toMatch(/1\//);
    // Блок из панели виден и ИИ-продавцу (agent_buyer_state смотрит buyers.blocked_at).
    await db().call("block_buyer", {
      p_bot_id: A,
      p_buyer_id: moved,
      p_reason: "спам",
      p_by: "admin:anna",
    });
    const state = await pg.query<{ s: { blocked: boolean } }>(
      "select v4.agent_buyer_state($1, $2) s",
      [A, moved],
    );
    expect(state.rows[0]!.s.blocked).toBe(true);
  });

  it("блок действует на кнопках и словах, не только на /start; «написать продавцу» открыта", async () => {
    await product("Кнопочный", 900);
    const sent: { text: string; buttons: string[] }[] = [];
    const turn = async (
      eventId: string,
      tap: Parameters<typeof runShopHook>[1]["event"]["tap"],
    ) => {
      const before = sent.length;
      const r = await runShopHook(db(), {
        botId: A,
        shop,
        event: { eventId, channel: "telegram", chatId: "blk-2", tap },
        send: async (m) => {
          sent.push({ text: m.text, buttons: m.buttons.map((b) => b.data) });
          return { outcome: "sent", messageId: "m2" };
        },
      });
      return { r, out: sent.slice(before) };
    };
    const first = await turn("blk2-open", { kind: "start" });
    const buyerId = first.r.memory.buyerId!;
    await db().call("block_buyer", {
      p_bot_id: A,
      p_buyer_id: buyerId,
      p_reason: "спам",
      p_by: "admin:anna",
    });
    const next = await turn("blk2-next", { kind: "button", data: "next" });
    expect(next.out[0]!.buttons).toEqual(["human"]);
    expect(next.out[0]!.text).not.toMatch(/1\//);
    const word = await turn("blk2-word", { kind: "text", text: "1" });
    expect(word.out).toEqual([]);
    const human = await turn("blk2-human", { kind: "button", data: "human" });
    expect(human.out[0]?.buttons ?? []).not.toEqual(["human"]);
  });

  it("/start с меткой: источник один раз, ref_ — приглашение, p_<товар> — карточка", async () => {
    const id = await product("По ссылке", 2_500);
    const sent: { text: string; buttons: string[] }[] = [];
    const start = async (chatId: string, eventId: string, text: string) => {
      const before = sent.length;
      const { startTap } = await import("../channels/shop-hook");
      const r = await runShopHook(db(), {
        botId: A,
        shop,
        event: { eventId, channel: "telegram", chatId, tap: startTap(text) },
        send: async (m) => {
          sent.push({ text: m.text, buttons: m.buttons.map((b) => b.data) });
          return { outcome: "sent", messageId: `m-${eventId}` };
        },
      });
      return { buyerId: r.memory.buyerId!, out: sent.slice(before) };
    };
    const inviter = await start("7001", "st-1", "/start src_vesna");
    await start("7001", "st-2", "/start src_leto");
    const src = await pg.query<{ first_source: string }>(
      "select first_source from v4.buyers where id = $1",
      [inviter.buyerId],
    );
    expect(src.rows[0]!.first_source).toBe("src_vesna");

    const friend = await start("7002", "st-3", "/start ref_7001");
    const self = await start("7001", "st-4", "/start ref_7001");
    const refs = await pg.query<{ friend_id: string; referrer_id: string }>(
      "select friend_id, referrer_id from v4.referrals where bot_id = $1",
      [A],
    );
    expect(refs.rows).toEqual([{ friend_id: friend.buyerId, referrer_id: inviter.buyerId }]);
    expect(self.out.length).toBeGreaterThan(0);

    const card = await start("7003", "st-5", `/start p_${id}`);
    expect(card.out[0]!.text).toContain("По ссылке");
    expect(card.out[0]!.buttons[0]).toMatch(/^offer:/);

    const { startTap } = await import("../channels/shop-hook");
    expect(startTap("/start")).toEqual({ kind: "start" });
    expect(startTap("/start весна")).toEqual({ kind: "start" });
  });
});
