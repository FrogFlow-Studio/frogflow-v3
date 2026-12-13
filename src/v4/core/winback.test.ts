import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { placeOrder, saveProduct, touchBuyer } from "./platform";
import { pgliteV4, v4Db } from "../test/pg";
import { defaultWinback, setWinback, winbackSettings } from "./winback";
import { notificationButtons, notificationLine } from "../jobs/notify";
import type { QueuedNotification } from "./cases/cases";

/**
 * Возвратные продажи (125, этап 9.5), как в v3: через days1 после последнего
 * выданного заказа — первое сообщение, через days2 — второе (не раньше суток после
 * первого); не ночью, не выключенной серии, не вернувшемуся (новый заказ,
 * предложение за сутки); новый заказ начинает серию заново.
 */
const A = "adadadad-0000-4000-8000-00000000a125";
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });
const svc = () => pgliteV4(pg);
let product = "";
let n = 0;
const DAY = 86_400_000;
// 12:00 по Алматы (UTC+5).
const NOON = new Date("2026-12-20T07:00:00Z");

async function doneOrder(ageDays: number, name = "Аня") {
  const buyerId = await touchBuyer(db(), {
    botId: A,
    channel: "telegram",
    externalId: `w-${++n}`,
    country: "KZ",
  });
  await pg.query("update v4.buyers set name = $2 where id = $1", [buyerId, name]);
  const o = await placeOrder(db(), {
    botId: A,
    buyerId,
    country: "KZ",
    productIds: [product],
    by: "bot",
  });
  if (!o.ok) throw new Error(o.code);
  const at = new Date(NOON.getTime() - ageDays * DAY).toISOString();
  await pg.query("update v4.orders set status = 'fulfilled', created_at = $2 where id = $1", [
    o.value.id,
    at,
  ]);
  return { buyerId, orderId: o.value.id };
}

async function queue(now: Date) {
  const r = await svc().call("queue_winback", { p_bot_id: A, p_now: now.toISOString() });
  return Number(r[0]?.queue_winback);
}

async function sent(buyerId: string) {
  const r = await pg.query<{ step: number; text: string }>(
    "select (params->>'step')::int step, params->>'text' text from v4.notifications where bot_id = $1 and kind = 'winback' and params->>'buyer_id' = $2 order by created_at, id",
    [A, buyerId],
  );
  return r.rows;
}

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  const p = await saveProduct(db(), { botId: A, title: "Чай", kind: "file", priceMinor: 100_000 });
  if (!p.ok) throw new Error(p.code);
  product = p.value;
}, 60_000);
afterAll(async () => pg.close());

describe("настройка", () => {
  it("по умолчанию выключено; проверка сроков; сохранение", async () => {
    expect(await winbackSettings(db(), A)).toEqual(defaultWinback());
    expect(
      await setWinback(db(), A, { ...defaultWinback(), enabled: true, days1: 30, days2: 20 }),
    ).toEqual({ ok: false, code: "bad_winback" });
    const ok = await setWinback(db(), A, {
      ...defaultWinback(),
      enabled: true,
      promo: " back10 ",
    });
    expect(ok.ok && ok.value.promo).toBe("BACK10");
    expect((await winbackSettings(db(), A)).enabled).toBe(true);
  });
});

describe("серия", () => {
  it("через 30 дней — первое с именем; повтор не двоит; ночью и раньше — нет", async () => {
    const due = await doneOrder(31);
    const early = await doneOrder(10);
    expect(await queue(new Date("2026-12-20T18:00:00Z"))).toBe(0);
    await queue(NOON);
    await queue(NOON);
    expect(await sent(due.buyerId)).toEqual([
      { step: 1, text: "Аня, давно не виделись! Загляните в каталог — там новинки." },
    ]);
    expect(await sent(early.buyerId)).toEqual([]);
  });

  it("второе — через 60 дней и не раньше суток после первого, с промокодом", async () => {
    const x = await doneOrder(61, "Берик");
    await queue(NOON);
    await queue(new Date(NOON.getTime() + 3_600_000));
    expect((await sent(x.buyerId)).map((r) => r.step)).toEqual([1]);
    await queue(new Date(NOON.getTime() + DAY + 60_000));
    const rows = await sent(x.buyerId);
    expect(rows.map((r) => r.step)).toEqual([1, 2]);
    expect(rows[1]!.text).toBe("Берик, напоминаем о себе: для вас действует промокод BACK10.");
  });

  it("вернувшемуся — нет: новый заказ или предложение за сутки; выключено — никому", async () => {
    const again = await doneOrder(40);
    const o = await placeOrder(db(), {
      botId: A,
      buyerId: again.buyerId,
      country: "KZ",
      productIds: [product],
      by: "bot",
    });
    expect(o.ok).toBe(true);
    const looking = await doneOrder(40);
    // Смотрел товар в чате час назад: свежее предложение.
    await pg.query(
      "insert into v4.offers (id, bot_id, buyer_id, product_ids, currency, prices_minor, total_minor, expires_at, created_at) values ('WBACKAAA', $1, $2, array[$3::uuid], 'KZT', array[100000::bigint], 100000, $4, $4)",
      [A, looking.buyerId, product, new Date(NOON.getTime() - 3_600_000).toISOString()],
    );
    await queue(NOON);
    expect(await sent(again.buyerId)).toEqual([]);
    expect(await sent(looking.buyerId)).toEqual([]);

    const off = await doneOrder(35);
    await setWinback(db(), A, { ...(await winbackSettings(db(), A)), enabled: false });
    expect(await queue(NOON)).toBe(0);
    expect(await sent(off.buyerId)).toEqual([]);
  });

  it("строка с {promo} без промокода убирается; кнопка ведёт в каталог", async () => {
    const r = await pg.query<{ t: string }>("select v4.winback_text($1, null, '') t", [
      "Привет, {name}!\nКод: {promo}\nЖдём вас",
    ]);
    expect(r.rows[0]!.t).toBe("Привет, Здравствуйте!\nЖдём вас");
    const q = {
      audience: "buyer",
      kind: "winback",
      orderId: null,
      params: { text: "Привет" },
    } as unknown as QueuedNotification;
    expect(notificationLine(q, "ru")).toBe("Привет");
    expect(notificationButtons(q, "uz")).toEqual([
      { label: "Katalog", data: "catalog" },
      { label: "🔕 Obunadan chiqish", data: "unsub" },
    ]);
  });
});
