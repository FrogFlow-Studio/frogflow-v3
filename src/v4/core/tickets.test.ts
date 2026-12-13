import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { touchBuyer } from "./platform";
import { openCase } from "./cases/cases";
import { pgliteV4, v4Db } from "../test/pg";
import {
  listTickets,
  openTicketNo,
  overdueHours,
  rateTicket,
  setOverdueHours,
  ticketHistory,
  updateTicket,
} from "./tickets";
import { notificationButtons, notificationLine } from "../jobs/notify";
import type { QueuedNotification } from "./cases/cases";

/**
 * Обращения (127, этап 9.7), как в v3: передача продавцу открывает обращение с
 * номером, повтор — в то же; статус и ответственный с условием на версию и с
 * историей; закрытие — одна просьба оценить; оценка один раз; напоминание о
 * вопросе без ответа — одно на отрезок ожидания.
 */
const A = "afafafaf-0000-4000-8000-00000000a127";
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });
const svc = () => pgliteV4(pg);
let n = 0;

async function buyer() {
  return touchBuyer(db(), { botId: A, channel: "telegram", externalId: `t-${++n}`, country: "KZ" });
}

async function handoff(buyerId: string) {
  await openCase(db(), {
    botId: A,
    kind: "handoff",
    dedupeKey: `shop:${buyerId}:${++n}`,
    by: "buyer",
    buyerId,
  });
}

async function say(buyerId: string, author: "buyer" | "seller", at: Date) {
  await pg.query(
    "insert into v4.messages (bot_id, buyer_id, channel, direction, author, text, created_at) values ($1, $2, 'telegram', $3, $4, 'x', $5)",
    [A, buyerId, author === "buyer" ? "in" : "out", author, at.toISOString()],
  );
}

const notes = async (kind: string) =>
  (
    await pg.query<{ n: number }>(
      "select count(*)::int n from v4.notifications where bot_id = $1 and kind = $2",
      [A, kind],
    )
  ).rows[0]!.n;

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
}, 60_000);
afterAll(async () => pg.close());

describe("обращения", () => {
  it("передача продавцу — обращение с номером; повтор — в то же; другой покупатель — следующий номер", async () => {
    const b1 = await buyer();
    const b2 = await buyer();
    await handoff(b1);
    expect(await openTicketNo(db(), A, b1)).toBe(1);
    await handoff(b1);
    expect(await openTicketNo(db(), A, b1)).toBe(1);
    await handoff(b2);
    expect(await openTicketNo(db(), A, b2)).toBe(2);
    const open = await listTickets(db(), A, { status: null });
    expect(open.rows.map((r) => r.no)).toEqual([2, 1]);
    const t1 = open.rows.find((r) => r.no === 1)!;
    expect((await ticketHistory(db(), A, t1.id)).map((e) => e.kind)).toEqual([
      "opened",
      "repeated",
    ]);
  });

  it("статус и ответственный по версии; закрытие — одна просьба оценить; оценка один раз", async () => {
    const b = await buyer();
    await handoff(b);
    const t = (await listTickets(db(), A, { status: "open" })).rows.find((r) => r.buyerId === b)!;
    const r1 = await updateTicket(db(), {
      botId: A,
      ticketId: t.id,
      rev: t.rev,
      status: "waiting",
      assignee: "Айгерим",
      by: "seller",
    });
    expect(r1.ok).toBe(true);
    // Старая версия — не пишет.
    expect(
      await updateTicket(db(), {
        botId: A,
        ticketId: t.id,
        rev: t.rev,
        status: "closed",
        assignee: null,
        by: "seller",
      }),
    ).toEqual({ ok: false, code: "stale" });
    const rev = r1.ok ? r1.rev : 0;
    const closed = await updateTicket(db(), {
      botId: A,
      ticketId: t.id,
      rev,
      status: "closed",
      assignee: "Айгерим",
      note: "Ответили",
      by: "seller",
    });
    expect(closed.ok).toBe(true);
    expect(await notes("ticket_rate")).toBe(1);
    expect(await rateTicket(db(), { botId: A, buyerId: b, ticketId: t.id, rating: 2 })).toBe(true);
    expect(await rateTicket(db(), { botId: A, buyerId: b, ticketId: t.id, rating: 5 })).toBe(false);
    expect(await notes("ticket_low_rating")).toBe(1);
    expect((await ticketHistory(db(), A, t.id)).map((e) => e.kind)).toEqual([
      "opened",
      "status",
      "assignee",
      "status",
      "note",
      "rated",
    ]);
    // После закрытия новая передача — новое обращение.
    await handoff(b);
    expect(await openTicketNo(db(), A, b)).toBeGreaterThan(t.no);

    const q = {
      audience: "buyer",
      kind: "ticket_rate",
      orderId: null,
      params: { ticket_id: t.id, no: t.no },
    } as unknown as QueuedNotification;
    expect(notificationLine(q, "ru")).toBe(
      `Обращение №${t.no} закрыто. Оцените, пожалуйста, как мы помогли, от 1 до 5.`,
    );
    expect(notificationButtons(q, "ru")[4]).toEqual({ label: "5 ⭐", data: `trate:${t.id}:5` });
  });

  it("без ответа дольше N часов — одно напоминание; ответ продавца снимает; выключено — молчит", async () => {
    expect(await overdueHours(db(), A)).toBe(0);
    const b = await buyer();
    await handoff(b);
    const now = new Date(Date.now() + 5 * 3_600_000);
    await say(b, "buyer", new Date(Date.now() + 60_000));
    const queue = async () =>
      Number(
        (await svc().call("queue_ticket_overdue", { p_bot_id: A, p_now: now.toISOString() }))[0]
          ?.queue_ticket_overdue,
      );
    expect(await queue()).toBe(0);
    expect(await setOverdueHours(db(), A, 3)).toEqual({ ok: false, code: "bad_hours" });
    expect(await setOverdueHours(db(), A, 4)).toEqual({ ok: true, hours: 4 });
    expect(await queue()).toBe(1);
    expect(await queue()).toBe(0);
    const b2 = await buyer();
    await handoff(b2);
    await say(b2, "buyer", new Date(Date.now() + 60_000));
    await say(b2, "seller", new Date(Date.now() + 120_000));
    expect(await queue()).toBe(0);
  });

  it("перенос из v3: номер сохраняется, счётчик не меньше v3, второй раз и чужой номер — нет", async () => {
    const tg = 777_000_127;
    const b = await touchBuyer(db(), {
      botId: A,
      channel: "telegram",
      externalId: String(tg),
      country: "KZ",
    });
    const carry = async (no: number, telegramId = tg) =>
      (
        await db().call("carry_ticket", {
          p_bot_id: A,
          p_telegram_id: telegramId,
          p_no: no,
          p_subject: "из v3",
          p_status: "waiting",
          p_assignee: "Айгерим",
          p_created_at: "2026-12-01T10:00:00Z",
        })
      )[0]?.carry_ticket;
    expect(await carry(40)).toBe(true);
    expect(await openTicketNo(db(), A, b)).toBe(40);
    expect(await carry(41)).toBe(false);
    expect(await carry(42, 999)).toBe(false);
    const t = (await listTickets(db(), A, { status: "waiting" })).rows.find((r) => r.no === 40)!;
    expect(t.assignee).toBe("Айгерим");
    await db().call("carry_ticket_seq", { p_bot_id: A, p_seq: 55 });
    await db().call("carry_ticket_seq", { p_bot_id: A, p_seq: 10 });
    const b2 = await buyer();
    await handoff(b2);
    expect(await openTicketNo(db(), A, b2)).toBe(56);
  });
});
