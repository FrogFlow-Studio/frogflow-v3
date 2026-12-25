import { describe, expect, it, vi } from "vitest";
import { fakeDb } from "../../../tests/fake-db";
import { TICKET_QR } from "@/core/builder/engine/blocks/ticket";
import { signInitData } from "@/core/storefront/init-data";
import type { TenantContext } from "@/core/tenant/resolve.server";

vi.mock("@/core/notify/recipients", () => ({ shopAdminIds: async () => ["777"] }));

const { scanAccess, scanTicket } = await import("./scan.server");

const BOT = "11111111-1111-1111-1111-111111111111";
const TOKEN = "123:TEST";
const CODE = "ABCDEFGHJKLMNPQRSTUV";

function setup(settings: Record<string, unknown> = {}) {
  const builder = fakeDb();
  builder.tables.records = [
    {
      id: 1,
      bot_id: BOT,
      table_key: "tickets",
      data: { id: CODE, number: "A-0001", event: "Ночной двор", holder: "Аружан", status: "valid" },
    },
    // Чужой магазин с тем же кодом не мешает: ищем только у себя.
    {
      id: 2,
      bot_id: "22222222-2222-2222-2222-222222222222",
      table_key: "tickets",
      data: { id: CODE, number: "A-0009", status: "valid" },
    },
  ];
  const ctx = {
    db: { schema: () => builder },
    tenant: {
      id: BOT,
      settings: { served_by: "v2", builder_on: true, builder: { live_version: 1 }, ...settings },
      telegramTokenEnc: "enc",
    },
    secrets: { telegramToken: () => TOKEN },
  } as unknown as TenantContext;
  return { ctx, records: builder.tables.records };
}

const initData = (id: number, at = Math.floor(Date.now() / 1000)) =>
  signInitData({ auth_date: String(at), user: JSON.stringify({ id, language_code: "kk" }) }, TOKEN);

describe("сканер билетов «Своего бота»", () => {
  it("пускает администратора магазина по подписи Telegram, остальных нет", async () => {
    const { ctx } = setup();
    expect(await scanAccess(ctx, initData(777))).toEqual({ ok: true, by: "777", lang: "kk" });
    expect(await scanAccess(ctx, initData(555))).toEqual({ ok: false, reason: "staff" });
    expect(await scanAccess(ctx, "user=%7B%22id%22%3A777%7D&hash=00")).toEqual({
      ok: false,
      reason: "auth",
    });
    const old = Math.floor(Date.now() / 1000) - 13 * 3600;
    expect(await scanAccess(ctx, initData(777, old))).toEqual({ ok: false, reason: "expired" });
  });

  it("без своего бота в работе сканер закрыт", async () => {
    expect(await scanAccess(setup({ builder: undefined }).ctx, initData(777))).toEqual({
      ok: false,
      reason: "off",
    });
    expect(await scanAccess(setup({ served_by: "v1" }).ctx, initData(777))).toEqual({
      ok: false,
      reason: "off",
    });
  });

  it("билет проходит один раз, второй скан показывает, когда прошёл", async () => {
    const { ctx, records } = setup();
    const at = new Date("2026-12-26T18:14:00Z");
    const first = await scanTicket(ctx, `${TICKET_QR}${CODE}`, "tg:777", at);
    expect(first).toEqual({
      result: "ok",
      number: "A-0001",
      event: "Ночной двор",
      holder: "Аружан",
    });
    expect(records[0]!.data).toMatchObject({ status: "used", used_by: "tg:777" });
    expect(records[1]!.data).toMatchObject({ status: "valid" });
    const again = await scanTicket(ctx, `${TICKET_QR}${CODE}`, "tg:777");
    expect(again).toMatchObject({ result: "used", number: "A-0001", usedAt: at.toISOString() });
  });

  it("два телефона у двух входов: пройдёт один", async () => {
    const { ctx } = setup();
    const both = await Promise.all([
      scanTicket(ctx, `${TICKET_QR}${CODE}`, "tg:777"),
      scanTicket(ctx, `${TICKET_QR}${CODE}`, "tg:778"),
    ]);
    expect(both.map((r) => r.result).sort()).toEqual(["ok", "used"]);
  });

  it("чужой и выдуманный QR не пускает", async () => {
    const { ctx } = setup();
    expect(await scanTicket(ctx, CODE, "tg:777")).toEqual({ result: "unknown" });
    expect(await scanTicket(ctx, `${TICKET_QR}ZZZZZZZZZZZZZZZZZZZZ`, "tg:777")).toEqual({
      result: "unknown",
    });
  });
});
