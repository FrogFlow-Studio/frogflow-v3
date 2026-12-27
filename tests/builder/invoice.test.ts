import { describe, expect, it } from "vitest";
import { createEngine } from "@/core/builder/engine";
import { validateSpec } from "@/core/builder/spec";
import { MemoryOutbox, MemoryStore, simChat } from "./sim";
import { clubSpec } from "./fixtures";

describe("счёт pay.invoice и сверка оплаты", () => {
  it("спецификация валидна; счёт уходит, строка счёта открыта, «оплачено» не пишется", async () => {
    expect(validateSpec(clubSpec()).issues).toEqual([]);
    const chat = simChat(clubSpec());
    await chat.command("start");
    const out = await chat.press("Купить");
    expect(out.map((m) => m.text)).toEqual(["Счёт №1 отправлен."]);
    expect(chat.outbox.invoices).toEqual([
      {
        id: "1",
        chatId: "1001",
        product: "club",
        title: "Клуб, 1 месяц",
        description: "Клуб, 1 месяц",
        amount: 250,
        currency: "XTR",
        provider: "stars",
        lang: "ru",
      },
    ]);
    expect(await chat.store.listRows("invoices")).toEqual([
      {
        id: "1",
        chat_id: "1001",
        product: "club",
        title: "Клуб, 1 месяц",
        description: "Клуб, 1 месяц",
        amount: 250,
        currency: "XTR",
        provider: "stars",
        status: "open",
        vars: expect.any(String),
      },
    ]);
    expect(await chat.store.listRows("payments")).toEqual([]);
  });

  it("сумма из заказа: {order.total} в тенге", async () => {
    const s = clubSpec("KZT", "{order.total}");
    const store = new MemoryStore();
    const chat = simChat(s, { store });
    const conv = {
      chatId: "1001",
      lang: "ru" as const,
      waiting: null,
      mode: "bot" as const,
      vars: { order: { total: 4200 } },
      rev: 0,
    };
    await store.saveConversation({ ...conv, rev: 1 }, null);
    await chat.pressData("g:bill");
    expect(chat.outbox.invoices[0]).toMatchObject({
      amount: 4200,
      currency: "KZT",
      provider: "freedom",
    });
  });

  it("нет суммы — onFail, счёт не уходит", async () => {
    const chat = simChat(clubSpec("KZT", "{order.total}"));
    await chat.command("start");
    expect((await chat.press("Купить")).map((m) => m.text)).toEqual(["Не удалось выставить счёт."]);
    expect(chat.outbox.invoices).toEqual([]);
  });

  it("оплата по счёту с той же суммой открывает доступ", async () => {
    const chat = simChat(clubSpec());
    await chat.command("start");
    await chat.press("Купить");
    const out = await chat.pay({
      paymentId: "ch1",
      amount: 250,
      currency: "XTR",
      provider: "stars",
      invoiceId: "1",
    });
    expect(out.map((m) => m.text)).toContain("Добро пожаловать!");
    expect((await chat.store.listRows("payments"))[0]).toMatchObject({
      status: "paid",
      invoice_id: "1",
      product: "club",
    });
  });

  it("сумма не совпала: в журнале mismatch, доступа нет, владелец знает", async () => {
    const chat = simChat(clubSpec());
    await chat.command("start");
    await chat.press("Купить");
    const out = await chat.pay({
      paymentId: "ch1",
      amount: 1,
      currency: "XTR",
      provider: "stars",
      invoiceId: "1",
    });
    expect(out).toEqual([]);
    expect(chat.outbox.invites).toEqual([]);
    expect((await chat.store.listRows("payments"))[0]).toMatchObject({
      status: "mismatch",
      amount: 1,
    });
    expect(chat.outbox.ownerNotes.at(-1)).toContain("не совпала со счётом");
  });

  it("второй платёж по оплаченному счёту — duplicate и записка о возврате", async () => {
    const chat = simChat(clubSpec());
    await chat.command("start");
    await chat.press("Купить");
    await chat.pay({
      paymentId: "ch1",
      amount: 250,
      currency: "XTR",
      provider: "stars",
      invoiceId: "1",
    });
    await chat.pay({
      paymentId: "ch2",
      amount: 250,
      currency: "XTR",
      provider: "stars",
      invoiceId: "1",
    });
    expect((await chat.store.listRows("payments")).map((p) => p.status)).toEqual([
      "paid",
      "duplicate",
    ]);
    expect(chat.outbox.invites).toHaveLength(1);
    expect(chat.outbox.ownerNotes.at(-1)).toContain("нужен возврат");
  });

  it("чужой счёт не засчитывается", async () => {
    const store = new MemoryStore();
    const a = simChat(clubSpec(), { store, chatId: "1" });
    const b = simChat(clubSpec(), { store, chatId: "2" });
    await a.command("start");
    await a.press("Купить");
    await b.pay({
      paymentId: "x",
      amount: 250,
      currency: "XTR",
      provider: "stars",
      invoiceId: "1",
    });
    expect((await store.listRows("payments"))[0]).toMatchObject({
      status: "mismatch",
      chat_id: "2",
    });
  });

  it("предпроверка: свой открытый счёт с верной суммой — да, остальное — нет", async () => {
    const store = new MemoryStore();
    const engine = createEngine({ spec: clubSpec(), store, outbox: new MemoryOutbox() });
    await engine.handle({ kind: "callback", chatId: "1", data: "g:bill" });
    expect(await engine.checkInvoice("1", "1", 250, "XTR")).toBe(true);
    expect(await engine.checkInvoice("1", "1", 200, "XTR")).toBe(false);
    expect(await engine.checkInvoice("2", "1", 250, "XTR")).toBe(false);
    expect(await engine.checkInvoice("1", "9", 250, "XTR")).toBe(false);
    await engine.handle({
      kind: "payment",
      chatId: "1",
      paymentId: "c",
      amount: 250,
      currency: "XTR",
      provider: "stars",
      invoiceId: "1",
    });
    expect(await engine.checkInvoice("1", "1", 250, "XTR")).toBe(false);
  });
});
