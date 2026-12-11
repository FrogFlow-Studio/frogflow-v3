import { orderActOf } from "./card";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TelegramApi, TgResult } from "@/channels/telegram/api";
import type { SendResult } from "@/channels/zernio/api.server";
import { todayInTz } from "@/core/fulfillment/pure";
import type { Tenant } from "@/core/tenant/types";
import { runV4Broadcast } from "@/app/admin/v4-funnels.server";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { closeOrder, recordPayment } from "../core/money/money";
import { ordersPage, touchBuyer } from "../core/platform";
import { redactV4Orders } from "@/app/admin/v4-orders.server";
import { pgliteV4, v4Db } from "../test/pg";
import { runV4Cron, type V4CronDeps } from "../jobs/cron.server";
import type { CheckoutShop } from "./checkout-card";
import { saveFunnel } from "./funnel";
import { openDates } from "./shop-config.server";
import { buttonShop, runShopHook, v4ShopFacts, type CardPost, type ShopEvent } from "./shop-hook";

/**
 * Живой магазин в чате: всё проверяется по тому, что получил покупатель
 * (подставной отправитель), а не по строкам в базе. Магазин карточки — из
 * настроек магазина (способы оплаты, выдача, зоны, рабочие даты).
 */

const K = "c1c1c1c1-0000-4000-8000-000000000391"; // Кыргызстан, перевод на карту
const F = "f1f1f1f1-0000-4000-8000-000000000392"; // цветы: только доставка, без зон
const W = "d1d1d1d1-0000-4000-8000-000000000393"; // пауза воронки в кроне

let pg: PGlite;
const ids: Record<string, string> = {};
const today = todayInTz("Asia/Almaty");

beforeAll(async () => {
  pg = await v4Db();
  await pg.query(
    "insert into v4.shops (bot_id, base_currency) values ($1, 'KGS'), ($2, 'KZT'), ($3, 'KZT')",
    [K, F, W],
  );
  await pg.query(
    `insert into v4.payment_methods (bot_id, kind, country, currency, details)
     values ($1, 'transfer', 'KG', 'KGS', 'Visa 4169'), ($2, 'transfer', 'KZ', 'KZT', 'Kaspi Gold')`,
    [K, F],
  );
  const add = async (bot: string, title: string, physical: boolean) =>
    (
      await pg.query<{ id: string }>(
        `insert into v4.products (bot_id, title, kind, base_price_minor, physical)
         values ($1, $2, 'file', 1000000, $3) returning id`,
        [bot, title, physical],
      )
    ).rows[0]!.id;
  ids.course = await add(K, "Курс ресниц", false);
  ids.rose = await add(F, "Букет роз", true);
  ids.first = await add(W, "Первый", false);
  ids.second = await add(W, "Второй", false);
}, 60_000);
afterAll(async () => pg.close());

type Seen = { chatId: string; text: string; data: string[]; labels: string[] };

function recorder() {
  const seen: Seen[] = [];
  const send = async (m: CardPost) => {
    seen.push({
      chatId: m.chatId,
      text: m.text,
      // Кнопки заказа несут id (12.8): сравниваем по действию.
      data: m.buttons.map((b) => orderActOf(b.data)?.act ?? b.data),
      labels: m.buttons.map((b) => b.label),
    });
    return { outcome: "sent" as const, messageId: `m${seen.length}` };
  };
  return { seen, send, last: () => seen.at(-1)! };
}

function tapper(botId: string, shop: CheckoutShop, chatId: string, channel: ShopEvent["channel"]) {
  const rec = recorder();
  let n = 0;
  const tap = async (t: ShopEvent["tap"], extra: { conversation?: [string, string] } = {}) => {
    n += 1;
    return runShopHook(pgliteV4(pg, { botId }), {
      botId,
      shop,
      send: rec.send,
      event: { eventId: `${chatId}-${n}`, channel, chatId, windowOpen: true, tap: t },
      ...(extra.conversation
        ? {
            conversation: {
              conversationId: extra.conversation[0],
              accountId: extra.conversation[1],
            },
          }
        : {}),
    });
  };
  const press = (data: string) => tap({ kind: "button", data });
  return { ...rec, tap, press };
}

const courses = { vertical: "courses" } as unknown as Pick<Tenant, "vertical">;
const flowers = { vertical: "flowers" } as unknown as Pick<Tenant, "vertical">;

describe("магазин в чате из настроек магазина", () => {
  it("магазин из Кыргызстана: в карточке Кыргызстан и перевод, не Казахстан", async () => {
    const facts = await v4ShopFacts(pgliteV4(pg, { botId: K }), K);
    const shop = buttonShop(courses, facts, {
      pickup: true,
      delivery: true,
      zones: [],
      dates: [],
      today,
    });
    expect(shop.countries.map((c) => c.id)).toEqual(["KG"]);
    expect(shop.physical).toBe(false);
    const chat = tapper(K, shop, "kg-1", "telegram");
    await chat.tap({ kind: "start" });
    await chat.press(`open:${ids.course}`);
    await chat.press("lang:ru");
    // Страна одна (Кыргызстан) — шаг страны пропущен, Казахстана нигде нет.
    const pay = chat.last();
    expect(pay.data).not.toContain("country:KZ");
    expect(pay.labels.join(" ")).not.toContain("Казахстан");
    expect(chat.last().data.filter((d) => d.startsWith("pay:"))).toEqual(["pay:transfer"]);
    await chat.press("pay:transfer");
    const order = chat.last();
    expect(order.text).toMatch(/№\d+/);
    expect(order.data).toContain("cancel");
    const rows = await pg.query<{ currency: string }>(
      "select currency from v4.orders where bot_id = $1",
      [K],
    );
    expect(rows.rows.map((r) => r.currency)).toEqual(["KGS"]);
  });

  it("цветы без зон: рабочие даты из настроек, доставка без зоны сразу к адресу, заказ один", async () => {
    const facts = await v4ShopFacts(pgliteV4(pg, { botId: F }), F);
    expect(facts.physical).toBe(true);
    const dates = openDates(today, { weekdays: [7], ranges: [] });
    const shop = buttonShop(flowers, facts, {
      pickup: false,
      delivery: true,
      zones: [],
      dates,
      today,
    });
    const chat = tapper(F, shop, "fl-1", "telegram");
    await chat.tap({ kind: "start" });
    await chat.press(`open:${ids.rose}`);
    await chat.press("lang:ru");
    await chat.press("country:KZ");
    await chat.press("pay:transfer");
    // Самовывоз выключен: шаг «получение» не спрашиваем, сразу «когда».
    expect(chat.last().data).toEqual(["urgent:today", "urgent:later", "back"]);
    await chat.press("urgent:later");
    await chat.press("slot:morning");
    const dateCard = chat.last();
    const offered = dateCard.data.filter((d) => d.startsWith("date:")).map((d) => d.slice(5));
    expect(offered).toEqual(dates);
    expect(offered).toHaveLength(7);
    // Воскресенье у магазина нерабочее — его нет среди дат.
    for (const d of offered) expect(new Date(`${d}T00:00:00Z`).getUTCDay()).not.toBe(0);
    await chat.press(`date:${offered[0]}`);
    // Зон нет — сразу просьба написать адрес.
    expect(chat.last().text).toMatch(/адрес/i);
    await chat.tap({ kind: "text", text: "ул. Абая 1, позвонить за час" });
    // Телефон для курьера (разбор 11.5): без него доставка упиралась в продавца.
    expect(chat.last().text).toBe("Напишите телефон для курьера.");
    await chat.tap({ kind: "text", text: "позвоните" });
    expect(chat.last().text).toMatch(/^Не похоже на номер/);
    await chat.tap({ kind: "text", text: "+7 701 123-45-67" });
    // Пожелание к букету — отдельно от адреса.
    expect(chat.last().data).toContain("note:none");
    await chat.tap({ kind: "text", text: "открытка маме" });
    const order = chat.last();
    expect(order.text).toMatch(/№\d+/);
    const rows = await pg.query<{
      fulfill_on: string;
      fulfill_address: string;
      zone: string;
      phone: string;
      note: string;
    }>(
      "select fulfill_on::text, fulfill_address, fulfill_zone zone, fulfill_phone phone, flower->>'note' note from v4.orders where bot_id = $1",
      [F],
    );
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0]).toMatchObject({
      fulfill_on: offered[0],
      fulfill_address: "ул. Абая 1, позвонить за час",
      zone: null,
      phone: "+77011234567",
      note: "открытка маме",
    });
    // Продавец видит, куда и кому везти; бухгалтер — нет.
    const page = await ordersPage(pgliteV4(pg, { botId: F }), F);
    expect(page.rows[0]!.delivery).toMatchObject({
      on: offered[0],
      address: "ул. Абая 1, позвонить за час",
      phone: "+77011234567",
      slot: "morning",
      note: "открытка маме",
    });
    const redacted = redactV4Orders({
      state: "ready",
      total: 1,
      rows: [{ ...page.rows[0]!, nextStep: null }],
      next: null,
    });
    expect(redacted.state === "ready" && redacted.rows[0]!.delivery).toBeNull();
    // «Удалить мои данные» после закрытия заказа стирает адрес, телефон и пожелание.
    const placed = (
      await pg.query<{ id: string; buyer_id: string }>(
        "select id, buyer_id from v4.orders where bot_id = $1",
        [F],
      )
    ).rows[0]!;
    const buyerId = placed.buyer_id;
    const closed = await closeOrder(pgliteV4(pg, { botId: F }), {
      botId: F,
      orderId: placed.id,
      status: "cancelled",
      reason: "проверка",
      by: "seller",
    });
    expect(closed.ok).toBe(true);
    await pgliteV4(pg, { botId: F }).call("forget_buyer", {
      p_bot_id: F,
      p_buyer_id: buyerId,
      p_by: "seller",
    });
    const gone = await pg.query<{
      a: string | null;
      p: string | null;
      n: string | null;
      slot: string;
    }>(
      "select fulfill_address a, fulfill_phone p, flower->>'note' n, flower->>'slot' slot from v4.orders where bot_id = $1",
      [F],
    );
    expect(gone.rows[0]).toEqual({ a: null, p: null, n: null, slot: "morning" });
  });

  it("«Назад» с даты при одном виде получения не зацикливается", async () => {
    const facts = await v4ShopFacts(pgliteV4(pg, { botId: F }), F);
    const shop = buttonShop(courses, facts, {
      pickup: true,
      delivery: false,
      zones: [],
      dates: openDates(today, { weekdays: [], ranges: [] }),
      today,
    });
    const chat = tapper(F, shop, "fl-back", "telegram");
    await chat.tap({ kind: "start" });
    await chat.press(`open:${ids.rose}`);
    await chat.press("lang:ru");
    await chat.press("country:KZ");
    await chat.press("pay:transfer");
    expect(chat.last().data.some((d) => d.startsWith("date:"))).toBe(true);
    await chat.press("back");
    expect(chat.last().data).toContain("pay:transfer");
  });
});

describe("кнопка «Отменить заказ»", () => {
  it("видна у неоплаченного, отменяет, после оплаты её нет", async () => {
    const facts = await v4ShopFacts(pgliteV4(pg, { botId: K }), K);
    const shop = buttonShop(courses, facts, {
      pickup: true,
      delivery: true,
      zones: [],
      dates: [],
      today,
    });
    const chat = tapper(K, shop, "kg-cancel", "telegram");
    await chat.tap({ kind: "start" });
    await chat.press(`open:${ids.course}`);
    await chat.press("lang:kk");
    await chat.press("country:KG");
    await chat.press("pay:transfer");
    const card = chat.last();
    const i = card.data.indexOf("cancel");
    expect(i).toBeGreaterThan(-1);
    expect(card.labels[i]).toBe("Тапсырысты болдырмау");
    await chat.press("cancel");
    const after = chat.last();
    expect(after.text).toContain("Тапсырыс болдырылмады");
    expect(after.data).not.toContain("cancel");
    const done = await pg.query<{ status: string }>(
      "select o.status from v4.orders o join v4.buyer_channels c on c.buyer_id = o.buyer_id where c.external_id = 'kg-cancel'",
    );
    expect(done.rows.map((r) => r.status)).toEqual(["cancelled"]);

    const paid = tapper(K, shop, "kg-paid", "telegram");
    await paid.tap({ kind: "start" });
    await paid.press(`open:${ids.course}`);
    await paid.press("lang:ru");
    await paid.press("country:KG");
    await paid.press("pay:transfer");
    const order = (
      await pg.query<{ id: string; total: string }>(
        "select o.id, o.total_minor::text total from v4.orders o join v4.buyer_channels c on c.buyer_id = o.buyer_id where c.external_id = 'kg-paid'",
      )
    ).rows[0]!;
    const pay = await recordPayment(pgliteV4(pg, { botId: K }), {
      botId: K,
      orderId: order.id,
      amountMinor: Number(order.total),
      currency: "KGS",
      method: "transfer",
      externalRef: "kg-pay-1",
      by: "test",
    });
    if (!pay.ok) throw new Error(pay.code);
    await paid.press("cart");
    await paid.tap({ kind: "text", text: "статус" });
    // Нажать «Отменить» со старой карточки после оплаты — заказ остаётся.
    await paid.press("cancel");
    expect(paid.last().data).not.toContain("cancel");
    const still = await pg.query<{ status: string }>("select status from v4.orders where id = $1", [
      order.id,
    ]);
    expect(still.rows[0]!.status).not.toBe("cancelled");
  });
});

describe("первое сообщение без /start", () => {
  it("Instagram: слово без /start запоминается, переписка записана, следующий ход её помнит", async () => {
    const facts = await v4ShopFacts(pgliteV4(pg, { botId: K }), K);
    const shop = buttonShop(courses, facts, {
      pickup: true,
      delivery: true,
      zones: [],
      dates: [],
      today,
    });
    const chat = tapper(K, shop, "ig-first", "instagram");
    // Первое, что пишет покупатель в Direct, — кнопка каталога, а не /start.
    const first = await chat.tap(
      { kind: "button", data: `open:${ids.course}` },
      {
        conversation: ["conv-1", "acc-1"],
      },
    );
    expect(first.lost).toBe(false);
    expect(first.sent).toBe(true);
    expect(chat.last().text).toContain("Курс ресниц");
    const row = await pg.query<{ memory: { offerId: string | null }; conv: string; acc: string }>(
      `select shop_memory memory, conversation_id conv, account_id acc
       from v4.buyer_channels where bot_id = $1 and channel = 'instagram' and external_id = 'ig-first'`,
      [K],
    );
    expect(row.rows[0]?.memory.offerId).toBeTruthy();
    expect(row.rows[0]).toMatchObject({ conv: "conv-1", acc: "acc-1" });
    // Память легла: следующий ход продолжает оформление этого товара.
    await chat.press("lang:ru");
    await chat.press("country:KG");
    await chat.press("pay:transfer");
    expect(chat.last().text).toMatch(/№\d+/);
  });
});

describe("пауза воронки в кроне v4 доходит до покупателя", () => {
  type Tg = { method: string; chat: string; text: string };
  function telegram(tg: Tg[], answer: TgResult = { ok: true, result: { message_id: 7 } }) {
    const api: TelegramApi = {
      call: async <T>(method: string, p?: unknown) => {
        const x = p as { chat_id: string; text?: string; caption?: string };
        tg.push({ method, chat: String(x.chat_id), text: x.text ?? x.caption ?? "" });
        return answer as TgResult<T>;
      },
      fileUrl: (f) => f,
    };
    return api;
  }
  function deps(tg: Tg[], dm: unknown[][]): V4CronDeps {
    return {
      db: pgliteV4(pg),
      botIds: [W],
      shops: async () => [
        {
          botId: W,
          telegram: telegram(tg),
          zernio: { instagram: "acc-shop", whatsapp: null },
          sellerChatIds: [],
          sellerLang: "ru",
        },
      ],
      appUrl: "https://frogflow.tech",
      operator: null,
      sendInbox: async (...args): Promise<SendResult> => {
        dm.push(args);
        return { ok: true };
      },
    };
  }
  const later = () => Date.now() + 3 * 3_600_000;

  it("Telegram: через паузу Telegram получил вторую карточку, второй прогон молчит", async () => {
    await saveFunnel(pgliteV4(pg, { botId: W }), {
      botId: W,
      name: "Прогрев",
      triggerKind: "start",
      steps: [
        { kind: "card", payload: { productId: ids.first } },
        { kind: "wait", payload: { hours: 1 } },
        { kind: "card", payload: { productId: ids.second } },
      ],
    });
    const shop = buttonShop(
      courses,
      { methods: [], home: "KZ", physical: false },
      {
        pickup: true,
        delivery: true,
        zones: [],
        dates: [],
        today,
      },
    );
    const chat = tapper(W, shop, "tg-wait", "telegram");
    await chat.tap({ kind: "start" });
    expect(chat.last().text).toContain("Первый");
    const tg: Tg[] = [];
    const dm: unknown[][] = [];
    // Пауза ещё не прошла — ничего не уходит.
    expect(await runV4Cron("tick", deps(tg, dm))).toMatchObject({ funnelWaits: 0 });
    expect(tg).toEqual([]);
    const r = await runV4Cron("tick", { ...deps(tg, dm), now: later });
    expect(r).toMatchObject({ funnelWaits: 1, funnelWaitsFailed: 0 });
    expect(tg).toHaveLength(1);
    expect(tg[0]).toMatchObject({ chat: "tg-wait" });
    expect(tg[0]!.text).toContain("Второй");
    await runV4Cron("tick", { ...deps(tg, dm), now: later });
    expect(tg).toHaveLength(1);
  });

  it("Instagram: в окне 24 часов — в переписку покупателя; за окном — дело продавцу, не шлём", async () => {
    const shop = buttonShop(
      courses,
      { methods: [], home: "KZ", physical: false },
      {
        pickup: true,
        delivery: true,
        zones: [],
        dates: [],
        today,
      },
    );
    const open = tapper(W, shop, "ig-open", "instagram");
    await open.tap({ kind: "start" }, { conversation: ["conv-open", "acc-ig"] });
    const closed = tapper(W, shop, "ig-closed", "instagram");
    await closed.tap({ kind: "start" }, { conversation: ["conv-closed", "acc-ig"] });
    await pg.query(
      "update v4.buyer_channels set last_inbound_at = now() - interval '2 days' where external_id = 'ig-closed'",
    );
    const tg: Tg[] = [];
    const dm: unknown[][] = [];
    const r = await runV4Cron("tick", { ...deps(tg, dm), now: later });
    expect(r).toMatchObject({ funnelWaits: 1, funnelWaitsWindow: 1 });
    expect(dm).toHaveLength(1);
    expect(dm[0]![0]).toBe("conv-open");
    expect(dm[0]![1]).toBe("acc-ig");
    expect(String(dm[0]![2])).toContain("Второй");
    const cases = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.cases where bot_id = $1 and detail->>'reason' = 'window_closed'",
      [W],
    );
    expect(cases.rows[0]!.n).toBe(1);
    // Исходящая карточка окно не продлевает.
    const seen = await pg.query<{ fresh: boolean }>(
      "select last_inbound_at > now() - interval '1 day' fresh from v4.buyer_channels where external_id = 'ig-closed'",
    );
    expect(seen.rows[0]!.fresh).toBe(false);
  });
});

describe("рассылка покупателям Telegram", () => {
  it("каждый покупатель Telegram получил карточку один раз; Instagram не трогаем; бюджет продолжает", async () => {
    const asW = pgliteV4(pg, { botId: W });
    const saved = await saveFunnel(asW, {
      botId: W,
      name: "Акция",
      triggerKind: "broadcast",
      triggerValue: "promo",
      steps: [{ kind: "card", payload: { productId: ids.second } }],
    });
    for (const id of ["b-1", "b-2", "b-3"])
      await touchBuyer(asW, { botId: W, channel: "telegram", externalId: id });
    await touchBuyer(asW, { botId: W, channel: "instagram", externalId: "b-ig" });
    const audience = (
      await pg.query<{ id: string }>(
        "select external_id id from v4.buyer_channels where bot_id = $1 and channel = 'telegram' order by external_id",
        [W],
      )
    ).rows.map((r) => r.id);
    const got: { chatId: string; text: string }[] = [];
    const post = async (m: CardPost) => {
      got.push({ chatId: m.chatId, text: m.text });
      return "sent" as const;
    };
    const ctx = { tenant: { id: W, settings: { served_by: "v4" } } } as unknown as TenantContext;
    const v2 = { tenant: { id: W, settings: { served_by: "v2" } } } as unknown as TenantContext;
    expect(
      await runV4Broadcast(v2, { funnelId: saved.id, runId: "r-x" }, { db: asW, post }),
    ).toEqual({ ok: false, code: "not_v4" });
    expect(got).toEqual([]);

    // Бюджет вышел после первого — «ещё раз» тем же номером продолжает с оставшихся.
    let clock = 0;
    const part = await runV4Broadcast(
      ctx,
      { funnelId: saved.id, runId: "r-1" },
      { db: asW, post, budgetMs: 5, now: () => (clock += 4) },
    );
    expect(part).toMatchObject({ ok: true, sent: 1, more: true });
    const rest = await runV4Broadcast(ctx, { funnelId: saved.id, runId: "r-1" }, { db: asW, post });
    expect(rest).toMatchObject({ ok: true, sent: audience.length - 1, repeat: 1, more: false });
    expect(got.map((m) => m.chatId).sort()).toEqual(audience);
    expect(got.every((m) => m.text.includes("Второй"))).toBe(true);
    expect(got.some((m) => m.chatId === "b-ig")).toBe(false);

    // Повтор того же номера (двойной клик) никому не шлёт второй раз.
    const again = await runV4Broadcast(
      ctx,
      { funnelId: saved.id, runId: "r-1" },
      { db: asW, post },
    );
    expect(again).toMatchObject({ sent: 0, repeat: audience.length });
    expect(got).toHaveLength(audience.length);
  });
});
