import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sha256Hex } from "@/lib/hash";
import { loadV4BuyerCard } from "@/app/admin/v4-buyer.server";
import { loadV4School, loadV4Student, submitV4Homework } from "@/app/admin/v4-school.server";
import { loadV4Money } from "@/app/operator/v4-attention.server";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { recordPayment } from "../core/money/money";
import { addLesson, placeOrder } from "../core/platform";
import { pgliteV4, v4Db } from "../test/pg";
import type { CheckoutShop } from "./checkout-card";
import { runShopHook } from "./shop-hook";
import type { ShopTap } from "./shop-turn";
import { PHOTO_TO_SELLER } from "./words";
import { clientCard } from "../screens/operator-desk";

/**
 * Среда 9 декабря. Заказ собирается из вебхука. Карточка покупателя,
 * школа и книга оператора читают то, что ход записал.
 */

const A = "a9a9a9a9-0000-4000-8000-000000000091";
const labels = { ru: "Казахстан", kk: "Қазақстан", en: "Kazakhstan", uz: "Qozog'iston" };
const pay = { ru: "Перевод", kk: "Аударым", en: "Transfer", uz: "O'tkazma" };
const digital: CheckoutShop = {
  physical: false,
  flowers: false,
  countries: [{ id: "KZ", label: labels }],
  payMethods: [{ id: "transfer", label: pay }],
  zones: [],
  dates: [],
  minDate: "2026-12-09",
};
const physical: CheckoutShop = {
  ...digital,
  physical: true,
  dates: ["2026-12-20"],
  zones: [
    {
      id: "center",
      label: { ru: "Центр", kk: "Орталық", en: "Center", uz: "Markaz" },
      feeMinor: 150000,
      currency: "KZT",
    },
  ],
};

let pg: PGlite;
let productId = "";
const db = () => pgliteV4(pg, { botId: A });
const svc = () => pgliteV4(pg);
const ctx = {
  tenant: { id: A, modules: { courses: true } },
} as unknown as TenantContext;

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  productId = (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Палитра', 'file', 5000) returning id",
      [A],
    )
  ).rows[0]!.id;
}, 60_000);
afterAll(async () => pg.close());

function session(chatId: string, shop: CheckoutShop) {
  const calls: { text: string; edit?: string }[] = [];
  const proofs = new Map<string, Uint8Array>();
  let n = 0;
  const send = async (message: { text: string; editMessageId?: string }) => {
    calls.push({
      text: message.text,
      ...(message.editMessageId ? { edit: message.editMessageId } : {}),
    });
    return { outcome: "sent" as const, messageId: "m1" };
  };
  const tap = (tap: ShopTap) =>
    runShopHook(db(), {
      botId: A,
      shop,
      send,
      saveProof: async (path, bytes) => {
        proofs.set(path, bytes);
      },
      event: {
        eventId: `${chatId}-${tap.kind}-${++n}-${Math.random().toString(16).slice(2)}`,
        channel: "telegram",
        chatId,
        tap,
      },
    });
  return { calls, tap, proofs };
}

async function orders(): Promise<number> {
  const r = await pg.query<{ n: number }>(
    "select count(*)::int n from v4.orders where bot_id = $1",
    [A],
  );
  return r.rows[0]!.n;
}

describe("среда: заказ из вебхука", () => {
  it("язык, страна и оплата собирают один заказ, восемь нажатий — одна строка", async () => {
    const s = session("d1", digital);
    await s.tap({ kind: "button", data: `open:${productId}` });
    await s.tap({ kind: "button", data: "lang:ru" });
    await s.tap({ kind: "button", data: "country:KZ" });
    const before = await orders();
    for (let i = 0; i < 8; i++) await s.tap({ kind: "button", data: "pay:transfer" });
    expect(s.calls.at(-1)?.text).toContain("Осталось оплатить");
    expect(await orders()).toBe(before + 1);
    const row = await pg.query<{ status: string }>(
      "select status from v4.orders where bot_id = $1",
      [A],
    );
    expect(row.rows[0]!.status).not.toBe("paid");
  });

  it("физическое получение пишет дату, ранняя дата остаётся на дате", async () => {
    const s = session("p1", physical);
    await s.tap({ kind: "button", data: `open:${productId}` });
    await s.tap({ kind: "button", data: "lang:ru" });
    await s.tap({ kind: "button", data: "country:KZ" });
    await s.tap({ kind: "button", data: "pay:transfer" });
    await s.tap({ kind: "button", data: "get:delivery" });
    await s.tap({ kind: "button", data: "date:2026-12-01" });
    expect(s.calls.at(-1)?.text).toContain("Дата");
    await s.tap({ kind: "button", data: "date:2026-12-20" });
    await s.tap({ kind: "button", data: "zone:center" });
    expect(s.calls.at(-1)?.text).toContain("адрес");
    await s.tap({ kind: "text", text: "Абая 1" });
    await s.tap({ kind: "text", text: "+7 701 000 00 00" });
    await s.tap({ kind: "button", data: "done" });
    expect(await orders()).toBe(2);
    const step = await pg.query<{ on: string }>(
      "select fulfill_on::text as on from v4.orders where bot_id = $1 and fulfill_on is not null",
      [A],
    );
    expect(step.rows.some((r) => String(r.on).startsWith("2026-12-20"))).toBe(true);
  });

  it("сбой между заказом и доставкой: повтор того же события дописывает, второго заказа нет (3.3)", async () => {
    const s = session("p3", physical);
    await s.tap({ kind: "button", data: `open:${productId}` });
    await s.tap({ kind: "button", data: "lang:ru" });
    await s.tap({ kind: "button", data: "country:KZ" });
    await s.tap({ kind: "button", data: "pay:transfer" });
    await s.tap({ kind: "button", data: "get:delivery" });
    await s.tap({ kind: "button", data: "date:2026-12-20" });
    await s.tap({ kind: "button", data: "zone:center" });
    await s.tap({ kind: "text", text: "Абая 3" });
    const before = await orders();
    const real = db();
    let broke = false;
    const flaky = {
      call: async (fn: string, args: Record<string, unknown>) => {
        if (fn === "set_fulfillment" && !broke) {
          broke = true;
          throw new Error("обрыв базы");
        }
        return real.call(fn, args);
      },
    };
    const event = {
      eventId: "p3-address-retry",
      channel: "telegram" as const,
      chatId: "p3",
      tap: { kind: "text" as const, text: "+7 701 000 00 03" },
    };
    const send = async () => ({ outcome: "sent" as const, messageId: "m1" });
    await expect(runShopHook(flaky, { botId: A, shop: physical, send, event })).rejects.toThrow(
      "обрыв базы",
    );
    await runShopHook(real, { botId: A, shop: physical, send, event });
    expect(await orders()).toBe(before + 1);
    const row = await pg.query<{
      on: string | null;
      kind: string | null;
      address: string | null;
      phone: string | null;
      delivery: string;
      sub: string;
      total: string;
    }>(
      `select fulfill_on::text as on, pay_kind as kind, fulfill_address as address, fulfill_phone as phone,
              delivery_minor::text as delivery, subtotal_minor::text as sub, total_minor::text as total
         from v4.orders where bot_id = $1 order by created_at desc, id desc limit 1`,
      [A],
    );
    expect(row.rows[0]?.on?.startsWith("2026-12-20")).toBe(true);
    expect(row.rows[0]?.kind).toBe("transfer");
    expect(row.rows[0]?.address).toBe("Абая 3");
    expect(row.rows[0]?.phone).toBe("+77010000003");
    // Платная зона (119): плата в сумме заказа, повтор после обрыва не удвоил её.
    expect(row.rows[0]?.delivery).toBe("150000");
    expect(Number(row.rows[0]?.total)).toBe(Number(row.rows[0]?.sub) + 150000);
  });

  it("цифровой и складской товар в одной корзине не собираются", async () => {
    const thing = (
      await pg.query<{ id: string }>(
        "insert into v4.products (bot_id, title, kind, base_price_minor, track_stock) values ($1, 'Коробка', 'file', 1000, true) returning id",
        [A],
      )
    ).rows[0]!.id;
    const who = (
      await db().call("find_buyer", {
        p_bot_id: A,
        p_channel: "telegram",
        p_external_id: "d1",
      })
    )[0]?.find_buyer;
    const before = await orders();
    const mixed = await placeOrder(db(), {
      botId: A,
      buyerId: String(who),
      country: "KZ",
      productIds: [productId, thing],
      by: "bot",
    });
    expect(mixed.ok).toBe(false);
    if (!mixed.ok) expect(mixed.code).toBe("mixed_cart");
    expect(await orders()).toBe(before);
  });

  it("чек кладёт файл в хранилище, оплачено не ставится, карточка статуса правит то же сообщение", async () => {
    const order = (
      await pg.query<{ id: string }>(
        "select id from v4.orders where bot_id = $1 order by no limit 1",
        [A],
      )
    ).rows[0]!.id;
    const mem = await pg.query<{ memory: { orderId?: string } }>(
      "select shop_memory as memory from v4.buyer_channels where bot_id = $1 and external_id = 'd1'",
      [A],
    );
    expect(mem.rows[0]?.memory.orderId).toBe(order);
    const s = session("d1", digital);
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const posted = await s.tap({ kind: "photo", bytes });
    expect(posted.sent).toBe(true);
    expect(s.calls[0]?.text).toContain("Не оплачено");
    const fingerprint = sha256Hex(bytes);
    const path = `${A}/receipt-${fingerprint}`;
    expect(Array.from(s.proofs.get(path) ?? [])).toEqual(Array.from(bytes));
    // Байтов чека в базе нет (14.6): только путь и хеш.
    const body = await pg.query<{ status: string; path: string }>(
      "select status, storage_path path from v4.receipts where order_id = $1",
      [order],
    );
    expect(body.rows[0]!.path).toBe(path);
    expect(body.rows[0]!.status).toBe("waiting");
    const paid = await pg.query<{ status: string }>("select status from v4.orders where id = $1", [
      order,
    ]);
    expect(paid.rows[0]!.status).not.toBe("paid");
    await recordPayment(db(), {
      botId: A,
      orderId: order,
      amountMinor: 1000,
      currency: "KZT",
      method: "transfer",
      externalRef: "part-1",
      by: "test",
    });
    s.calls.length = 0;
    await s.tap({ kind: "refresh" });
    expect(s.calls[0]?.edit).toBe("m1");
    expect(s.calls[0]?.text).toContain("Задаток");
    expect(s.calls[0]?.text).not.toMatch(/^0\.00/);
  });

  it("фото без заказа остаётся файлом, покупатель слышит, что его передали продавцу", async () => {
    const s = session("stranger", digital);
    const bytes = new Uint8Array([5, 5, 5, 5]);
    const posted = await s.tap({ kind: "photo", bytes });
    expect(posted.sent).toBe(true);
    expect(s.calls.map((c) => c.text)).toEqual([PHOTO_TO_SELLER.ru]);
    const path = `${A}/receipt-${sha256Hex(bytes)}`;
    expect(Array.from(s.proofs.get(path) ?? [])).toEqual(Array.from(bytes));
    const row = await pg.query<{ path: string | null }>(
      `select detail->>'storagePath' path from v4.cases
        where bot_id = $1 and kind = 'seller_request' and detail->>'reason' = 'photo_no_order'`,
      [A],
    );
    expect(row.rows).toEqual([{ path }]);
    // Повтор в те же десять минут покупателю не отвечает, файл второго фото всё равно лежит.
    s.calls.length = 0;
    const again = new Uint8Array([6, 6, 6]);
    const quiet = await s.tap({ kind: "photo", bytes: again });
    expect(quiet.sent).toBe(false);
    expect(s.calls).toEqual([]);
    const againPath = `${A}/receipt-${sha256Hex(again)}`;
    expect(Array.from(s.proofs.get(againPath) ?? [])).toEqual(Array.from(again));
    const repeated = await pg.query<{ path: string | null }>(
      `select e.detail->>'storagePath' path from v4.case_events e
        join v4.cases c on c.id = e.case_id
        where c.bot_id = $1 and c.kind = 'seller_request' and e.kind = 'repeated'`,
      [A],
    );
    expect(repeated.rows).toEqual([{ path: againPath }]);
  });

  it("человек — одно дело, текст молчит, старт снимает флаг", async () => {
    const s = session("h1", digital);
    await s.tap({ kind: "button", data: "human" });
    const cases = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.cases where bot_id = $1 and kind = 'handoff'",
      [A],
    );
    expect(cases.rows[0]!.n).toBe(1);
    s.calls.length = 0;
    const quiet = await s.tap({ kind: "text", text: "алло" });
    expect(quiet.sent).toBe(false);
    expect(s.calls).toEqual([]);
    await s.tap({ kind: "button", data: "human" });
    const still = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.cases where bot_id = $1 and kind = 'handoff'",
      [A],
    );
    expect(still.rows[0]!.n).toBe(1);
    const started = await s.tap({ kind: "start" });
    expect(started.sent).toBe(true);
  });

  it("лист покупателя показывает то же число заказов, блок историю не стирает", async () => {
    const buyerId = String(
      (
        await db().call("find_buyer", { p_bot_id: A, p_channel: "telegram", p_external_id: "d1" })
      )[0]?.find_buyer,
    );
    const mine = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.orders where bot_id = $1 and buyer_id = $2",
      [A, buyerId],
    );
    const card = await loadV4BuyerCard(ctx, { telegramId: "d1", lang: "ru" }, db());
    expect(card.state).toBe("ready");
    if (card.state !== "ready") return;
    expect(card.text).toContain(`Заказы: ${mine.rows[0]!.n}`);
    await db().call("block_buyer", {
      p_bot_id: A,
      p_buyer_id: buyerId,
      p_reason: "спам",
      p_by: "karim",
    });
    const blocked = await loadV4BuyerCard(ctx, { telegramId: "d1", lang: "ru" }, db());
    expect(blocked.state).toBe("ready");
    if (blocked.state === "ready") expect(blocked.text).toContain(`Заказы: ${mine.rows[0]!.n}`);
    expect(
      (
        await pg.query<{ n: number }>(
          "select count(*)::int n from v4.orders where bot_id = $1 and buyer_id = $2",
          [A, buyerId],
        )
      ).rows[0]!.n,
    ).toBe(mine.rows[0]!.n);
    expect(card.text).not.toContain("token");
  });

  it("книга оператора держит валюты раздельно, платформу отдельно от магазина", async () => {
    const invoice = (
      await pg.query<{ id: string }>(
        `insert into v4.invoices (bot_id, period, tariff, tariff_minor, currency, status, confirmed_at, confirmed_by)
         values ($1, '2026-11-01', 'base', 5000, 'KZT', 'confirmed', now(), 'op') returning id`,
        [A],
      )
    ).rows[0]!.id;
    await pg.query(
      `insert into v4.ledger (bot_id, book, kind, amount_minor, currency, method, external_ref, created_by, invoice_id)
       values
         ($1, 'sales', 'payment', 1000, 'KZT', 'transfer', 's-kzt', 'test', null),
         ($1, 'sales', 'refund', -100, 'KZT', 'transfer', 's-back', 'test', null),
         ($1, 'sales', 'payment', 200, 'USD', 'transfer', 's-usd', 'test', null),
         ($1, 'billing', 'payment', 5000, 'KZT', 'transfer', 'b-kzt', 'test', $2)`,
      [A, invoice],
    );
    const money = await loadV4Money(svc());
    expect(money.state).toBe("ready");
    if (money.state !== "ready") return;
    expect(money.sales).toContain("9.00 KZT");
    expect(money.sales).toContain("2.00 USD");
    expect(money.billing).toContain("50.00 KZT");
    expect(money.sales).not.toContain("50.00 KZT");
    const face = clientCard({
      botId: A,
      name: "Лавка",
      niche: "цветы",
      modules: ["shop"],
      tokenSet: true,
      channels: ["telegram"],
      team: [],
      note: "",
      paused: false,
      servedBy: "v2",
    });
    expect(face).toContain("Токен у оператора");
    expect(face).not.toContain("123456:ABC");
    expect(face).toContain("served_by v2");
  });

  it("школа без модуля молчит, домашка впереди без предыдущего урока закрыта", async () => {
    const off = await loadV4School(
      { tenant: { id: A, modules: { courses: false } } } as unknown as TenantContext,
      "ru",
      db(),
    );
    expect(off.state).toBe("off");
    const course = (
      await pg.query<{ id: string }>(
        "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Клуб', 'club', 1000) returning id",
        [A],
      )
    ).rows[0]!.id;
    const first = await addLesson(db(), {
      botId: A,
      productId: course,
      title: "Первый",
      position: 1,
    });
    const second = await addLesson(db(), {
      botId: A,
      productId: course,
      title: "Второй",
      position: 1,
    });
    if (!first.ok || !second.ok) throw new Error("lesson");
    const buyer = String(
      (
        await db().call("find_buyer", { p_bot_id: A, p_channel: "telegram", p_external_id: "d1" })
      )[0]?.find_buyer,
    );
    await pg.query(
      `insert into v4.access (bot_id, buyer_id, product_id, kind, status, source, starts_at, ends_at, created_by)
       values ($1, $2, $3, 'club', 'active', 'manual', now(), now() + interval '30 days', 'seller:test')`,
      [A, buyer, course],
    );
    const locked = await submitV4Homework(
      ctx,
      { buyerId: buyer, lessonId: second.value, body: "рано", by: "panel" },
      db(),
    );
    expect(locked.ok).toBe(false);
    if (!locked.ok) expect(locked.code).toBe("lesson_locked");
    const screen = await loadV4School(ctx, "kk", db());
    expect(screen.state).toBe("ready");
    if (screen.state === "ready") expect(screen.text).toContain("Мектеп");

    // Карточка ученика показывает уроки курса: пройден, открыт, закрыт (17.10).
    const lessons = (
      await pg.query<{ id: string; title: string; position: number }>(
        "select id, title, position from v4.lessons where product_id = $1 order by position",
        [course],
      )
    ).rows;
    await db().call("buyer_complete_lesson", {
      p_bot_id: A,
      p_buyer_id: buyer,
      p_lesson_id: lessons[0]!.id,
    });
    await pg.query("update v4.lessons set open_day = 5 where id = $1", [lessons[1]!.id]);
    const card = await loadV4Student(ctx, { buyerId: buyer, lang: "ru" }, db());
    expect(card.state).toBe("ready");
    if (card.state === "ready") {
      expect(card.text).toContain("«Клуб»");
      expect(card.text).toContain(`✓ 1. ${lessons[0]!.title}`);
      expect(card.text).toMatch(
        new RegExp(`2\\. ${lessons[1]!.title} — откроется \\d{4}-\\d{2}-\\d{2}`),
      );
    }
  });
});
