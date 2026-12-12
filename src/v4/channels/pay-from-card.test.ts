import { orderActOf } from "./card";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TelegramApi, TgResult } from "@/channels/telegram/api";
import type { SendResult } from "@/channels/zernio/api.server";
import { verifyResultSignature } from "@/core/payments/robokassa";
import type { RobokassaConfig } from "@/core/payments/robokassa";
import { todayInTz } from "@/core/fulfillment/pure";
import type { Tenant } from "@/core/tenant/types";
import { createOrder } from "../core/money/money";
import { runV4Cron, type V4CronDeps } from "../jobs/cron.server";
import { NOTIFY_TEXTS } from "../jobs/notify";
import { caseAction } from "../screens/actions";
import { pgliteV4, v4Db } from "../test/pg";
import type { CheckoutShop } from "./checkout-card";
import { applyVerifiedGateway } from "./gateway.server";
import { payLinker, ROBOKASSA_V4_INV_OFFSET, type PayLinkDeps } from "./pay-link.server";
import { payLinkFor } from "./turn/order";
import { buttonShop, runShopHook, v4ShopFacts, type CardPost, type ShopEvent } from "./shop-hook";
import type { PayLinker } from "./shop-turn";
import { telegramButton, zernioButton } from "./reply";

/**
 * Оплата из карточки заказа: покупатель видит реквизиты, жмёт «Я оплатил»,
 * шлёт фото чека; продавец принимает или отклоняет в панели; решение
 * доходит до покупателя сообщением (подставной Telegram), «Оплачено» — только
 * после решения. Шлюз — кнопка «Оплатить» со ссылкой, оплату пишет колбэк.
 */

const T = "a7a7a7a7-0000-4000-8000-000000000411"; // перевод на карту, Казахстан
const R = "b7b7b7b7-0000-4000-8000-000000000412"; // Robokassa, Казахстан

let pg: PGlite;
const ids: Record<string, string> = {};
const today = todayInTz("Asia/Almaty");
const courses = { vertical: "courses" } as unknown as Pick<Tenant, "vertical">;

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT'), ($2, 'KZT')", [
    T,
    R,
  ]);
  await pg.query(
    `insert into v4.payment_methods (bot_id, kind, country, currency, details)
     values ($1, 'transfer', 'KZ', 'KZT', 'Kaspi Gold 4400 4301 1234 5678, Айгуль'),
            ($2, 'robokassa', null, 'KZT', '')`,
    [T, R],
  );
  const add = async (bot: string, title: string) =>
    (
      await pg.query<{ id: string }>(
        `insert into v4.products (bot_id, title, kind, base_price_minor, physical)
         values ($1, $2, 'file', 1500000, false) returning id`,
        [bot, title],
      )
    ).rows[0]!.id;
  ids.course = await add(T, "Курс");
  ids.guide = await add(R, "Гайд");
}, 60_000);
afterAll(async () => pg.close());

type Seen = { text: string; data: string[]; raw: string[]; urls: (string | undefined)[] };

function chat(botId: string, shop: CheckoutShop, chatId: string, payLink?: PayLinker) {
  const seen: Seen[] = [];
  const send = async (m: CardPost) => {
    seen.push({
      text: m.text,
      // Кнопки заказа несут id (12.8): сравниваем по действию.
      data: m.buttons.map((b) => orderActOf(b.data)?.act ?? b.data),
      raw: m.buttons.map((b) => b.data),
      urls: m.buttons.map((b) => b.url),
    });
    return { outcome: "sent" as const, messageId: `m${seen.length}` };
  };
  let n = 0;
  const tap = (t: ShopEvent["tap"]) => {
    n += 1;
    return runShopHook(pgliteV4(pg, { botId }), {
      botId,
      shop,
      send,
      ...(payLink ? { payLink } : {}),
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

async function shopOf(botId: string): Promise<CheckoutShop> {
  const facts = await v4ShopFacts(pgliteV4(pg, { botId }), botId);
  return buttonShop(courses, facts, { pickup: true, delivery: true, zones: [], dates: [], today });
}

type Tg = { chat: string; text: string };
function cronDeps(botId: string, tg: Tg[]): V4CronDeps {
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
    botIds: [botId],
    shops: async () => [
      {
        botId,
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

async function receiptCase(botId: string): Promise<string> {
  const r = await pg.query<{ id: string }>(
    "select id from v4.cases where bot_id = $1 and kind = 'receipt_review' and status = 'open'",
    [botId],
  );
  expect(r.rows).toHaveLength(1);
  return r.rows[0]!.id;
}

async function placeOrder(c: ReturnType<typeof chat>, productId: string, pay: string) {
  await c.tap({ kind: "start" });
  await c.press(`open:${productId}`);
  await c.press("lang:kk");
  await c.press("country:KZ");
  await c.press(`pay:${pay}`);
}

describe("перевод на карту: реквизиты, чек, решение продавца доходит до покупателя", () => {
  it("принят: покупатель видит реквизиты, шлёт чек, получает «чек принят», карточка — «Төленді»", async () => {
    const c = chat(T, await shopOf(T), "tg-pay-1");
    await placeOrder(c, ids.course!, "transfer");
    const order = c.last();
    expect(order.text).toContain("Kaspi Gold 4400 4301 1234 5678");
    expect(order.text).toContain("Аударым деректемелері");
    expect(order.data[0]).toBe("receipt");
    expect(order.text).not.toContain("Төленді");

    await c.press("receipt");
    expect(c.last().text).toContain("Чектің фотосын");
    expect(c.last().data).not.toContain("receipt");

    await c.tap({ kind: "photo", bytes: new Uint8Array([1, 2, 3, 4, 5]) });
    const checking = c.last();
    expect(checking.text).toContain("Чек сатушыда тексерілуде");
    // Пока продавец не решил — не «оплачено» и отменить нельзя.
    expect(checking.text).not.toMatch(/Төленді:/);
    expect(checking.data).not.toContain("cancel");

    const caseId = await receiptCase(T);
    const asSeller = pgliteV4(pg, { botId: T });
    const decided = await caseAction(asSeller, {
      botId: T,
      caseId,
      action: "receipt_accept",
      by: "seller",
    });
    expect(decided).toMatchObject({ ok: true, becamePaid: true });

    const tg: Tg[] = [];
    const sent = await runV4Cron("notify-now", cronDeps(T, tg));
    // Продавцу в этом магазине чат не подключён — его уведомление «некуда»; покупателю — дошло.
    expect(sent).toMatchObject({ sent: 1 });
    expect(tg).toHaveLength(1);
    expect(tg[0]!.chat).toBe("tg-pay-1");
    expect(tg[0]!.text).toBe(
      NOTIFY_TEXTS.receiptAccepted.kk.replace("{no}", String(order.text.match(/№(\d+)/)![1])),
    );
    // Повтор крона второй раз не пишет.
    await runV4Cron("notify-now", cronDeps(T, tg));
    expect(tg).toHaveLength(1);

    await c.tap({ kind: "refresh" });
    expect(c.last().text).toMatch(/Төленді: 15000\.00 KZT/);
    expect(c.last().data).not.toContain("receipt");
    const ledger = await pg.query<{ n: number; amount: string }>(
      "select count(*)::int n, sum(amount_minor)::text amount from v4.ledger where bot_id = $1",
      [T],
    );
    expect(ledger.rows[0]).toEqual({ n: 1, amount: "1500000" });
  });

  it("отклонён: покупатель получает причину, карточка снова просит чек; второй чек — одна строка книги на два «Принять»", async () => {
    const c = chat(T, await shopOf(T), "tg-pay-2");
    await placeOrder(c, ids.course!, "transfer");
    const no = c.last().text.match(/№(\d+)/)![1]!;
    await c.tap({ kind: "photo", bytes: new Uint8Array([9, 9, 9]) });
    const asSeller = pgliteV4(pg, { botId: T });
    const rejected = await caseAction(asSeller, {
      botId: T,
      caseId: await receiptCase(T),
      action: "receipt_reject",
      by: "seller",
      reason: "сумма не та",
    });
    expect(rejected).toEqual({ ok: true });
    const tg: Tg[] = [];
    await runV4Cron("notify-now", cronDeps(T, tg));
    expect(tg.map((m) => m.text)).toEqual([
      NOTIFY_TEXTS.receiptRejected.kk.replace("{no}", no).replace("{reason}", "сумма не та"),
    ]);
    await c.tap({ kind: "refresh" });
    expect(c.last().text).toContain("Чек қабылданбады: сумма не та");
    expect(c.last().data[0]).toBe("receipt");

    await c.tap({ kind: "photo", bytes: new Uint8Array([7, 7, 7]) });
    const caseId = await receiptCase(T);
    // Двойной клик продавца: два «Принять» одновременно — один платёж в книге.
    const both = await Promise.all([
      caseAction(asSeller, { botId: T, caseId, action: "receipt_accept", by: "seller" }),
      caseAction(asSeller, { botId: T, caseId, action: "receipt_accept", by: "seller" }),
    ]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    const order = await pg.query<{ id: string }>(
      "select id from v4.orders where bot_id = $1 and no = $2",
      [T, Number(no)],
    );
    const rows = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.ledger where order_id = $1",
      [order.rows[0]!.id],
    );
    expect(rows.rows[0]!.n).toBe(1);
  });

  it("Instagram за окном 24 часов: решение по чеку вслепую не шлём", async () => {
    const shop = await shopOf(T);
    const seen: string[] = [];
    let n = 0;
    const tap = (t: ShopEvent["tap"]) =>
      runShopHook(pgliteV4(pg, { botId: T }), {
        botId: T,
        shop,
        send: async (m) => {
          seen.push(m.text);
          return { outcome: "sent", messageId: null };
        },
        conversation: { conversationId: "conv-pay", accountId: "acc-pay" },
        event: {
          eventId: `ig-pay-${++n}`,
          channel: "instagram",
          chatId: "ig-pay",
          windowOpen: true,
          tap: t,
        },
      });
    await tap({ kind: "start" });
    await tap({ kind: "button", data: `open:${ids.course}` });
    await tap({ kind: "button", data: "lang:ru" });
    await tap({ kind: "button", data: "country:KZ" });
    await tap({ kind: "button", data: "pay:transfer" });
    await tap({ kind: "photo", bytes: new Uint8Array([4, 4, 4, 4]) });
    await pg.query(
      "update v4.buyer_channels set last_inbound_at = now() - interval '2 days' where external_id = 'ig-pay'",
    );
    await caseAction(pgliteV4(pg, { botId: T }), {
      botId: T,
      caseId: await receiptCase(T),
      action: "receipt_accept",
      by: "seller",
    });
    const dm: unknown[][] = [];
    const deps = cronDeps(T, []);
    const r = await runV4Cron("notify-now", {
      ...deps,
      sendInbox: async (...args): Promise<SendResult> => {
        dm.push(args);
        return { ok: true };
      },
    });
    expect(r).toMatchObject({ unknown: 0 });
    expect(dm).toEqual([]);
    const row = await pg.query<{ status: string; error: string }>(
      `select n.status, n.error from v4.notifications n
       join v4.buyer_channels c on c.bot_id = n.bot_id and c.buyer_id = (n.params->>'buyer_id')::uuid
       where n.bot_id = $1 and n.kind = 'receipt_decided' and c.external_id = 'ig-pay'`,
      [T],
    );
    expect(row.rows).toEqual([{ status: "failed", error: "некуда отправить" }]);
    // Продавцу — дело написать покупателю самому.
    const cases = await pg.query<{ n: number }>(
      `select count(*)::int n from v4.cases
        where bot_id = $1 and kind = 'seller_request' and detail->>'reason' = 'window_closed'
          and detail->>'notification' = 'receipt_decided'`,
      [T],
    );
    expect(cases.rows[0]!.n).toBe(1);
  });
});

describe("окно 24 часов для уведомлений покупателю из крона", () => {
  it("«снова в наличии» и напоминание: в окне — в Direct, за окном — дело продавцу", async () => {
    const asT = pgliteV4(pg, { botId: T });
    const buyer = async (chatId: string) => {
      const id = (
        await pg.query<{ id: string }>("select v4.touch_buyer($1, 'instagram', $2) id", [T, chatId])
      ).rows[0]!.id;
      await asT.call("remember_conversation", {
        p_bot_id: T,
        p_channel: "instagram",
        p_external_id: chatId,
        p_conversation_id: `conv-${chatId}`,
        p_account_id: "acc-ig",
      });
      return id;
    };
    const fresh = await buyer("ig-back-open");
    const stale = await buyer("ig-back-closed");
    await pg.query(
      "update v4.buyer_channels set last_inbound_at = now() - interval '3 days' where external_id = 'ig-back-closed'",
    );
    for (const [b, kind] of [
      [fresh, "waitlist_back"],
      [stale, "waitlist_back"],
      [stale, "fulfill_remind"],
    ] as const)
      await pg.query("select v4.notify($1, 'buyer', 'now', $2, $3, null, null, $4::jsonb)", [
        T,
        kind,
        `${kind}:test:${b}`,
        JSON.stringify({ buyer_id: b, title: "Курс", product_id: ids.course, on: today }),
      ]);
    const dm: unknown[][] = [];
    await runV4Cron("notify-now", {
      ...cronDeps(T, []),
      sendInbox: async (...args): Promise<SendResult> => {
        dm.push(args);
        return { ok: true };
      },
    });
    expect(dm.map((a) => a[0])).toEqual(["conv-ig-back-open"]);
    const cases = await pg.query<{ kind: string }>(
      `select detail->>'notification' kind from v4.cases
        where bot_id = $1 and buyer_id = $2 and detail->>'reason' = 'window_closed' order by 1`,
      [T, stale],
    );
    // Одно дело на покупателя (7.6): второе напоминание нового дела не заводит.
    expect(cases.rows).toHaveLength(1);
  });

  it("WhatsApp за окном: шаблон продавца по номеру; без шаблона — одно дело (7.6)", async () => {
    const asT = pgliteV4(pg, { botId: T });
    const wa = async (phone: string) => {
      const id = (
        await pg.query<{ id: string }>("select v4.touch_buyer($1, 'whatsapp', $2) id", [T, phone])
      ).rows[0]!.id;
      await asT.call("remember_conversation", {
        p_bot_id: T,
        p_channel: "whatsapp",
        p_external_id: phone,
        p_conversation_id: `conv-${phone}`,
        p_account_id: "acc-wa",
      });
      await pg.query(
        "update v4.buyer_channels set last_inbound_at = now() - interval '3 days' where external_id = $1",
        [phone],
      );
      return id;
    };
    const notify = (b: string, key: string) =>
      pg.query(
        "select v4.notify($1, 'buyer', 'now', 'fulfill_remind', $2, null, null, $3::jsonb)",
        [T, key, JSON.stringify({ buyer_id: b, title: "Курс", product_id: ids.course, on: today })],
      );
    const withTpl = await wa("77010000001");
    await notify(withTpl, "wa-tpl:1");
    const sent: { phone: string; template: string; text: string; scope: string }[] = [];
    const dm: unknown[] = [];
    const deps = cronDeps(T, []);
    const shopWithTpl = async () =>
      (await deps.shops()).map((sh) => ({ ...sh, waTemplate: { name: "notify", language: "ru" } }));
    await runV4Cron("notify-now", {
      ...deps,
      shops: shopWithTpl,
      sendInbox: async (...args): Promise<SendResult> => {
        dm.push(args);
        return { ok: true };
      },
      whatsappTemplate: async ({ phone, template, text, scope }) => {
        sent.push({ phone, template: template.name, text, scope });
        return "sent";
      },
    });
    expect(dm).toEqual([]);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ phone: "77010000001", template: "notify" });
    expect(sent[0]!.scope).toMatch(/^v4-notify:\d+$/);
    expect(sent[0]!.text).toContain(today);
    const status = await pg.query<{ status: string }>(
      "select status from v4.notifications where bot_id = $1 and dedupe_key = 'wa-tpl:1'",
      [T],
    );
    expect(status.rows).toEqual([{ status: "sent" }]);

    // Шаблона нет: не шлём вслепую, продавцу одно дело на покупателя.
    const noTpl = await wa("77010000002");
    await notify(noTpl, "wa-none:1");
    await notify(noTpl, "wa-none:2");
    await runV4Cron("notify-now", {
      ...deps,
      whatsappTemplate: async () => {
        throw new Error("шаблона нет — не звать");
      },
    });
    const cases = await pg.query<{ n: number }>(
      `select count(*)::int n from v4.cases
        where bot_id = $1 and buyer_id = $2 and detail->>'reason' = 'window_closed'`,
      [T, noTpl],
    );
    expect(cases.rows[0]!.n).toBe(1);
  });
});

describe("шлюз: кнопка «Оплатить» со ссылкой, оплату пишет колбэк", () => {
  const rk: RobokassaConfig = {
    login: "shop",
    pass1: "p1",
    pass2: "p2",
    testMode: true,
    region: "kz",
  };
  const deps: PayLinkDeps = {
    robokassa: async (cur) => (cur === "KZT" ? { ready: true, ...rk } : { ready: false }),
    prodamus: async () => ({ ready: false }),
    kaspi: async () => ({ ready: false }),
  };
  const linker = payLinker({ appUrl: "https://frogflow.tech", tenant: { id: R } }, deps);

  it("Robokassa: ссылка подписана с заказом v4; колбэк закрыл заказ, карточка — «Оплачено»", async () => {
    const c = chat(R, await shopOf(R), "tg-rk", linker);
    await c.tap({ kind: "start" });
    await c.press(`open:${ids.guide}`);
    await c.press("lang:ru");
    await c.press("country:KZ");
    await c.press("pay:robokassa");
    const order = c.last();
    expect(order.data[0]).toBe("paynow");
    expect(order.urls[0]).toBeUndefined();
    expect(order.text).not.toContain("Реквизиты");

    await c.press("paynow");
    const url = new URL(c.last().urls[0]!);
    const orderId = url.searchParams.get("Shp_v4order")!;
    expect(url.searchParams.get("Shp_bot")).toBe(R);
    expect(url.searchParams.get("OutSum")).toBe("15000.00");
    const no = Number(order.text.match(/№(\d+)/)![1]);
    expect(url.searchParams.get("InvId")).toBe(String(ROBOKASSA_V4_INV_OFFSET + no));
    const links = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.pay_links where order_id = $1",
      [orderId],
    );
    expect(links.rows[0]!.n).toBe(1);
    // Пока ссылка жива, покупатель сам заказ не отменит.
    expect(c.last().data).not.toContain("cancel");

    // Колбэк Robokassa приходит с той же подписью Shp (pass2) — проверка v3 её принимает.
    const sig = await import("@/core/payments/robokassa").then((m) =>
      m.md5Hex(`15000.00:${ROBOKASSA_V4_INV_OFFSET + no}:p2:Shp_bot=${R}:Shp_v4order=${orderId}`),
    );
    expect(
      verifyResultSignature({
        outSum: "15000.00",
        invId: String(ROBOKASSA_V4_INV_OFFSET + no),
        signature: sig,
        pass2: "p2",
        shp: [
          ["Shp_v4order", orderId],
          ["Shp_bot", R],
        ],
      }),
    ).toBe(true);
    const applied = await applyVerifiedGateway(pgliteV4(pg, { botId: R }), R, "robokassa", {
      v4_order_id: orderId,
      amount_minor: 1500000,
      currency: "KZT",
      external_ref: String(ROBOKASSA_V4_INV_OFFSET + no),
    });
    expect(applied).toBe("recorded");
    await c.tap({ kind: "refresh" });
    expect(c.last().text).toMatch(/Оплачено: 15000\.00 KZT/);
    expect(c.last().data).not.toContain("paynow");
  });

  it("шлюз не настроен — карточка честно говорит нажать «Человек», без ссылки", async () => {
    const off = payLinker(
      { appUrl: "https://frogflow.tech", tenant: { id: R } },
      { ...deps, robokassa: async () => ({ ready: false }) },
    );
    const c = chat(R, await shopOf(R), "tg-rk-off", off);
    await c.tap({ kind: "start" });
    await c.press(`open:${ids.guide}`);
    await c.press("lang:en");
    await c.press("country:KZ");
    await c.press("pay:robokassa");
    await c.press("paynow");
    expect(c.last().text).toContain("Couldn't get a payment link");
    expect(c.last().urls.every((u) => u === undefined)).toBe(true);
    // Ссылки нет — и держать отмену нечем (054): строка pay_links снята, отмена доступна.
    await c.press("paynow");
    const no = Number(c.last().text.match(/№(\d+)/)?.[1] ?? 0);
    const links = await pg.query<{ n: number }>(
      `select count(*)::int n from v4.pay_links k join v4.orders o on o.id = k.order_id
        where o.bot_id = $1 and o.no = $2`,
      [R, no],
    );
    expect(no).toBeGreaterThan(0);
    expect(links.rows[0]!.n).toBe(0);
    await c.tap({ kind: "refresh" });
    expect(c.last().data).toContain("cancel");
  });

  it("Kaspi: ApiPay получает uuid заказа v4 как external_order_id", async () => {
    const bodies: Record<string, unknown>[] = [];
    const kaspi = payLinker(
      { appUrl: "https://frogflow.tech", tenant: { id: R } },
      {
        ...deps,
        kaspi: async () => ({ ready: true, apiKey: "k", webhookSecret: "s", testMode: false }),
        fetch: (async (_url: string, init?: RequestInit) => {
          bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
          return new Response(
            JSON.stringify({ payment_url: "https://pay.kaspi.kz/x", static_qr_id: 5 }),
          );
        }) as typeof fetch,
      },
    );
    const id = "0b0b0b0b-0000-4000-8000-000000000001";
    const url = await kaspi({
      orderId: id,
      no: 7,
      kind: "apipay",
      dueMinor: 990000,
      currency: "KZT",
    });
    expect(url).toBe("https://pay.kaspi.kz/x");
    expect(bodies[0]).toMatchObject({ external_order_id: id, amount: 9900 });
  });

  it("кнопка-ссылка: Telegram открывает адрес, Direct — кнопкой-ссылкой", () => {
    const b = { label: "Оплатить", data: "paynow", url: "https://pay.example/1" };
    expect(telegramButton(b)).toEqual({ text: "Оплатить", url: "https://pay.example/1" });
    expect(zernioButton(b)).toEqual({
      type: "url",
      title: "Оплатить",
      url: "https://pay.example/1",
    });
  });
});

describe("Stripe и NOWPayments: покупатель получает ссылку своего заказа", () => {
  const S = "c7c7c7c7-0000-4000-8000-000000000413";
  let product = "";

  beforeAll(async () => {
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [S]);
    await pg.query(
      `insert into v4.payment_methods (bot_id, kind, country, currency, details)
       values ($1, 'stripe', 'KZ', 'KZT', ''), ($1, 'nowpayments', 'KZ', 'KZT', '')`,
      [S],
    );
    product = (
      await pg.query<{ id: string }>(
        `insert into v4.products (bot_id, title, kind, base_price_minor, physical)
         values ($1, 'Карта', 'file', 1500000, false) returning id`,
        [S],
      )
    ).rows[0]!.id;
  });

  function gateway(which: "stripe" | "nowpayments", seen: { holdMs: number | null; body: string }) {
    return payLinker(
      { appUrl: "https://frogflow.tech", tenant: { id: S } },
      {
        robokassa: async () => ({ ready: false }),
        prodamus: async () => ({ ready: false }),
        kaspi: async () => ({ ready: false }),
        stripe: async () =>
          which === "stripe"
            ? { ready: true, secretKey: "sk", webhookSecret: "wh" }
            : { ready: false },
        nowpayments: async () =>
          which === "nowpayments" ? { ready: true, apiKey: "k", ipnSecret: "s" } : { ready: false },
        page: (o) => `https://frogflow.tech/api/v4/pay/${S}/${o.orderId}?t=page`,
        fetch: (async (url: string, init?: RequestInit) => {
          seen.body = String(init?.body ?? "");
          const orderId =
            which === "stripe"
              ? new URLSearchParams(seen.body).get("metadata[v4_order_id]")
              : (JSON.parse(seen.body) as { order_id?: string }).order_id;
          const row = await pg.query<{ left_ms: number }>(
            `select (extract(epoch from (expires_at - now())) * 1000)::int left_ms
               from v4.pay_links where order_id = $1`,
            [orderId],
          );
          seen.holdMs = row.rows[0]?.left_ms ?? null;
          if (String(url).includes("stripe.com"))
            return new Response(
              JSON.stringify({ id: "cs_1", url: "https://checkout.stripe.com/c/cs_1" }),
            );
          return new Response(
            JSON.stringify({ id: 77, invoice_url: "https://nowpayments.io/p/77" }),
          );
        }) as typeof fetch,
      },
    );
  }

  /** Два онлайн-шлюза (116): в чате ссылка на страницу оплаты, шлюз выбран на ней. */
  async function viaPage(c: ReturnType<typeof chat>, linker: PayLinker, kind: string) {
    await c.tap({ kind: "start" });
    await c.press(`open:${product}`);
    await c.press("lang:ru");
    await c.press("country:KZ");
    expect(c.last().data).toContain("pay:online");
    expect(c.last().data).not.toContain(`pay:${kind}`);
    await c.press("pay:online");
    const no = c.last().text.match(/№(\d+)/)![1]!;
    await c.press("paynow");
    expect(c.last().text).toContain(`№${no}`);
    const page = c.last().urls[0]!;
    const orderId = page.match(/\/api\/v4\/pay\/[^/]+\/([0-9a-f-]{36})\?/)![1]!;
    return {
      no,
      page,
      orderId,
      url: await payLinkFor(pgliteV4(pg, { botId: S }), S, orderId, linker, kind),
    };
  }

  it("Stripe: на странице оплаты ссылка, пока шлюз думает замок короткий, потом на сутки", async () => {
    const seen = { holdMs: null as number | null, body: "" };
    const linker = gateway("stripe", seen);
    const c = chat(S, await shopOf(S), "tg-stripe", linker);
    const picked = await viaPage(c, linker, "stripe");
    expect(picked.url).toBe("https://checkout.stripe.com/c/cs_1");
    expect(seen.holdMs).not.toBeNull();
    expect(seen.holdMs!).toBeLessThan(3 * 60_000);
    const orderId = new URLSearchParams(seen.body).get("metadata[v4_order_id]")!;
    const left = await pg.query<{ n: number; left_h: number }>(
      `select count(*)::int n,
              (extract(epoch from (max(expires_at) - now())) / 3600)::int left_h
         from v4.pay_links where order_id = $1`,
      [orderId],
    );
    expect(left.rows[0]!.n).toBe(1);
    expect(left.rows[0]!.left_h).toBeGreaterThanOrEqual(23);
    expect(orderId).toBe(picked.orderId);
    await c.press(`order:${orderId}`);
    expect(c.last().data).not.toContain("cancel");
  });

  it("NOWPayments: на странице оплаты ссылка, в счёте uuid заказа v4", async () => {
    const seen = { holdMs: null as number | null, body: "" };
    const linker = gateway("nowpayments", seen);
    const c = chat(S, await shopOf(S), "tg-crypto", linker);
    const picked = await viaPage(c, linker, "nowpayments");
    expect(picked.url).toBe("https://nowpayments.io/p/77");
    const orderId = (JSON.parse(seen.body) as { order_id: string }).order_id;
    expect(orderId).toBe(picked.orderId);
    const row = await pg.query<{ id: string }>("select id from v4.orders where id = $1", [orderId]);
    expect(row.rows).toHaveLength(1);
  });

  it("кнопка счёта с id другого своего заказа платит его; чужой заказ не запирает", async () => {
    const seen = { holdMs: null as number | null, body: "" };
    const c = chat(S, await shopOf(S), "tg-invoice", gateway("stripe", seen));
    await c.tap({ kind: "start" });
    await c.press(`open:${product}`);
    await c.press("lang:ru");
    await c.press("country:KZ");
    await c.press("pay:stripe");
    const buyer = (
      await pg.query<{ id: string }>(
        "select buyer_id id from v4.buyer_channels where bot_id = $1 and external_id = 'tg-invoice'",
        [S],
      )
    ).rows[0]!.id;
    const second = await createOrder(pgliteV4(pg, { botId: S }), {
      botId: S,
      buyerId: buyer,
      country: "KZ",
      productIds: [product],
      by: "seller",
    });
    if (!second.ok) throw new Error(second.code);
    await pg.query("update v4.orders set pay_kind = 'stripe' where id = $1", [second.value.id]);
    await c.press(`paynow:${second.value.id}`);
    expect(c.last().text).toContain(`№${second.value.no}`);
    expect(c.last().urls[0]).toBe("https://checkout.stripe.com/c/cs_1");
    expect(new URLSearchParams(seen.body).get("metadata[v4_order_id]")).toBe(second.value.id);

    const other = (
      await pg.query<{ id: string }>("insert into v4.buyers (bot_id) values ($1) returning id", [S])
    ).rows[0]!.id;
    const foreign = await createOrder(pgliteV4(pg, { botId: S }), {
      botId: S,
      buyerId: other,
      country: "KZ",
      productIds: [product],
      by: "seller",
    });
    if (!foreign.ok) throw new Error(foreign.code);
    await c.press(`paynow:${foreign.value.id}`);
    expect(c.last().text).toContain(`№${second.value.no}`);
    expect(c.last().text).not.toContain(`№${foreign.value.no}`);
    const locked = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.pay_links where order_id = $1",
      [foreign.value.id],
    );
    expect(locked.rows[0]!.n).toBe(0);
  });
});

describe("кнопки карточки заказа несут id заказа (12.8)", () => {
  it("старая карточка действует на свой заказ, а не на тот, что в памяти; чужой id ничего не делает", async () => {
    const c = chat(T, await shopOf(T), "tg-old-card");
    await placeOrder(c, ids.course!, "transfer");
    const first = c.last();
    const orderA = (
      await pg.query<{ id: string; no: string }>(
        `select o.id, o.no::text from v4.orders o
           join v4.buyer_channels bc on bc.buyer_id = o.buyer_id and bc.bot_id = o.bot_id
          where o.bot_id = $1 and bc.external_id = 'tg-old-card'`,
        [T],
      )
    ).rows[0]!;
    expect(first.raw).toContain(`receipt:${orderA.id}`);
    expect(first.raw).toContain(`cancel:${orderA.id}`);

    const buyer = (
      await pg.query<{ id: string }>(
        "select buyer_id id from v4.buyer_channels where bot_id = $1 and external_id = 'tg-old-card'",
        [T],
      )
    ).rows[0]!.id;
    const orderB = await createOrder(pgliteV4(pg, { botId: T }), {
      botId: T,
      buyerId: buyer,
      country: "KZ",
      productIds: [ids.course!],
      by: "seller",
    });
    if (!orderB.ok) throw new Error(orderB.code);
    // Память переходит на заказ B через его кнопку.
    await c.press(`receipt:${orderB.value.id}`);
    expect(c.last().text).toContain(`№${orderB.value.no}`);

    // «Отменить» со старой карточки A отменяет A, а не B из памяти.
    await c.press(`cancel:${orderA.id}`);
    expect(c.last().text).toContain(`№${orderA.no}`);
    const statuses = await pg.query<{ id: string; status: string }>(
      "select id, status from v4.orders where id = any($1::uuid[])",
      [[orderA.id, orderB.value.id]],
    );
    const byId = new Map(statuses.rows.map((r) => [r.id, r.status]));
    expect(byId.get(orderA.id)).toBe("cancelled");
    expect(byId.get(orderB.value.id)).toBe("open");

    // Чужой заказ: кнопка с его id не отменяет и не переключает память.
    const other = (
      await pg.query<{ id: string }>("insert into v4.buyers (bot_id) values ($1) returning id", [T])
    ).rows[0]!.id;
    const foreign = await createOrder(pgliteV4(pg, { botId: T }), {
      botId: T,
      buyerId: other,
      country: "KZ",
      productIds: [ids.course!],
      by: "seller",
    });
    if (!foreign.ok) throw new Error(foreign.code);
    await c.press(`cancel:${foreign.value.id}`);
    expect(c.last().text).toContain(`№${orderA.no}`);
    const kept = await pg.query<{ status: string }>("select status from v4.orders where id = $1", [
      foreign.value.id,
    ]);
    expect(kept.rows[0]!.status).toBe("open");
  });
});

describe("кнопка «Заказ» из напоминания открывает свой заказ (16.4)", () => {
  it("order:<id> своего заказа показывает его карточку; чужой id память не переключает", async () => {
    const c = chat(T, await shopOf(T), "tg-remind");
    await placeOrder(c, ids.course!, "transfer");
    const mine = (
      await pg.query<{ id: string; no: string; buyer: string }>(
        `select o.id, o.no::text, o.buyer_id buyer from v4.orders o
           join v4.buyer_channels bc on bc.buyer_id = o.buyer_id and bc.bot_id = o.bot_id
          where o.bot_id = $1 and bc.external_id = 'tg-remind'`,
        [T],
      )
    ).rows[0]!;
    // У покупателя два заказа: кнопка напоминания открывает свой, а не тот, что в памяти.
    const later = await createOrder(pgliteV4(pg, { botId: T }), {
      botId: T,
      buyerId: mine.buyer,
      country: "KZ",
      productIds: [ids.course!],
      by: "seller",
    });
    if (!later.ok) throw new Error(later.code);
    await c.press(`order:${later.value.id}`);
    expect(c.last().text).toContain(`№${later.value.no}`);
    await c.press(`order:${mine.id}`);
    expect(c.last().text).toContain(`№${mine.no}`);

    const other = (
      await pg.query<{ id: string }>("insert into v4.buyers (bot_id) values ($1) returning id", [T])
    ).rows[0]!.id;
    const foreign = await createOrder(pgliteV4(pg, { botId: T }), {
      botId: T,
      buyerId: other,
      country: "KZ",
      productIds: [ids.course!],
      by: "seller",
    });
    if (!foreign.ok) throw new Error(foreign.code);
    await c.press(`order:${foreign.value.id}`);
    expect(c.last().text).toContain(`№${mine.no}`);
    expect(c.last().text).not.toContain(`№${foreign.value.no} `);
  });
});
