import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TelegramApi, TgResult } from "@/channels/telegram/api";
import type { SendResult } from "@/channels/zernio/api.server";
import type { RobokassaConfig } from "@/core/payments/robokassa";
import { todayInTz } from "@/core/fulfillment/pure";
import type { Tenant } from "@/core/tenant/types";
import { expireOrders } from "../core/money/money";
import { runV4Cron, type V4CronDeps } from "../jobs/cron.server";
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
