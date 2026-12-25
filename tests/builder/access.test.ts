import { describe, expect, it } from "vitest";
import type { BotSpec } from "@/core/builder/spec";
import { validateSpec } from "@/core/builder/spec";
import { MemoryStore, simChat } from "./sim";

function spec(): BotSpec {
  return {
    specVersion: 1,
    bot: { name: "Клуб", languages: ["ru"], defaultLanguage: "ru" },
    tables: {},
    start: "hello",
    steps: {
      hello: {
        type: "message",
        text: { ru: "Доступ в клуб 5 000 ₸ в месяц." },
        buttons: [{ text: { ru: "Оплатить" }, url: "https://pay.example/club" }],
        next: "after",
      },
      after: { type: "end", text: { ru: "После оплаты ссылка придёт сюда." } },
      paid: {
        type: "block",
        block: "access.invite",
        params: { channel: "-100777", product: "club" },
        next: "thanks",
        onFail: "manual",
      },
      thanks: { type: "end", text: { ru: "Добро пожаловать!" } },
      manual: {
        type: "notify_owner",
        text: { ru: "Оплата {payment.amount} без доступа, проверьте" },
        next: "wait",
      },
      wait: { type: "end", text: { ru: "Оплата получена, менеджер скоро напишет." } },
    },
    payments: { onPaid: "paid", table: "payments" },
  };
}

describe("оплата и платный доступ access.invite", () => {
  it("спецификация с payments проходит проверку, шаг после оплаты достижим", () => {
    expect(validateSpec(spec()).issues).toEqual([]);
    const bad = { ...spec(), payments: { onPaid: "nope", table: "payments" } };
    expect(validateSpec(bad).issues.map((i) => i.code)).toContain("unknown_step");
  });

  it("подтверждённая оплата: журнал, записка владельцу, одноразовая ссылка", async () => {
    const chat = simChat(spec(), { now: () => new Date("2026-11-09T10:00:00Z") });
    await chat.command("start");
    const out = await chat.pay({ paymentId: "A1", amount: 5000, product: "club" });
    expect(out.map((m) => m.text)).toEqual([
      "Добро пожаловать!",
      "Оплата получена. Ваша ссылка для входа: https://t.me/+inv1",
    ]);
    expect(chat.outbox.invites).toEqual([
      {
        channel: "-100777",
        name: "pay A1",
        expireAt: "2026-11-10T10:00:00.000Z",
        link: "https://t.me/+inv1",
      },
    ]);
    expect(await chat.store.listRows("payments")).toEqual([
      {
        id: "A1",
        amount: 5000,
        currency: "KZT",
        provider: "test",
        product: "club",
        invoice_id: null,
        status: "paid",
        chat_id: "1001",
        at: "2026-11-09T10:00:00.000Z",
      },
    ]);
    expect(chat.outbox.ownerNotes).toEqual(["Оплата 5000 KZT от 1001 (test, №A1)"]);
  });

  it("повтор вебхука той же оплаты ничего не шлёт и не пишет", async () => {
    const chat = simChat(spec());
    await chat.pay({ paymentId: "A1", amount: 5000, product: "club" });
    expect(await chat.pay({ paymentId: "A1", amount: 5000, product: "club" })).toEqual([]);
    expect(await chat.store.listRows("payments")).toHaveLength(1);
    expect(chat.outbox.invites).toHaveLength(1);
  });

  it("два одновременных вебхука одной оплаты дают одну ссылку", async () => {
    const chat = simChat(spec());
    await Promise.all([
      chat.pay({ paymentId: "A1", amount: 5000, product: "club" }),
      chat.pay({ paymentId: "A1", amount: 5000, product: "club" }),
    ]);
    expect(chat.outbox.invites).toHaveLength(1);
    expect(await chat.store.listRows("payments")).toHaveLength(1);
  });

  it("чужой платёж не зачитывается второму разговору", async () => {
    const store = new MemoryStore();
    const a = simChat(spec(), { store, chatId: "1" });
    const b = simChat(spec(), { store, chatId: "2" });
    await a.pay({ paymentId: "A1", amount: 5000, product: "club" });
    expect(await b.pay({ paymentId: "A1", amount: 5000, product: "club" })).toEqual([]);
    expect(await store.listRows("payments")).toHaveLength(1);
  });

  it("вторая оплата (продление) даёт новую ссылку", async () => {
    const chat = simChat(spec());
    await chat.pay({ paymentId: "A1", amount: 5000, product: "club" });
    await chat.pay({ paymentId: "A2", amount: 5000, product: "club" });
    expect(chat.outbox.invites.map((i) => i.link)).toEqual([
      "https://t.me/+inv1",
      "https://t.me/+inv2",
    ]);
  });

  it("оплата другого товара ссылку не даёт, владелец узнаёт", async () => {
    const chat = simChat(spec());
    const out = await chat.pay({ paymentId: "B1", amount: 900, product: "other" });
    expect(out.map((m) => m.text)).toEqual(["Оплата получена, менеджер скоро напишет."]);
    expect(chat.outbox.invites).toEqual([]);
    expect(chat.outbox.ownerNotes).toContain("Оплата 900 без доступа, проверьте");
  });

  it("Telegram отказал в ссылке: клиенту ссылка не уходит, владелец получает записку", async () => {
    const chat = simChat(spec());
    chat.outbox.failInvites = true;
    const out = await chat.pay({ paymentId: "A1", amount: 5000, product: "club" });
    expect(out.map((m) => m.text)).toEqual(["Добро пожаловать!"]);
    expect(chat.outbox.ownerNotes.at(-1)).toBe(
      "Не удалось выдать ссылку в -100777 клиенту 1001 за оплату №A1. Бот админ канала?",
    );
  });

  it("оплата посреди разговора не сбивает ожидание ответа", async () => {
    const s = spec();
    s.start = "ask";
    s.steps.ask = {
      type: "ask",
      input: "text",
      text: { ru: "Как вас зовут?" },
      saveAs: "name",
      next: "hello",
    };
    const chat = simChat(s);
    await chat.command("start");
    await chat.pay({ paymentId: "A1", amount: 5000, product: "club" });
    const out = await chat.send("Аня");
    expect(out.map((m) => m.text)).toEqual([
      "Доступ в клуб 5 000 ₸ в месяц.",
      "После оплаты ссылка придёт сюда.",
    ]);
  });
});
