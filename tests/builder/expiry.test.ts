import { describe, expect, it } from "vitest";
import type { BotSpec } from "@/core/builder/spec";
import { validateSpec } from "@/core/builder/spec";
import { simChat } from "./sim";

function spec(): BotSpec {
  return {
    specVersion: 1,
    bot: { name: "Клуб", languages: ["ru"], defaultLanguage: "ru" },
    tables: {},
    start: "hello",
    steps: {
      hello: { type: "end", text: { ru: "Клуб по подписке." } },
      paid: {
        type: "block",
        block: "access.invite",
        params: { channel: "-100777", days: 30, onExpire: "expire" },
        next: "thanks",
      },
      thanks: { type: "end", text: { ru: "Доступ до {access.until}." } },
      expire: {
        type: "block",
        block: "access.revoke",
        params: { channel: "-100777" },
        next: "bye",
      },
      bye: { type: "end", text: { ru: "Подписка закончилась. Продлить: /start" } },
    },
    payments: { onPaid: "paid", table: "payments" },
  };
}

const DAY = 86_400_000;

function clocked() {
  let t = Date.parse("2026-11-09T10:00:00Z");
  const chat = simChat(spec(), { now: () => new Date(t) });
  return { chat, advance: (days: number) => (t += days * DAY) };
}

describe("срок доступа: отзыв и продление", () => {
  it("шаг onExpire считается достижимым", () => {
    expect(validateSpec(spec()).issues).toEqual([]);
    const bad = spec();
    const step = bad.steps.paid;
    if (step?.type === "block") step.params = { ...step.params, onExpire: "nope" };
    expect(validateSpec(bad).issues.map((i) => i.code)).toContain("unknown_step");
  });

  it("через 30 дней клиента убирают из канала, владелец знает", async () => {
    const { chat, advance } = clocked();
    const out = await chat.pay({ paymentId: "A1", amount: 5000 });
    expect(out.map((m) => m.text)).toContain("Доступ до 2026-12-09.");
    advance(29);
    expect(await chat.runJobs()).toEqual([]);
    expect(chat.outbox.removed).toEqual([]);
    advance(1);
    const bye = await chat.runJobs();
    expect(bye.map((m) => m.text)).toEqual(["Подписка закончилась. Продлить: /start"]);
    expect(chat.outbox.removed).toEqual([{ channel: "-100777", userId: "1001" }]);
    expect(chat.outbox.ownerNotes).toContain("Доступ клиента 1001 в -100777 закончился");
    // Задача одна: повторный прогон никого не убирает второй раз.
    advance(1);
    await chat.runJobs();
    expect(chat.outbox.removed).toHaveLength(1);
  });

  it("продление до конца срока прибавляет дни к сроку и переносит отзыв", async () => {
    const { chat, advance } = clocked();
    await chat.pay({ paymentId: "A1", amount: 5000 });
    advance(20);
    const out = await chat.pay({ paymentId: "A2", amount: 5000 });
    expect(out.map((m) => m.text)).toContain("Доступ до 2027-01-08.");
    advance(10);
    await chat.runJobs();
    expect(chat.outbox.removed).toEqual([]);
    advance(30);
    await chat.runJobs();
    expect(chat.outbox.removed).toHaveLength(1);
  });

  it("оплата после окончания считает срок от сегодня", async () => {
    const { chat, advance } = clocked();
    await chat.pay({ paymentId: "A1", amount: 5000 });
    advance(40);
    await chat.runJobs();
    const out = await chat.pay({ paymentId: "A2", amount: 5000 });
    expect(out.map((m) => m.text)).toContain("Доступ до 2027-01-18.");
  });

  it("Telegram не дал убрать: записка владельцу, срок снят", async () => {
    const { chat, advance } = clocked();
    await chat.pay({ paymentId: "A1", amount: 5000 });
    chat.outbox.failRemove = true;
    advance(31);
    await chat.runJobs();
    expect(chat.outbox.ownerNotes.at(-1)).toBe(
      "Срок доступа клиента 1001 в -100777 закончился, но убрать его не удалось. Бот админ канала?",
    );
  });
});
