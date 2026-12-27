import { describe, expect, it } from "vitest";
import { fakeDb } from "../../../tests/fake-db";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { listBlocked, listCustomers, searchCustomers, setBlocked } from "./admin";

const BOT = "00000000-0000-0000-0000-000000000001";
const OTHER = "00000000-0000-0000-0000-000000000002";

function setup() {
  const db = fakeDb({ maxRows: 1000 });
  db.tables.bot_users = [
    {
      bot_id: BOT,
      user_key: "tg:1",
      platform: "telegram",
      telegram_id: 1,
      username: "anna",
      first_name: "Анна",
      loyalty_points: 0,
      created_at: "2026-10-01T00:00:00Z",
    },
  ];
  // Человек 2 заблокирован ещё в v1: бот ему молчит и покупателя не заводит.
  db.tables.blocked_users = [
    { bot_id: BOT, telegram_id: 2, username: "boris", first_name: "Борис", reason: null },
    { bot_id: OTHER, telegram_id: 3, username: "other", first_name: null, reason: null },
  ];
  const ctx = { tenant: { id: BOT, modules: { blocked: true } }, db } as unknown as TenantContext;
  return { ctx, db };
}

describe("чёрный список в «Покупателях»", () => {
  it("показывает заблокированного без записи покупателя, только своего клиента", async () => {
    const { ctx } = setup();
    const blocked = await listBlocked(ctx);
    expect(blocked).toEqual([
      { telegram_id: 2, username: "boris", first_name: "Борис", reason: null },
    ]);
    const rows = await listCustomers(ctx);
    expect(rows.map((r) => r.telegram_id)).toEqual([1]);
  });

  it("«Разблокировать» из этого списка снимает блок: строки больше нет", async () => {
    const { ctx, db } = setup();
    await setBlocked(ctx, 2, false);
    expect(await listBlocked(ctx)).toEqual([]);
    expect(db.tables.blocked_users!.map((r) => r.telegram_id)).not.toContain(2);
  });

  it("чёрный список больше одной страницы читается целиком", async () => {
    const { ctx, db } = setup();
    db.tables.blocked_users = Array.from({ length: 2500 }, (_, i) => ({
      bot_id: BOT,
      telegram_id: 1000 + i,
      username: null,
      first_name: null,
      reason: null,
    }));
    expect(await listBlocked(ctx)).toHaveLength(2500);
  });

  it("не прочиталось — ошибка, а не «никто не заблокирован»", async () => {
    const { ctx } = setup();
    const broken = {
      ...ctx,
      db: {
        from: () => ({
          select: () => ({
            eq: () => ({
              order: () => ({
                range: async () => ({ data: null, error: { message: "boom" } }),
              }),
            }),
          }),
        }),
      },
    } as unknown as TenantContext;
    await expect(listBlocked(broken)).rejects.toThrow();
  });

  it("поиск по «@ник» находит покупателя (ник в базе без собачки)", async () => {
    const { ctx } = setup();
    const rows = await listCustomers(ctx, "@anna");
    expect(rows.map((r) => r.telegram_id)).toEqual([1]);
  });

  it("ник с подчёркиванием «@Frog1f_1» находится (символ не заменяется пробелом)", async () => {
    const { ctx, db } = setup();
    db.tables.bot_users!.push({
      bot_id: BOT,
      user_key: "tg:5",
      platform: "telegram",
      telegram_id: 5,
      username: "Frog1f_1",
      first_name: "Яков",
      loyalty_points: 0,
      created_at: "2026-10-02T00:00:00Z",
    });
    expect((await listCustomers(ctx, "@Frog1f_1")).map((r) => r.telegram_id)).toEqual([5]);
    expect((await listCustomers(ctx, "frog1f_")).map((r) => r.telegram_id)).toEqual([5]);
  });

  describe("поиск покупателя", () => {
    function many() {
      const { ctx, db } = setup();
      db.tables.bot_users!.push(
        {
          bot_id: BOT,
          user_key: "tg:777000111",
          platform: "telegram",
          telegram_id: 777000111,
          username: "aiko.shop",
          first_name: "Анна",
          last_name: "Иванова",
          contact_phone: "+7 (777) 123-45-67",
          email: "Anna.I@mail.kz",
          loyalty_points: 0,
          created_at: "2026-10-03T00:00:00Z",
        },
        {
          bot_id: BOT,
          user_key: "ig:998877",
          platform: "instagram",
          telegram_id: 998877,
          username: "insta_girl",
          first_name: "Иван",
          last_name: "Петров",
          contact_phone: "87011112233",
          loyalty_points: 0,
          created_at: "2026-10-04T00:00:00Z",
        },
      );
      return ctx;
    }
    const ids = async (ctx: TenantContext, q: string) =>
      (await listCustomers(ctx, q)).map((r) => r.telegram_id);

    it("имя и фамилия в любом порядке, ник с точкой, почта", async () => {
      const ctx = many();
      expect(await ids(ctx, "Анна Иванова")).toEqual([777000111]);
      expect(await ids(ctx, "иванова анна")).toEqual([777000111]);
      expect(await ids(ctx, "@aiko.shop")).toEqual([777000111]);
      expect(await ids(ctx, "anna.i@mail")).toEqual([777000111]);
      expect(await ids(ctx, "Анна Петров")).toEqual([]);
    });

    it("телефон в любой записи и хвост номера", async () => {
      const ctx = many();
      expect(await ids(ctx, "+77771234567")).toEqual([777000111]);
      expect(await ids(ctx, "8 777 123 45 67")).toEqual([777000111]);
      expect(await ids(ctx, "4567")).toEqual([777000111]);
      expect(await ids(ctx, "+7 701 111-22-33")).toEqual([998877]);
    });

    it("номер Telegram и ключ покупателя", async () => {
      const ctx = many();
      expect(await ids(ctx, "777000111")).toEqual([777000111]);
      expect(await ids(ctx, "ig:998877")).toEqual([998877]);
    });

    it("сколько подошло всего, когда показаны не все", async () => {
      const ctx = many();
      const page = await searchCustomers(ctx, "", 2);
      expect(page.rows.map((r) => r.telegram_id)).toEqual([998877, 777000111]);
      expect(page.total).toBe(3);
    });
  });
});
