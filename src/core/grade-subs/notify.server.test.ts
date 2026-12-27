import { describe, expect, it } from "vitest";
import { fakeDb } from "../../../tests/fake-db";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { gradeNotices, type GradeNotice } from "./notify.server";
import { CONFIG_KEY, materialsKey } from "./store.server";

/** Сообщения подписчикам по-настоящему: заказы и файлы в базе, отметки — условной записью. */
const T = "11111111-2222-3333-4444-555555555555";
const P_WEEK = "aaaaaaaa-bbbb-4ccc-8ddd-000000000001";
const CONFIG = {
  openTime: "08:00",
  quarters: [{ id: "q3", title: "3 четверть", start: "2027-01-11", weeks: 10, holidays: [6] }],
  classes: [
    {
      id: "c1",
      title: "1 класс",
      open: true,
      subjects: [{ id: "math", title: "Математика" }],
      products: { week: P_WEEK },
    },
  ],
};
/** Неделя 2 открылась в пн 18.01.2027 08:00 Алматы (03:00 UTC). */
const MON_W2 = Date.parse("2027-01-18T05:00:00Z");
const SAT_W2 = Date.parse("2027-01-23T06:00:00Z");
const SUN_W2 = Date.parse("2027-01-24T06:00:00Z");
const MON_W3 = Date.parse("2027-01-25T04:00:00Z");

function shop(opts: { files?: boolean } = {}) {
  const db = fakeDb({ unique: { app_settings: [["bot_id", "key"]] } });
  db.tables.app_settings = [
    { bot_id: T, key: CONFIG_KEY, value: JSON.stringify(CONFIG) },
    ...(opts.files === false
      ? []
      : [
          {
            bot_id: T,
            key: materialsKey("c1", "math", "q3:2"),
            value: JSON.stringify({
              files: [{ path: `${T}/0123456789abcdef01234567.pdf`, name: "a.pdf", size: 1 }],
              links: [],
            }),
          },
        ]),
  ];
  // Неделя 2 оплачена в её первый день, через час после открытия.
  db.tables.orders = [
    { id: 1, bot_id: T, status: "delivered", telegram_id: 501, created_at: "2027-01-18T04:00:00Z" },
  ];
  db.tables.order_items = [{ id: "i1", bot_id: T, order_id: 1, product_id: P_WEEK }];
  const ctx = {
    tenant: { id: T, settings: { grade_subs: true } },
    db,
    timezone: "Asia/Almaty",
  } as unknown as TenantContext;
  const sent: GradeNotice[] = [];
  const send = async (n: GradeNotice) => (sent.push(n), true);
  return { ctx, sent, send, db };
}

const kinds = (s: GradeNotice[]) =>
  s.map(
    (n) =>
      (n.notice.kind === "warn" ? `warn${n.notice.daysLeft}` : n.notice.kind) +
      `:${n.notice.week.no}`,
  );

describe("сообщения подписок по классам", () => {
  it("неделя открыта → за 2 дня → в последний день → закончилась, каждое один раз", async () => {
    const s = shop();
    await gradeNotices(s.ctx, s.send, MON_W2);
    await gradeNotices(s.ctx, s.send, MON_W2 + 600_000);
    await gradeNotices(s.ctx, s.send, SAT_W2);
    await gradeNotices(s.ctx, s.send, SAT_W2 + 600_000);
    await gradeNotices(s.ctx, s.send, SUN_W2);
    await gradeNotices(s.ctx, s.send, MON_W3);
    await gradeNotices(s.ctx, s.send, MON_W3 + 600_000);
    expect(kinds(s.sent)).toEqual(["open:2", "warn2:2", "warn1:2", "end:2"]);
  });

  it("пустую неделю не объявляем", async () => {
    const s = shop({ files: false });
    const r = await gradeNotices(s.ctx, s.send, MON_W2);
    expect(r.sent).toBe(0);
    expect(s.sent).toEqual([]);
  });

  it("два крона одновременно — сообщение уходит один раз", async () => {
    const s = shop();
    await Promise.all([
      gradeNotices(s.ctx, s.send, MON_W2),
      gradeNotices(s.ctx, s.send, MON_W2),
      gradeNotices(s.ctx, s.send, MON_W2),
    ]);
    expect(kinds(s.sent)).toEqual(["open:2"]);
  });

  it("неудачная отправка не повторяется: сообщение могло дойти", async () => {
    const s = shop();
    let calls = 0;
    const fail = async () => (calls++, false);
    const r = await gradeNotices(s.ctx, fail, MON_W2);
    expect(r).toMatchObject({ failed: 1, sent: 0 });
    await gradeNotices(s.ctx, fail, MON_W2 + 600_000);
    expect(calls).toBe(1);
  });

  it("неоплаченный чек — сообщений нет", async () => {
    const s = shop();
    (s.db.tables.orders as Array<{ status: string }>)[0]!.status = "awaiting_confirmation";
    await gradeNotices(s.ctx, s.send, MON_W2);
    expect(s.sent).toEqual([]);
  });

  it("заблокировал бота: отметка, дальше не пишем; /start снимает отметку — пишем снова", async () => {
    const s = shop();
    let calls = 0;
    const blocked = async () => (calls++, "blocked" as const);
    const r = await gradeNotices(s.ctx, blocked, MON_W2);
    expect(r).toMatchObject({ blocked: 1, sent: 0 });
    const rows = () => s.db.tables.app_settings as Array<{ key: string }>;
    expect(rows().some((x) => x.key === "gsub_x:501")).toBe(true);
    await gradeNotices(s.ctx, blocked, SAT_W2);
    expect(calls).toBe(1);
    s.db.tables.app_settings = rows().filter((x) => x.key !== "gsub_x:501");
    await gradeNotices(s.ctx, s.send, SAT_W2);
    expect(kinds(s.sent)).toEqual(["warn2:2"]);
  });
});
