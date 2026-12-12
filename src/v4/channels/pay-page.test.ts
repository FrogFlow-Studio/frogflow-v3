import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { todayInTz } from "@/core/fulfillment/pure";
import { pgliteV4, v4Db } from "../test/pg";
import { orderActOf } from "./card";
import { payLinker } from "./pay-link.server";
import {
  PAY_PAGE_TEXTS,
  payPageResponse,
  payPageToken,
  payPageUrl,
  verifyPayPage,
  type PayPageDeps,
} from "./pay-page";
import {
  buttonShop,
  onePayPage,
  runShopHook,
  v4ShopFacts,
  type CardPost,
  type ShopEvent,
} from "./shop-hook";

/**
 * Одна страница оплаты на все шлюзы (116, разбор 12.9): на шаге оплаты одна
 * кнопка «Оплатить онлайн» вместо кнопки на шлюз, «Оплатить» в карточке ведёт
 * на подписанную страницу магазина, шлюз выбирают там.
 */

const S = "c3c3c3c3-0000-4000-8000-000000000116";
const SECRET = "test-session-secret-116";
const APP = "https://frogflow.tech";
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: S });
let pid = "";

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [S]);
  await pg.query(
    `insert into v4.payment_methods (bot_id, kind, country, currency, details) values
       ($1, 'transfer', 'KZ', 'KZT', 'Kaspi Gold'),
       ($1, 'prodamus', 'KZ', 'KZT', ''),
       ($1, 'apipay', 'KZ', 'KZT', '')`,
    [S],
  );
  pid = (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor, physical) values ($1, 'Курс', 'file', 1500000, false) returning id",
      [S],
    )
  ).rows[0]!.id;
}, 60_000);
afterAll(async () => pg.close());

const ready = async (kind: string) => kind === "prodamus" || kind === "apipay";

async function shopOf() {
  return buttonShop({ vertical: "courses" } as never, await v4ShopFacts(db(), S), {
    pickup: true,
    delivery: true,
    zones: [],
    dates: [],
    today: todayInTz("Asia/Almaty"),
  });
}

/** Шлюзы: ссылку отдают, каждый вызов записан. */
function gateways(calls: string[]) {
  const ok = async () => ({ ready: true as const }) as never;
  return payLinker(
    { appUrl: APP, tenant: { id: S } },
    {
      robokassa: ok,
      prodamus: async () => {
        calls.push("prodamus");
        return { ready: false as const };
      },
      kaspi: async () => {
        calls.push("kaspi");
        return { ready: false as const };
      },
      page: (o) => payPageUrl(APP, SECRET, S, o.orderId),
    },
  );
}

/** Ход покупателя до карточки заказа со способом «Оплатить онлайн». */
async function buyOnline(chat: string) {
  const shop = await shopOf();
  const seen: CardPost[] = [];
  let n = 0;
  const tap = (t: ShopEvent["tap"]) =>
    runShopHook(db(), {
      botId: S,
      shop,
      payLink: gateways([]),
      send: async (m) => {
        seen.push(m);
        return { outcome: "sent" as const, messageId: `m${seen.length}` };
      },
      event: {
        eventId: `pp-${chat}-${++n}`,
        channel: "telegram",
        chatId: chat,
        windowOpen: true,
        tap: t,
      },
    });
  const press = (data: string) => tap({ kind: "button", data });
  await tap({ kind: "start" });
  await press(`open:${pid}`);
  await press("lang:kk");
  await press("country:KZ");
  const choose = seen.at(-1)!;
  await press("pay:online");
  const card = seen.at(-1)!;
  const orderId = orderActOf(card.buttons[0]!.data)!.orderId!;
  return { seen, press, choose, card, orderId };
}

function deps(calls: string[], over: Partial<PayPageDeps> = {}): PayPageDeps {
  return {
    secret: SECRET,
    shop: async (id) => (id === S ? { db: db(), linker: gateways(calls), ready } : null),
    ...over,
  };
}

const get = (orderId: string, t = payPageToken(SECRET, S, orderId)) =>
  new Request(`${APP}/api/v4/pay/${S}/${orderId}?t=${t}`);
const post = (orderId: string, m: string, t = payPageToken(SECRET, S, orderId)) =>
  new Request(`${APP}/api/v4/pay/${S}/${orderId}`, {
    method: "POST",
    body: new URLSearchParams({ t, m }),
  });

describe("шаг оплаты", () => {
  it("два онлайн-шлюза — одна кнопка на их месте, один шлюз и перевод — как были", () => {
    expect(onePayPage(["transfer", "prodamus", "apipay"])).toEqual(["transfer", "online"]);
    expect(onePayPage(["prodamus", "transfer", "stripe", "stars"])).toEqual([
      "online",
      "transfer",
      "stars",
    ]);
    expect(onePayPage(["transfer", "prodamus"])).toEqual(["transfer", "prodamus"]);
    expect(onePayPage(["stars", "transfer"])).toEqual(["stars", "transfer"]);
  });

  it("покупатель видит «Перевод» и «Онлайн төлеу», а не кнопку на каждый шлюз", async () => {
    const { choose } = await buyOnline("700001");
    const pays = choose.buttons.filter((b) => b.data.startsWith("pay:")).map((b) => b.data);
    expect(pays.sort()).toEqual(["pay:online", "pay:transfer"]);
    expect(choose.buttons.find((b) => b.data === "pay:online")!.label).toBe("Онлайн төлеу");
  });
});

describe("карточка заказа", () => {
  it("«Оплатить» ведёт на подписанную страницу, отмену она не держит", async () => {
    const { card, press, seen, orderId } = await buyOnline("700002");
    const kind = await pg.query<{ pay_kind: string }>(
      "select pay_kind from v4.orders where id = $1",
      [orderId],
    );
    expect(kind.rows[0]!.pay_kind).toBe("online");
    await press(card.buttons[0]!.data);
    const url = seen.at(-1)!.buttons[0]!.url!;
    expect(url).toBe(`${APP}/api/v4/pay/${S}/${orderId}?t=${payPageToken(SECRET, S, orderId)}`);
    const holds = await pg.query("select 1 from v4.pay_links where order_id = $1", [orderId]);
    expect(holds.rows.length).toBe(0);
    const can = await db().call("buyer_can_cancel", { p_bot_id: S, p_order_id: orderId });
    expect(can[0]!.buyer_can_cancel).toBe(true);
  });
});

describe("страница оплаты", () => {
  it("подпись: своя проходит, чужая, пустая и для другого заказа — нет", () => {
    const o = "0f0f0f0f-0000-4000-8000-000000000116";
    const t = payPageToken(SECRET, S, o);
    expect(verifyPayPage(SECRET, S, o, t)).toBe(true);
    expect(verifyPayPage(SECRET, S, o, null)).toBe(false);
    expect(verifyPayPage(SECRET, S, o, "0".repeat(32))).toBe(false);
    expect(verifyPayPage(SECRET, S, "0f0f0f0f-0000-4000-8000-000000000117", t)).toBe(false);
    expect(verifyPayPage("", S, o, t)).toBe(false);
  });

  it("страница на языке покупателя: сумма и оба шлюза; без подписи и не на v4 — 404", async () => {
    const { orderId } = await buyOnline("700003");
    const r = await payPageResponse(get(orderId), S, orderId, deps([]));
    expect(r.status).toBe(200);
    const html = await r.text();
    expect(html).toContain(PAY_PAGE_TEXTS.kk.choose);
    expect(html).toContain("15000.00 KZT");
    expect(html).toContain('value="prodamus"');
    expect(html).toContain('value="apipay"');
    expect(html).not.toContain('value="transfer"');
    expect((await payPageResponse(get(orderId, "0".repeat(32)), S, orderId, deps([]))).status).toBe(
      404,
    );
    const offLane = deps([], { shop: async () => null });
    expect((await payPageResponse(get(orderId), S, orderId, offLane)).status).toBe(404);
  });

  it("выбор шлюза — переход на его ссылку и замок отмены; чужой шлюз — страница с ошибкой", async () => {
    const { orderId } = await buyOnline("700004");
    const calls: string[] = [];
    const wrong = await payPageResponse(post(orderId, "robokassa"), S, orderId, deps(calls));
    expect(wrong.status).toBe(200);
    expect(await wrong.text()).toContain(PAY_PAGE_TEXTS.kk.failed);
    expect(calls).toEqual([]);

    // Продамус без ключей в тесте не настроен: ссылки нет, страница с ошибкой, замка нет.
    const failed = await payPageResponse(post(orderId, "prodamus"), S, orderId, deps(calls));
    expect(failed.status).toBe(200);
    expect(calls).toEqual(["prodamus"]);
    expect(
      (await pg.query("select 1 from v4.pay_links where order_id = $1", [orderId])).rows.length,
    ).toBe(0);

    const linked: PayPageDeps = {
      secret: SECRET,
      shop: async () => ({
        db: db(),
        ready,
        linker: async (o) => (o.kind === "apipay" ? `https://pay.kaspi.kz/${o.no}` : null),
      }),
    };
    const ok = await payPageResponse(post(orderId, "apipay"), S, orderId, linked);
    expect(ok.status).toBe(303);
    expect(ok.headers.get("location")).toMatch(/^https:\/\/pay\.kaspi\.kz\/\d+$/);
    const holds = await pg.query(
      "select 1 from v4.pay_links where order_id = $1 and expires_at > now() + interval '23 hours'",
      [orderId],
    );
    expect(holds.rows.length).toBe(1);
    const kind = await pg.query<{ pay_kind: string }>(
      "select pay_kind from v4.orders where id = $1",
      [orderId],
    );
    expect(kind.rows[0]!.pay_kind).toBe("online");
  });

  it("заказ отменён — «ссылка больше не действует» (410), выбор не проходит", async () => {
    const { orderId, press, card } = await buyOnline("700005");
    const cancel = card.buttons.find((b) => orderActOf(b.data)?.act === "cancel")!;
    await press(cancel.data);
    const status = await pg.query<{ status: string }>(
      "select status from v4.orders where id = $1",
      [orderId],
    );
    expect(status.rows[0]!.status).toBe("cancelled");
    const r = await payPageResponse(get(orderId), S, orderId, deps([]));
    expect(r.status).toBe(410);
    expect(await r.text()).toContain(PAY_PAGE_TEXTS.kk.gone);
    const calls: string[] = [];
    expect((await payPageResponse(post(orderId, "apipay"), S, orderId, deps(calls))).status).toBe(
      410,
    );
    expect(calls).toEqual([]);
  });

  it("каждая строка страницы — на четырёх языках", () => {
    for (const l of ["ru", "kk", "en", "uz"] as const)
      for (const v of Object.values(PAY_PAGE_TEXTS[l])) expect(v.length).toBeGreaterThan(3);
  });
});
