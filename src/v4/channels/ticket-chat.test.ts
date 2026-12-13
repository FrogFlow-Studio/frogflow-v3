import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listTickets, updateTicket } from "../core/tickets";
import { notificationButtons } from "../jobs/notify";
import type { QueuedNotification } from "../core/cases/cases";
import { pgliteV4, v4Db } from "../test/pg";
import type { CheckoutShop } from "./checkout-card";
import { runShopHook } from "./shop-hook";

/**
 * Обращения в чате (127, этап 9.7): «Позвать человека» отвечает номером
 * обращения, закрытие продавцом присылает кнопки 1–5, нажатие ставит оценку один раз.
 */
const A = "a1a1a1a1-0000-4000-8000-00000000a127";
const shop: CheckoutShop = {
  physical: false,
  flowers: false,
  countries: [
    { id: "KZ", label: { ru: "Казахстан", kk: "Қазақстан", en: "Kazakhstan", uz: "Qozog'iston" } },
  ],
  payMethods: [
    { id: "transfer", label: { ru: "Перевод", kk: "Аударым", en: "Transfer", uz: "O'tkazma" } },
  ],
  zones: [],
  dates: [],
  minDate: "2026-12-10",
};
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });

function chat(chatId: string, channel: "telegram" | "instagram" = "telegram") {
  const calls: { text: string; buttons: { label: string; data: string }[] }[] = [];
  const send = async (m: { text: string; buttons: { label: string; data: string }[] }) => {
    calls.push({ text: m.text, buttons: m.buttons });
    return { outcome: "sent" as const, messageId: `m${calls.length}` };
  };
  let n = 0;
  const go = (tap: Parameters<typeof runShopHook>[1]["event"]["tap"]) =>
    runShopHook(db(), {
      botId: A,
      shop,
      send,
      event: { eventId: `${chatId}-${++n}`, channel, chatId, windowOpen: true, tap },
    });
  return {
    tap: (data: string) => go({ kind: "button", data }),
    last: () => calls.at(-1)!,
  };
}

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
}, 60_000);
afterAll(async () => pg.close());

describe("обращения в чате", () => {
  it("«Позвать человека» — номер обращения; закрытие — кнопки оценки; оценка один раз", async () => {
    const c = chat("t-1");
    await c.tap("human");
    expect(c.last().text).toContain("Номер вашего обращения: №1");
    await c.tap("human");
    expect(c.last().text).toContain("№1");

    const t = (await listTickets(db(), A, { status: null })).rows[0]!;
    expect(t.no).toBe(1);
    const closed = await updateTicket(db(), {
      botId: A,
      ticketId: t.id,
      rev: t.rev,
      status: "closed",
      assignee: null,
      by: "seller:test",
    });
    expect(closed.ok).toBe(true);
    const note = (
      await pg.query<QueuedNotification>(
        "select * from v4.notifications where bot_id = $1 and kind = 'ticket_rate'",
        [A],
      )
    ).rows[0]!;
    const data = notificationButtons(note, "ru").map((b) => b.data);
    expect(data).toContain(`trate:${t.id}:5`);

    await c.tap(`trate:${t.id}:5`);
    await c.tap(`trate:${t.id}:1`);
    const after = (await listTickets(db(), A, { status: "closed" })).rows[0]!;
    expect(after.rating).toBe(5);
  });
});
