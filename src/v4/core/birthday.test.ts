import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { touchBuyer } from "./platform";
import { pgliteV4, v4Db } from "../test/pg";
import {
  birthdayGreeting,
  buyerBirthdays,
  defaultBirthdayGreeting,
  parseBirthdayDay,
  setBirthdayGreeting,
  setBuyerBirthday,
  showBirthdayDay,
} from "./birthday";
import { notificationButtons, notificationLine } from "../jobs/notify";
import type { QueuedNotification } from "./cases/cases";

/**
 * Поздравление с днём рождения (143), как в v3 (core/funnel/birthday): в день
 * покупателя днём по поясу магазина, раз в год, с {name} и {promo}; 29 февраля в
 * невисокосный год — 28-го; заблокированному и при выключенной настройке — нет.
 */
const A = "bdbdbdbd-0000-4000-8000-00000000a143";
const B = "bdbdbdbd-0000-4000-8000-00000000b143";
let pg: PGlite;
const db = (bot = A) => pgliteV4(pg, { botId: bot });
const svc = () => pgliteV4(pg);
let n = 0;
// 12:00 по Алматы (UTC+5) 15 марта 2027 (год не високосный).
const NOON = new Date("2027-03-15T07:00:00Z");

async function buyer(day: string | null, name = "Аня", bot = A) {
  const id = await touchBuyer(db(bot), {
    botId: bot,
    channel: "telegram",
    externalId: `bd-${++n}`,
    country: "KZ",
  });
  await pg.query("update v4.buyers set name = $2 where id = $1", [id, name]);
  if (day) {
    const r = await setBuyerBirthday(db(bot), bot, id, day);
    expect(r).toEqual({ ok: true, value: true });
  }
  return id;
}

async function queue(now: Date) {
  const r = await svc().call("queue_birthdays", { p_bot_id: A, p_now: now.toISOString() });
  return Number(r[0]?.queue_birthdays);
}

async function sent(buyerId: string) {
  const r = await pg.query<{ text: string; year: number }>(
    "select params->>'text' text, (params->>'year')::int as year from v4.notifications where bot_id = $1 and kind = 'birthday' and params->>'buyer_id' = $2 order by created_at, id",
    [A, buyerId],
  );
  return r.rows;
}

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
}, 60_000);
afterAll(async () => pg.close());

describe("день покупателя", () => {
  it("разбор ввода продавца, как в v3", () => {
    expect(parseBirthdayDay("15.03")).toBe("03-15");
    expect(parseBirthdayDay("5/3/1990")).toBe("03-05");
    expect(parseBirthdayDay("03-15")).toBe("03-15");
    expect(parseBirthdayDay("29.02")).toBe("02-29");
    expect(parseBirthdayDay("30.02")).toBeNull();
    expect(parseBirthdayDay("завтра")).toBeNull();
    expect(showBirthdayDay("03-15")).toBe("15.03");
  });

  it("база: неверный день — отказ; пусто стирает; чужой магазин — отказ", async () => {
    const id = await buyer(null);
    expect(await setBuyerBirthday(db(), A, id, "02-30")).toEqual({
      ok: false,
      code: "birthday_bad",
    });
    expect(await setBuyerBirthday(db(), A, id, "13-01")).toEqual({
      ok: false,
      code: "birthday_bad",
    });
    await setBuyerBirthday(db(), A, id, "07-01");
    expect((await buyerBirthdays(db(), A, [id])).get(id)).toBe("07-01");
    await setBuyerBirthday(db(), A, id, null);
    expect((await buyerBirthdays(db(), A, [id])).has(id)).toBe(false);
    expect(await setBuyerBirthday(db(B), A, id, "07-01")).toEqual({
      ok: false,
      code: "foreign_bot",
    });
  });
});

describe("поздравление", () => {
  it("по умолчанию выключено — никому; включили — в свой день, раз в год, днём", async () => {
    expect(await birthdayGreeting(db(), A)).toEqual(defaultBirthdayGreeting());
    const today = await buyer("03-15", "Берик");
    const other = await buyer("03-16");
    expect(await queue(NOON)).toBe(0);
    expect(await setBirthdayGreeting(db(), A, { enabled: true, text: "  ", promo: "" })).toEqual({
      ok: false,
      code: "birthday_bad",
    });
    const ok = await setBirthdayGreeting(db(), A, {
      enabled: true,
      text: "{name}, с днём рождения! Код {promo}",
      promo: " bday ",
    });
    expect(ok.ok && ok.value.promo).toBe("BDAY");
    // Ночью — нет.
    expect(await queue(new Date("2027-03-14T19:30:00Z"))).toBe(0);
    await queue(NOON);
    await queue(new Date(NOON.getTime() + 3_600_000));
    expect(await sent(today)).toEqual([{ text: "Берик, с днём рождения! Код BDAY", year: 2027 }]);
    expect(await sent(other)).toEqual([]);
    // Через год — снова.
    await queue(new Date("2028-03-15T07:00:00Z"));
    expect((await sent(today)).map((r) => r.year)).toEqual([2027, 2028]);
  });

  it("29 февраля в невисокосный год — 28-го; заблокированному — нет; без имени — без запятой", async () => {
    const leap = await buyer("02-29", "");
    const blocked = await buyer("02-28");
    await pg.query("update v4.buyers set name = null where id = $1", [leap]);
    await db().call("block_buyer", {
      p_bot_id: A,
      p_buyer_id: blocked,
      p_reason: "спам",
      p_by: "seller",
    });
    await queue(new Date("2027-02-28T07:00:00Z"));
    expect(await sent(leap)).toEqual([{ text: "с днём рождения! Код BDAY", year: 2027 }]);
    expect(await sent(blocked)).toEqual([]);
  });

  it("чужой магазин настройку не меняет; уведомление — текст продавца и кнопка в каталог", async () => {
    await expect(
      db(B).call("set_birthday_greeting", {
        p_bot_id: A,
        p_enabled: false,
        p_text: "x",
        p_promo: "",
      }),
    ).rejects.toThrow(/foreign_bot/);
    const q = {
      audience: "buyer",
      kind: "birthday",
      orderId: null,
      params: { text: "С днём рождения" },
    } as unknown as QueuedNotification;
    expect(notificationLine(q, "ru")).toBe("С днём рождения");
    expect(notificationButtons(q, "kk")).toEqual([
      { label: expect.any(String), data: "catalog" },
      { label: "🔕 Жазылымнан шығу", data: "unsub" },
    ]);
  });
});
