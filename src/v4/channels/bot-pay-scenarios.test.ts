import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TelegramApi, TgResult } from "@/channels/telegram/api";
import type { SendResult } from "@/channels/zernio/api.server";
import type { RobokassaConfig } from "@/core/payments/robokassa";
import { todayInTz } from "@/core/fulfillment/pure";
import type { Tenant } from "@/core/tenant/types";
import { decideReceipt, expireOrders } from "../core/money/money";
import { setProofEta } from "../core/proof-eta";
import { moveStock } from "../core/platform";
import { runV4Cron, type V4CronDeps } from "../jobs/cron.server";
import { caseAction } from "../screens/actions";
import { pgliteV4, v4Db } from "../test/pg";
import { orderActOf } from "./card";
import type { CheckoutShop } from "./checkout-card";
import { applyVerifiedGateway } from "./gateway.server";
import { payLinker, type PayLinkDeps } from "./pay-link.server";
import { buttonShop, runShopHook, v4ShopFacts, type CardPost, type ShopEvent } from "./shop-hook";

/**
 * Бот + оплата шлюзом целиком, пока нет сервера (разбор готовности 14.12):
 * покупатель заказывает в Telegram кнопками, деньги приходят уведомлением
 * шлюза после проверки подписи, материал уходит задачей «jobs» в подставной
 * Telegram. Проверяем то, что видит покупатель, и строки в базе.
 */

const S = "c8c8c8c8-0000-4000-8000-000000000501";
const today = todayInTz("Asia/Almaty");
const later = new Date(Date.parse(`${today}T00:00:00Z`) + 3 * 86_400_000)
  .toISOString()
  .slice(0, 10);
const courses = { vertical: "courses" } as unknown as Pick<Tenant, "vertical">;
const rk: RobokassaConfig = {
  login: "shop",
  pass1: "p1",
  pass2: "p2",
  testMode: true,
  region: "kz",
};
const linkDeps: PayLinkDeps = {
  robokassa: async (cur) => (cur === "KZT" ? { ready: true, ...rk } : { ready: false }),
  prodamus: async () => ({ ready: false }),
  kaspi: async () => ({ ready: false }),
};

let pg: PGlite;
let guide = "";

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [S]);
  await pg.query(
    "insert into v4.payment_methods (bot_id, kind, country, currency, details) values ($1, 'robokassa', null, 'KZT', '')",
    [S],
  );
  guide = (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor, physical) values ($1, 'Гайд', 'file', 1500000, false) returning id",
      [S],
    )
  ).rows[0]!.id;
}, 60_000);
afterAll(async () => pg.close());

type Seen = { text: string; data: string[] };

async function shopOf(): Promise<CheckoutShop> {
  const facts = await v4ShopFacts(pgliteV4(pg, { botId: S }), S);
  return buttonShop(courses, facts, { pickup: true, delivery: true, zones: [], dates: [], today });
}

function chat(shop: CheckoutShop, chatId: string) {
  const seen: Seen[] = [];
  const send = async (m: CardPost) => {
    seen.push({ text: m.text, data: m.buttons.map((b) => orderActOf(b.data)?.act ?? b.data) });
    return { outcome: "sent" as const, messageId: `m${seen.length}` };
  };
  const payLink = payLinker({ appUrl: "https://frogflow.tech", tenant: { id: S } }, linkDeps);
  let n = 0;
  const tap = (t: ShopEvent["tap"]) => {
    n += 1;
    return runShopHook(pgliteV4(pg, { botId: S }), {
      botId: S,
      shop,
      send,
      payLink,
      event: { eventId: `${chatId}-${n}`, channel: "telegram", chatId, windowOpen: true, tap: t },
    });
  };
  return {
    seen,
    tap,
    press: (data: string) => tap({ kind: "button", data }),
    last: () => seen.at(-1)!,
  };
}

/** Заказ гайда кнопками до карточки с «Оплатить»; id заказа — из ссылки шлюза. */
async function order(chatId: string) {
  const c = chat(await shopOf(), chatId);
  await c.tap({ kind: "start" });
  await c.press(`open:${guide}`);
  await c.press("lang:ru");
  await c.press("country:KZ");
  await c.press("pay:robokassa");
  const no = Number(c.last().text.match(/№(\d+)/)![1]);
  const id = (
    await pg.query<{ id: string }>("select id from v4.orders where bot_id = $1 and no = $2", [
      S,
      no,
    ])
  ).rows[0]!.id;
  return { c, no, id };
}

const pay = (orderId: string, amountMinor: number, ref: string) =>
  applyVerifiedGateway(pgliteV4(pg, { botId: S }), S, "robokassa", {
    v4_order_id: orderId,
    amount_minor: amountMinor,
    currency: "KZT",
    external_ref: ref,
  });

const status = async (orderId: string) =>
  (await pg.query<{ status: string }>("select status from v4.orders where id = $1", [orderId]))
    .rows[0]!.status;
const accessOf = async (orderId: string) =>
  (
    await pg.query<{ n: number; live: number }>(
      "select count(*)::int n, count(*) filter (where status = 'active')::int live from v4.access where order_id = $1",
      [orderId],
    )
  ).rows[0]!;
const casesOf = async (orderId: string) =>
  (
    await pg.query<{ kind: string }>(
      "select kind from v4.cases where bot_id = $1 and order_id = $2 order by kind",
      [S, orderId],
    )
  ).rows.map((r) => r.kind);

type Tg = { chat: string; text: string };
function cronDeps(tg: Tg[]): V4CronDeps {
  const api: TelegramApi = {
    call: async <X>(_method: string, p?: unknown) => {
      const x = p as { chat_id: string; text?: string; caption?: string };
      tg.push({ chat: String(x.chat_id), text: x.text ?? x.caption ?? "" });
      return { ok: true, result: { message_id: 9 } } as TgResult<X>;
    },
    fileUrl: (f) => f,
  };
  return {
    db: pgliteV4(pg),
    botIds: [S],
    shops: async () => [
      {
        botId: S,
        telegram: api,
        zernio: { instagram: null, whatsapp: null },
        sellerChatIds: [],
        sellerLang: "ru",
      },
    ],
    appUrl: "https://frogflow.tech",
    operator: null,
    sendInbox: async (): Promise<SendResult> => ({ ok: true }),
  };
}

describe("бот + шлюз: от кнопки до материала", () => {
  it("оплата → «Оплачено» в чате, материал одним сообщением; повтор уведомления и крона не дублирует", async () => {
    const { c, id } = await order("tg-s1");
    expect(c.last().text).not.toMatch(/Оплачено:/);
    expect(await pay(id, 1_500_000, "rk-1")).toBe("recorded");
    expect(await pay(id, 1_500_000, "rk-1")).toBe("recorded");
    const ledger = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.ledger where order_id = $1 and kind = 'payment'",
      [id],
    );
    expect(ledger.rows[0]!.n).toBe(1);
    expect(await status(id)).toBe("fulfilled");
    expect(await accessOf(id)).toEqual({ n: 1, live: 1 });

    await c.tap({ kind: "refresh" });
    expect(c.last().text).toMatch(/Оплачено: 15000\.00 KZT/);
    expect(c.last().data).not.toContain("paynow");

    const tg: Tg[] = [];
    await runV4Cron("jobs", cronDeps(tg));
    const mine = tg.filter((m) => m.chat === "tg-s1");
    expect(mine).toHaveLength(1);
    expect(mine[0]!.text).toMatch(/https:\/\/frogflow\.tech\/c\/[^/]+\/\S+/);
    await runV4Cron("jobs", cronDeps(tg));
    expect(tg.filter((m) => m.chat === "tg-s1")).toHaveLength(1);
  });

  it("недоплата: заказ открыт, материала нет; доплата закрывает и выдаёт один раз", async () => {
    const { c, id } = await order("tg-s2");
    expect(await pay(id, 1_000_000, "rk-2a")).toBe("recorded");
    expect(await status(id)).toBe("open");
    expect(await accessOf(id)).toEqual({ n: 0, live: 0 });
    await c.tap({ kind: "refresh" });
    expect(c.last().text).not.toMatch(/Оплачено: 15000\.00 KZT/);

    const tg: Tg[] = [];
    await runV4Cron("jobs", cronDeps(tg));
    expect(tg.filter((m) => m.chat === "tg-s2")).toEqual([]);

    expect(await pay(id, 500_000, "rk-2b")).toBe("recorded");
    expect(await status(id)).toBe("fulfilled");
    expect(await accessOf(id)).toEqual({ n: 1, live: 1 });
    await runV4Cron("jobs", cronDeps(tg));
    expect(tg.filter((m) => m.chat === "tg-s2")).toHaveLength(1);
  });

  it("деньги по истёкшему заказу: запись в книге и дело продавцу, материала нет", async () => {
    const { id } = await order("tg-s3");
    // Ссылка оплаты держит заказ, пока жива; истекает заказ после неё.
    await pg.query(
      "update v4.pay_links set expires_at = now() - interval '1 minute' where order_id = $1",
      [id],
    );
    await expireOrders(pgliteV4(pg), S, new Date(Date.now() + 8 * 24 * 3600 * 1000));
    expect(await status(id)).toBe("expired");
    expect(await pay(id, 1_500_000, "rk-3")).toBe("flagged");
    const ledger = await pg.query<{ amount: string }>(
      "select sum(amount_minor)::text amount from v4.ledger where order_id = $1 and kind = 'payment'",
      [id],
    );
    expect(ledger.rows[0]!.amount).toBe("1500000");
    expect(await accessOf(id)).toEqual({ n: 0, live: 0 });
    expect((await casesOf(id)).length).toBeGreaterThanOrEqual(1);
    const tg: Tg[] = [];
    await runV4Cron("jobs", cronDeps(tg));
    expect(tg.filter((m) => m.chat === "tg-s3")).toEqual([]);
  });

  it("платёж в чужой валюте не закрывает заказ: дело продавцу, материала нет", async () => {
    const { id } = await order("tg-s4");
    const r = await applyVerifiedGateway(pgliteV4(pg, { botId: S }), S, "robokassa", {
      v4_order_id: id,
      amount_minor: 3_000_00,
      currency: "USD",
      external_ref: "rk-4",
    });
    expect(r).toBe("flagged");
    expect(await status(id)).toBe("open");
    expect(await accessOf(id)).toEqual({ n: 0, live: 0 });
    expect((await casesOf(id)).length).toBeGreaterThanOrEqual(1);
  });

  it("уведомление о заказе другого магазина не платит его и не трогает чужое", async () => {
    const { id } = await order("tg-s5");
    const other = "c8c8c8c8-0000-4000-8000-000000000502";
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [other]);
    const r = await applyVerifiedGateway(pgliteV4(pg, { botId: other }), other, "robokassa", {
      v4_order_id: id,
      amount_minor: 1_500_000,
      currency: "KZT",
      external_ref: "rk-5",
    });
    expect(r).toBe("unapplied");
    expect(await status(id)).toBe("open");
    const ledger = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.ledger where order_id = $1",
      [id],
    );
    expect(ledger.rows[0]!.n).toBe(0);
  });
  it("полный возврат через Kaspi до выдачи: доступ снят, материал не уходит, повтор возврата — ничего", async () => {
    const { id } = await order("tg-s6");
    const db = pgliteV4(pg, { botId: S });
    expect(
      await applyVerifiedGateway(db, S, "kaspi", {
        event: "invoice.status_changed",
        invoice: { status: "paid", id: "kp-6", v4_order_id: id, amount: "15000" },
      }),
    ).toBe("recorded");
    expect(await accessOf(id)).toEqual({ n: 1, live: 1 });
    const back = {
      event: "invoice.refunded",
      invoice: { id: "kp-6", v4_order_id: id, is_fully_refunded: true },
    };
    expect(await applyVerifiedGateway(db, S, "kaspi", back)).toBe("refunded");
    expect(await applyVerifiedGateway(db, S, "kaspi", back)).toBe("ignored");
    expect(await accessOf(id)).toEqual({ n: 1, live: 0 });
    const money = await pg.query<{ sum: string }>(
      "select sum(amount_minor)::text sum from v4.ledger where order_id = $1",
      [id],
    );
    expect(money.rows[0]!.sum).toBe("0");
    const tg: Tg[] = [];
    await runV4Cron("jobs", cronDeps(tg));
    expect(tg.filter((m) => m.chat === "tg-s6")).toEqual([]);
  });
});

describe("вещь со складом: последняя единица", () => {
  let vase = "";
  beforeAll(async () => {
    vase = (
      await pg.query<{ id: string }>(
        "insert into v4.products (bot_id, title, kind, base_price_minor, physical, track_stock) values ($1, 'Ваза', 'file', 400000, true, true) returning id",
        [S],
      )
    ).rows[0]!.id;
    const moved = await moveStock(pgliteV4(pg, { botId: S }), {
      botId: S,
      productId: vase,
      delta: 1,
      reason: "receipt",
      externalRef: "scn-vase",
      by: "seller",
    });
    if (!moved.ok) throw new Error(moved.code);
  });

  const onHand = async () =>
    Number(
      (await pgliteV4(pg).call("stock_on_hand", { p_bot_id: S, p_product_id: vase }))[0]
        ?.stock_on_hand,
    );

  async function physicalShop(): Promise<CheckoutShop> {
    return { ...(await shopOf()), physical: true, dates: [later], zones: [] };
  }

  async function orderVase(chatId: string) {
    const c = chat(await physicalShop(), chatId);
    await c.tap({ kind: "start" });
    await c.press(`open:${vase}`);
    const offer = c.last().data.find((d) => d.startsWith("offer:"));
    if (!offer) return { c, id: null };
    await c.press(offer);
    const steps = ["lang:ru", "country:KZ", "pay:robokassa", "get:pickup", `date:${later}`];
    for (let i = 0; i < 8 && !/№\d+/.test(c.last().text); i++) {
      const next = steps.find((d) => c.last().data.includes(d));
      if (!next) break;
      await c.press(next);
    }
    const m = c.last().text.match(/№(\d+)/);
    if (!m) return { c, id: null };
    const no = Number(m[1]);
    const id = (
      await pg.query<{ id: string }>("select id from v4.orders where bot_id = $1 and no = $2", [
        S,
        no,
      ])
    ).rows[0]!.id;
    return { c, id };
  }

  it("второй покупатель не купит проданное; истёкший заказ возвращает единицу; поздние деньги первого — дело, а не вторая продажа", async () => {
    const a = await orderVase("tg-v1");
    expect(a.id).not.toBeNull();
    expect(await onHand()).toBe(0);

    const blocked = await orderVase("tg-v2");
    expect(blocked.id).toBeNull();
    expect(blocked.c.last().text).toContain("Нет в наличии");
    expect(blocked.c.last().data).toEqual(["back"]);

    await pg.query(
      "update v4.pay_links set expires_at = now() - interval '1 minute' where order_id = $1",
      [a.id],
    );
    await expireOrders(pgliteV4(pg), S, new Date(Date.now() + 8 * 24 * 3600 * 1000));
    expect(await status(a.id!)).toBe("expired");
    expect(await onHand()).toBe(1);

    const b = await orderVase("tg-v3");
    expect(b.id).not.toBeNull();
    expect(await onHand()).toBe(0);
    expect(await pay(b.id!, 400_000, "rk-v3")).toBe("recorded");
    expect(await status(b.id!)).toBe("fulfilled");
    await b.c.tap({ kind: "refresh" });
    expect(b.c.last().text).toMatch(/Оплачено: 4000\.00 KZT/);

    expect(await pay(a.id!, 400_000, "rk-v1")).toBe("flagged");
    expect(await status(a.id!)).toBe("expired");
    expect(await onHand()).toBe(0);
    expect((await casesOf(a.id!)).length).toBeGreaterThanOrEqual(1);
  });
  it("в магазине с вещами файл не спрашивает «Получение» и дату; вещь спрашивает", async () => {
    const c = chat(await physicalShop(), "tg-mix");
    await c.tap({ kind: "start" });
    await c.press(`open:${guide}`);
    const offer = c.last().data.find((d) => d.startsWith("offer:"));
    if (offer) await c.press(offer);
    const asked: string[] = [];
    for (const step of ["lang:ru", "country:KZ", "pay:robokassa"]) {
      asked.push(...c.last().data);
      if (c.last().data.includes(step)) await c.press(step);
    }
    asked.push(...c.last().data);
    expect(asked.some((d) => d.startsWith("get:") || d.startsWith("date:"))).toBe(false);
    const no = Number(c.last().text.match(/№(\d+)/)![1]);
    const row = (
      await pg.query<{ fulfill_on: string | null }>(
        "select fulfill_on from v4.orders where bot_id = $1 and no = $2",
        [S, no],
      )
    ).rows[0]!;
    expect(row.fulfill_on).toBeNull();

    await moveStock(pgliteV4(pg, { botId: S }), {
      botId: S,
      productId: vase,
      delta: 1,
      reason: "receipt",
      externalRef: "scn-vase-mix",
      by: "seller",
    });
    const v = chat(await physicalShop(), "tg-mix-v");
    await v.tap({ kind: "start" });
    await v.press(`open:${vase}`);
    const vOffer = v.last().data.find((d) => d.startsWith("offer:"));
    if (vOffer) await v.press(vOffer);
    const vAsked: string[] = [];
    for (const step of ["lang:ru", "country:KZ", "pay:robokassa"]) {
      vAsked.push(...v.last().data);
      if (v.last().data.includes(step)) await v.press(step);
    }
    vAsked.push(...v.last().data);
    expect(vAsked).toContain("get:pickup");
  });
});

describe("доставка по платной зоне + шлюз", () => {
  let mug = "";
  beforeAll(async () => {
    mug = (
      await pg.query<{ id: string }>(
        "insert into v4.products (bot_id, title, kind, base_price_minor, physical) values ($1, 'Кружка', 'file', 300000, true) returning id",
        [S],
      )
    ).rows[0]!.id;
  });

  const zoneShop = async (): Promise<CheckoutShop> => ({
    ...(await shopOf()),
    physical: true,
    dates: [later],
    zones: [
      {
        id: "far",
        label: { ru: "Пригород", kk: "Қала маңы", en: "Suburbs", uz: "Shahar atrofi" },
        feeMinor: 100000,
        currency: "KZT",
      },
    ],
  });

  async function orderMug(chatId: string) {
    const c = chat(await zoneShop(), chatId);
    await c.tap({ kind: "start" });
    await c.press(`open:${mug}`);
    const offer = c.last().data.find((d) => d.startsWith("offer:"));
    if (offer) await c.press(offer);
    const steps = [
      "lang:ru",
      "country:KZ",
      "pay:robokassa",
      "get:delivery",
      `date:${later}`,
      "zone:far",
    ];
    for (let i = 0; i < 10 && !/№\d+/.test(c.last().text); i++) {
      const next = steps.find((d) => c.last().data.includes(d));
      if (next) await c.press(next);
      else if (/адрес/i.test(c.last().text)) await c.tap({ kind: "text", text: "Абая 1" });
      else if (/телефон/i.test(c.last().text))
        await c.tap({ kind: "text", text: "8 701 000 00 00" });
      else break;
    }
    const no = Number(c.last().text.match(/№(\d+)/)![1]);
    return (
      await pg.query<{
        id: string;
        total_minor: string;
        delivery_minor: string;
        fulfill_zone: string;
      }>(
        "select id, total_minor, delivery_minor, fulfill_zone from v4.orders where bot_id = $1 and no = $2",
        [S, no],
      )
    ).rows[0]!;
  }

  it("плата зоны в сумме заказа; оплата без неё — заказ открыт, доплата закрывает", async () => {
    const o = await orderMug("tg-z1");
    expect(o.fulfill_zone).toBe("far");
    expect(Number(o.delivery_minor)).toBe(100000);
    expect(Number(o.total_minor)).toBe(400000);
    expect(await pay(o.id, 300_000, "rk-z1a")).toBe("recorded");
    expect(await status(o.id)).toBe("open");
    expect(await pay(o.id, 100_000, "rk-z1b")).toBe("recorded");
    expect(await status(o.id)).not.toBe("open");
    const paid = await pg.query<{ s: string }>(
      "select sum(amount_minor)::text s from v4.ledger where order_id = $1 and kind = 'payment'",
      [o.id],
    );
    expect(Number(paid.rows[0]!.s)).toBe(400000);
  });
});

describe("баллы + шлюз + возврат", () => {
  beforeAll(async () => {
    await pg.query(
      "update v4.shops set points_earn_pct = 10, points_redeem_pct = 50 where bot_id = $1",
      [S],
    );
  });
  afterAll(async () => {
    await pg.query(
      "update v4.shops set points_earn_pct = 0, points_redeem_pct = 0 where bot_id = $1",
      [S],
    );
  });

  const balanceOf = async (buyerId: string) =>
    Number(
      (await pgliteV4(pg).call("points_balance", { p_bot_id: S, p_buyer_id: buyerId }))[0]
        ?.points_balance,
    );

  it("списал баллы, оплатил остаток через Kaspi, полный возврат: деньги назад, начисленное снято, списанное вернулось", async () => {
    const { c, id } = await order("tg-p1");
    const buyer = (
      await pg.query<{ buyer_id: string }>("select buyer_id from v4.orders where id = $1", [id])
    ).rows[0]!.buyer_id;
    await pg.query(
      "insert into v4.points (bot_id, buyer_id, kind, delta, created_by) values ($1, $2, 'adjust', 3000, 'test')",
      [S, buyer],
    );
    await c.tap({ kind: "refresh" });
    expect(c.last().data).toContain("points");
    await c.press("points");
    const after = (
      await pg.query<{ total_minor: string; points_used: number }>(
        "select total_minor, points_used from v4.orders where id = $1",
        [id],
      )
    ).rows[0]!;
    expect(after.points_used).toBe(3000);
    expect(Number(after.total_minor)).toBe(1_200_000);
    expect(await balanceOf(buyer)).toBe(0);

    const db = pgliteV4(pg, { botId: S });
    expect(
      await applyVerifiedGateway(db, S, "kaspi", {
        event: "invoice.status_changed",
        invoice: { status: "paid", id: "kp-p1", v4_order_id: id, amount: "12000" },
      }),
    ).toBe("recorded");
    expect(await status(id)).toBe("fulfilled");
    expect(await balanceOf(buyer)).toBe(1200);

    expect(
      await applyVerifiedGateway(db, S, "kaspi", {
        event: "invoice.refunded",
        invoice: { id: "kp-p1", v4_order_id: id, is_fully_refunded: true },
      }),
    ).toBe("refunded");
    expect(await accessOf(id)).toEqual({ n: 1, live: 0 });
    const book = await pg.query<{ kind: string; delta: number }>(
      "select kind, delta from v4.points where order_id = $1 order by id",
      [id],
    );
    expect(book.rows.map((r) => r.kind)).toEqual(
      expect.arrayContaining(["redeem", "earn", "earn_reversal"]),
    );
    expect(await balanceOf(buyer)).toBe(3000);
  });

  it("промокод на одно использование: после полного возврата его снова можно ввести", async () => {
    await pg.query(
      "insert into v4.promo_codes (bot_id, code, kind, value, max_uses, created_by) values ($1, 'ONCE10', 'percent', 10, 1, 'test')",
      [S],
    );
    const discount = async (orderId: string) =>
      Number(
        (
          await pg.query<{ d: string }>(
            "select promo_discount_minor::text d from v4.orders where id = $1",
            [orderId],
          )
        ).rows[0]!.d,
      );
    const usePromo = async (c: Awaited<ReturnType<typeof order>>["c"]) => {
      await c.press("promo");
      await c.tap({ kind: "text", text: "ONCE10" });
    };

    const first = await order("tg-p2");
    await usePromo(first.c);
    expect(await discount(first.id)).toBe(150_000);

    const second = await order("tg-p3");
    await usePromo(second.c);
    expect(await discount(second.id)).toBe(0);

    const db = pgliteV4(pg, { botId: S });
    expect(
      await applyVerifiedGateway(db, S, "kaspi", {
        event: "invoice.status_changed",
        invoice: { status: "paid", id: "kp-p2", v4_order_id: first.id, amount: "13500" },
      }),
    ).toBe("recorded");
    expect(
      await applyVerifiedGateway(db, S, "kaspi", {
        event: "invoice.refunded",
        invoice: { id: "kp-p2", v4_order_id: first.id, is_fully_refunded: true },
      }),
    ).toBe("refunded");

    const third = await order("tg-p4");
    await usePromo(third.c);
    expect(await discount(third.id)).toBe(150_000);
  });
});

describe("Instagram + шлюз: материал в Direct", () => {
  function igChat(shop: CheckoutShop, chatId: string) {
    const seen: Seen[] = [];
    const payLink = payLinker({ appUrl: "https://frogflow.tech", tenant: { id: S } }, linkDeps);
    let n = 0;
    const tap = (t: ShopEvent["tap"]) =>
      runShopHook(pgliteV4(pg, { botId: S }), {
        botId: S,
        shop,
        payLink,
        send: async (m: CardPost) => {
          seen.push({
            text: m.text,
            data: m.buttons.map((b) => orderActOf(b.data)?.act ?? b.data),
          });
          return { outcome: "sent" as const, messageId: null };
        },
        conversation: { conversationId: `conv-${chatId}`, accountId: "acc-ig" },
        event: {
          eventId: `${chatId}-${++n}`,
          channel: "instagram",
          chatId,
          windowOpen: true,
          tap: t,
        },
      });
    return { seen, tap, last: () => seen.at(-1)! };
  }

  async function igOrder(chatId: string) {
    const c = igChat(await shopOf(), chatId);
    await c.tap({ kind: "start" });
    await c.tap({ kind: "button", data: `open:${guide}` });
    const steps = ["lang:ru", "country:KZ", "pay:robokassa"];
    for (let i = 0; i < 6 && !/№\d+/.test(c.last().text); i++) {
      const next =
        steps.find((d) => c.last().data.includes(d)) ??
        c.last().data.find((d) => d.startsWith("offer:"));
      if (!next) break;
      await c.tap({ kind: "button", data: next });
    }
    const no = Number(c.last().text.match(/№(\d+)/)![1]);
    return (
      await pg.query<{ id: string }>("select id from v4.orders where bot_id = $1 and no = $2", [
        S,
        no,
      ])
    ).rows[0]!.id;
  }

  const igDeps = (dm: unknown[][]): V4CronDeps => {
    const base = cronDeps([]);
    return {
      ...base,
      shops: async () => [
        {
          botId: S,
          telegram: null,
          zernio: { instagram: "acc-ig", whatsapp: null },
          sellerChatIds: [],
          sellerLang: "ru",
        },
      ],
      sendInbox: async (...args): Promise<SendResult> => {
        dm.push(args);
        return { ok: true };
      },
    };
  };

  it("окно открыто: после оплаты одна ссылка на кабинет в Direct", async () => {
    const id = await igOrder("ig-s1");
    expect(await pay(id, 1_500_000, "rk-ig1")).toBe("recorded");
    const dm: unknown[][] = [];
    await runV4Cron("jobs", igDeps(dm));
    const mine = dm.filter((a) => JSON.stringify(a).includes("conv-ig-s1"));
    expect(mine).toHaveLength(1);
    expect(JSON.stringify(mine[0])).toMatch(/frogflow\.tech\/c\//);
    await runV4Cron("jobs", igDeps(dm));
    expect(dm.filter((a) => JSON.stringify(a).includes("conv-ig-s1"))).toHaveLength(1);
  });

  it("окно закрылось до оплаты: в Direct не пишем, продавцу дело", async () => {
    const id = await igOrder("ig-s2");
    await pg.query(
      "update v4.buyer_channels set last_inbound_at = now() - interval '2 days' where external_id = 'ig-s2'",
    );
    expect(await pay(id, 1_500_000, "rk-ig2")).toBe("recorded");
    const dm: unknown[][] = [];
    await runV4Cron("jobs", igDeps(dm));
    expect(dm.filter((a) => JSON.stringify(a).includes("conv-ig-s2"))).toEqual([]);
    const buyer = (
      await pg.query<{ buyer_id: string }>("select buyer_id from v4.orders where id = $1", [id])
    ).rows[0]!.buyer_id;
    const cases = await pg.query<{ kind: string }>(
      "select kind from v4.cases where bot_id = $1 and buyer_id = $2 and status = 'open'",
      [S, buyer],
    );
    expect(cases.rows.length).toBeGreaterThanOrEqual(1);
  });
  it("окно закрыто: «Отправить снова» ждёт, пока покупатель напишет; потом одна ссылка и дело закрыто", async () => {
    const id = await igOrder("ig-s3");
    await pg.query(
      "update v4.buyer_channels set last_inbound_at = now() - interval '2 days' where external_id = 'ig-s3'",
    );
    expect(await pay(id, 1_500_000, "rk-ig3")).toBe("recorded");
    const dm: unknown[][] = [];
    await runV4Cron("jobs", igDeps(dm));
    const mine = () => dm.filter((a) => JSON.stringify(a).includes("conv-ig-s3"));
    expect(mine()).toEqual([]);
    const openCase = async () =>
      (
        await pg.query<{ id: string; status: string }>(
          "select c.id, c.status from v4.cases c join v4.orders o on o.id = c.order_id where o.id = $1 and c.kind = 'delivery_failed'",
          [id],
        )
      ).rows;
    const [kase] = await openCase();
    expect(kase!.status).toBe("open");

    const seller = pgliteV4(pg, { botId: S });
    const retry = () =>
      caseAction(seller, { botId: S, caseId: kase!.id, action: "retry_delivery", by: "seller:t" });
    expect(await retry()).toEqual({ ok: true, queued: true });
    await runV4Cron("jobs", igDeps(dm));
    expect(mine()).toEqual([]);
    expect((await openCase()).map((c) => c.status)).toEqual(["open"]);

    await pg.query(
      "update v4.buyer_channels set last_inbound_at = now() where external_id = 'ig-s3'",
    );
    expect(await retry()).toEqual({ ok: true, queued: true });
    await runV4Cron("jobs", igDeps(dm));
    expect(mine()).toHaveLength(1);
    expect((await openCase()).map((c) => c.status)).not.toContain("open");
  });
});

describe("WhatsApp + шлюз", () => {
  function waChat(chatId: string) {
    const seen: Seen[] = [];
    const payLink = payLinker({ appUrl: "https://frogflow.tech", tenant: { id: S } }, linkDeps);
    let n = 0;
    const tap = async (t: ShopEvent["tap"]) =>
      runShopHook(pgliteV4(pg, { botId: S }), {
        botId: S,
        shop: await shopOf(),
        payLink,
        send: async (m: CardPost) => {
          seen.push({
            text: m.text,
            data: m.buttons.map((b) => orderActOf(b.data)?.act ?? b.data),
          });
          return { outcome: "sent" as const, messageId: null };
        },
        conversation: { conversationId: `conv-${chatId}`, accountId: "acc-wa" },
        event: {
          eventId: `${chatId}-${++n}`,
          channel: "whatsapp",
          chatId,
          windowOpen: true,
          tap: t,
        },
      });
    return { tap, last: () => seen.at(-1)! };
  }

  async function waOrder(chatId: string) {
    const c = waChat(chatId);
    await c.tap({ kind: "start" });
    await c.tap({ kind: "button", data: `open:${guide}` });
    const steps = ["lang:ru", "country:KZ", "pay:robokassa"];
    for (let i = 0; i < 6 && !/№\d+/.test(c.last().text); i++) {
      const next =
        steps.find((d) => c.last().data.includes(d)) ??
        c.last().data.find((d) => d.startsWith("offer:"));
      if (!next) break;
      await c.tap({ kind: "button", data: next });
    }
    const no = Number(c.last().text.match(/№(\d+)/)![1]);
    return (
      await pg.query<{ id: string }>("select id from v4.orders where bot_id = $1 and no = $2", [
        S,
        no,
      ])
    ).rows[0]!.id;
  }

  type Tpl = { phone: string; text: string; scope: string };
  const waDeps = (dm: unknown[][], tpl: Tpl[], template: boolean): V4CronDeps => ({
    ...cronDeps([]),
    shops: async () => [
      {
        botId: S,
        telegram: null,
        zernio: { instagram: null, whatsapp: "acc-wa" },
        sellerChatIds: [],
        sellerLang: "ru",
        waTemplate: template ? { name: "order_update", language: "ru" } : null,
      },
    ],
    sendInbox: async (...args): Promise<SendResult> => {
      dm.push(args);
      return { ok: true };
    },
    whatsappTemplate: async (x) => {
      tpl.push({ phone: x.phone, text: x.text, scope: x.scope });
      return "sent";
    },
  });

  const quiet = (chatId: string) =>
    pg.query(
      "update v4.buyer_channels set last_inbound_at = now() - interval '2 days' where external_id = $1",
      [chatId],
    );

  it("окно открыто: ссылка обычным сообщением, шаблон не нужен", async () => {
    const id = await waOrder("77010000001");
    expect(await pay(id, 1_500_000, "rk-wa1")).toBe("recorded");
    const dm: unknown[][] = [];
    const tpl: Tpl[] = [];
    await runV4Cron("jobs", waDeps(dm, tpl, true));
    expect(dm.filter((a) => JSON.stringify(a).includes("conv-77010000001"))).toHaveLength(1);
    expect(tpl.filter((t) => t.phone === "77010000001")).toEqual([]);
  });

  it("окно закрыто, шаблон есть: ссылка шаблоном один раз, дела нет", async () => {
    const id = await waOrder("77010000002");
    await quiet("77010000002");
    expect(await pay(id, 1_500_000, "rk-wa2")).toBe("recorded");
    const dm: unknown[][] = [];
    const tpl: Tpl[] = [];
    await runV4Cron("jobs", waDeps(dm, tpl, true));
    await runV4Cron("jobs", waDeps(dm, tpl, true));
    const mine = tpl.filter((t) => t.phone === "77010000002");
    expect(mine).toHaveLength(1);
    expect(mine[0]!.text).toMatch(/frogflow\.tech\/c\//);
    expect(mine[0]!.scope).toMatch(/^v4-deliver:/);
    expect(dm.filter((a) => JSON.stringify(a).includes("conv-77010000002"))).toEqual([]);
    expect(await casesOf(id)).not.toContain("delivery_failed");
  });

  it("окно закрыто, шаблона нет: не пишем, продавцу дело", async () => {
    const id = await waOrder("77010000003");
    await quiet("77010000003");
    expect(await pay(id, 1_500_000, "rk-wa3")).toBe("recorded");
    const dm: unknown[][] = [];
    const tpl: Tpl[] = [];
    await runV4Cron("jobs", waDeps(dm, tpl, false));
    expect(dm.filter((a) => JSON.stringify(a).includes("conv-77010000003"))).toEqual([]);
    expect(tpl).toEqual([]);
    expect(await casesOf(id)).toContain("delivery_failed");
  });
});

describe("перевод с чеком и отмена покупателем", () => {
  beforeAll(async () => {
    await pg.query(
      "insert into v4.payment_methods (bot_id, kind, country, currency, details) values ($1, 'transfer', 'KZ', 'KZT', 'Kaspi 8 700 000 00 00')",
      [S],
    );
  });

  async function transferOrder(chatId: string) {
    const seen: Seen[] = [];
    const stored = new Map<string, Uint8Array>();
    let n = 0;
    const shop = await shopOf();
    const tap = (t: ShopEvent["tap"]) =>
      runShopHook(pgliteV4(pg, { botId: S }), {
        botId: S,
        shop,
        send: async (m: CardPost) => {
          seen.push({
            text: m.text,
            data: m.buttons.map((b) => orderActOf(b.data)?.act ?? b.data),
          });
          return { outcome: "sent" as const, messageId: `m${seen.length}` };
        },
        saveProof: async (path, body) => {
          stored.set(path, body);
        },
        event: {
          eventId: `${chatId}-${++n}`,
          channel: "telegram",
          chatId,
          windowOpen: true,
          tap: t,
        },
      });
    const last = () => seen.at(-1)!;
    const press = (data: string) => tap({ kind: "button", data });
    await tap({ kind: "start" });
    await press(`open:${guide}`);
    for (const step of ["lang:ru", "country:KZ", "pay:transfer"]) {
      const offer = last().data.find((d) => d.startsWith("offer:"));
      if (offer) await press(offer);
      if (last().data.includes(step)) await press(step);
    }
    const no = Number(last().text.match(/№(\d+)/)![1]);
    const id = (
      await pg.query<{ id: string }>("select id from v4.orders where bot_id = $1 and no = $2", [
        S,
        no,
      ])
    ).rows[0]!.id;
    const sendPhoto = async (bytes: Uint8Array) => {
      if (last().data.includes("receipt")) await press("receipt");
      await tap({ kind: "photo", bytes });
    };
    return { id, last, press, tap, sendPhoto, stored };
  }

  const receipts = async (orderId: string) =>
    (
      await pg.query<{ id: string; status: string }>(
        "select id, status from v4.receipts where order_id = $1 order by submitted_at, id",
        [orderId],
      )
    ).rows;
  const seller = () => pgliteV4(pg, { botId: S });

  it("два чека: задаток, потом остаток; оплачено только после второго, материал один раз", async () => {
    const o = await transferOrder("tg-r1");
    await o.sendPhoto(new Uint8Array([1, 1, 1, 1]));
    const [first] = await receipts(o.id);
    expect(first!.status).toBe("waiting");
    expect(o.last().text).not.toMatch(/Оплачено:/);
    expect(o.last().data).not.toContain("cancel");

    const a = await decideReceipt(seller(), {
      botId: S,
      receiptId: first!.id,
      accept: true,
      amountMinor: 500_000,
      by: "seller",
    });
    expect(a.ok && a.value.becamePaid).toBe(false);
    expect(await status(o.id)).toBe("open");
    const tg: Tg[] = [];
    await runV4Cron("jobs", cronDeps(tg));
    expect(tg.filter((m) => m.chat === "tg-r1")).toEqual([]);

    await o.sendPhoto(new Uint8Array([2, 2, 2, 2]));
    const second = (await receipts(o.id)).find((r) => r.status === "waiting")!;
    const b = await decideReceipt(seller(), {
      botId: S,
      receiptId: second.id,
      accept: true,
      amountMinor: 1_000_000,
      by: "seller",
    });
    expect(b.ok && b.value.becamePaid).toBe(true);
    expect(await status(o.id)).toBe("fulfilled");
    await runV4Cron("jobs", cronDeps(tg));
    await runV4Cron("jobs", cronDeps(tg));
    expect(tg.filter((m) => m.chat === "tg-r1")).toHaveLength(1);
  });

  it("чек отклонён: заказ открыт, покупатель может прислать новый или отменить", async () => {
    const o = await transferOrder("tg-r2");
    await o.sendPhoto(new Uint8Array([3, 3, 3, 3]));
    const [r] = await receipts(o.id);
    const d = await decideReceipt(seller(), {
      botId: S,
      receiptId: r!.id,
      accept: false,
      reason: "не та сумма",
      by: "seller",
    });
    expect(d.ok && d.value.status).toBe("rejected");
    expect(await status(o.id)).toBe("open");
    await o.tap({ kind: "refresh" });
    expect(o.last().data).toContain("cancel");
    await o.press("cancel");
    expect(await status(o.id)).toBe("cancelled");
    expect(await accessOf(o.id)).toEqual({ n: 0, live: 0 });
  });

  it("«чек получен — кто проверит» (171): после фото чека — имя проверяющего вместо общего текста", async () => {
    const o = await transferOrder("tg-r4");
    await o.sendPhoto(new Uint8Array([5, 5, 5, 5]));
    expect(o.last().text).toContain("Чек у продавца на проверке");
    expect(await setProofEta(seller(), { botId: S, on: true, checker: "Менеджер  Айгерим" })).toBe(
      true,
    );
    await o.tap({ kind: "refresh" });
    expect(o.last().text).toContain("✅ Чек получен. Менеджер Айгерим проверит его");
    expect(o.last().text).not.toContain("Чек у продавца на проверке");
    expect(await setProofEta(seller(), { botId: S, on: true, checker: "<b>" })).toBe(false);
    expect(await setProofEta(seller(), { botId: S, on: true, checker: null })).toBe(true);
    await o.tap({ kind: "refresh" });
    expect(o.last().text).toContain("✅ Чек получен. Продавец проверит его");
    // Чек принят — текста о проверке нет.
    const [r] = await receipts(o.id);
    await decideReceipt(seller(), {
      botId: S,
      receiptId: r!.id,
      accept: true,
      amountMinor: 1_500_000,
      by: "seller",
    });
    await o.tap({ kind: "refresh" });
    expect(o.last().text).not.toContain("Чек получен");
    expect(await setProofEta(seller(), { botId: S, on: false, checker: null })).toBe(true);
  });

  it("отмена с чеком на проверке не проходит; после оплаты кнопки отмены нет", async () => {
    const o = await transferOrder("tg-r3");
    await o.sendPhoto(new Uint8Array([4, 4, 4, 4]));
    await o.press("cancel");
    expect(await status(o.id)).toBe("open");
    const [r] = await receipts(o.id);
    await decideReceipt(seller(), {
      botId: S,
      receiptId: r!.id,
      accept: true,
      amountMinor: 1_500_000,
      by: "seller",
    });
    expect(await status(o.id)).toBe("fulfilled");
    await o.tap({ kind: "refresh" });
    expect(o.last().data).not.toContain("cancel");
    await o.press("cancel");
    expect(await status(o.id)).toBe("fulfilled");
  });
});
