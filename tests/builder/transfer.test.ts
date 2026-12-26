import { describe, expect, it } from "vitest";
import { validateSpec, type BotSpec } from "@/core/builder/spec";
import { simChat } from "./sim";
import { clubSpec } from "./fixtures";

function spec(): BotSpec {
  const s = clubSpec("KZT", 5000);
  s.steps.bill = {
    type: "block",
    block: "pay.transfer",
    params: {
      product: "club",
      title: { ru: "Клуб, 1 месяц" },
      amount: 5000,
      to: "Kaspi +7 701 000 00 00, Тест Т.",
    },
    next: "wait",
    onFail: "oops",
  };
  s.steps.wait = { type: "end", text: { ru: "Ждём продавца." } };
  return s;
}

async function bought() {
  const chat = simChat(spec(), { userName: "Аля" });
  await chat.command("start");
  const out = await chat.press("Купить");
  return { chat, out };
}
const texts = (out: Array<{ text: string }>) => out.map((m) => m.text);

describe("перевод на Kaspi: pay.transfer", () => {
  it("показывает сумму и реквизиты, «оплачено» не пишется ни при нажатии, ни при чеке", async () => {
    expect(validateSpec(spec()).issues).toEqual([]);
    const { chat, out } = await bought();
    expect(out[0]!.text).toContain("5 000 ₸");
    expect(out[0]!.text).toContain("Kaspi +7 701 000 00 00");
    const pressed = await chat.press("Перевод сделан");
    expect(pressed[0]!.text).toContain("Передали продавцу");
    expect(texts(pressed)).toContain("Ждём продавца.");
    await chat.event({ kind: "file", file: { id: "CHEK", kind: "document" } });
    expect(await chat.store.listRows("payments")).toEqual([]);
    expect(chat.outbox.invites).toEqual([]);
    expect(chat.outbox.ownerMessages).toHaveLength(2);
    expect(chat.outbox.ownerMessages[0]).toMatchObject({
      buttons: [
        { text: "Деньги пришли", data: "own:paid:1", style: "success" },
        { text: "Не пришли", data: "own:no:1", style: "danger" },
      ],
    });
    expect(chat.outbox.ownerMessages[0]!.text).toContain("Аля (1001)");
    expect(chat.outbox.ownerMessages[1]!.media).toEqual({ kind: "document", url: "CHEK" });
  });

  it("повторное нажатие не шлёт продавцу второе сообщение", async () => {
    const { chat } = await bought();
    await chat.press("Перевод сделан");
    expect(texts(await chat.pressData("k:1"))).toEqual(["Продавец уже проверяет этот перевод."]);
    expect(chat.outbox.ownerMessages).toHaveLength(1);
  });

  it("«Деньги пришли» выдаёт доступ один раз, в журнале сумма, номер и кто подтвердил", async () => {
    const { chat } = await bought();
    await chat.press("Перевод сделан");
    const [a, b] = await Promise.all([
      chat.engine.ownerAction("own:paid:1", "555"),
      chat.engine.ownerAction("own:paid:1", "556"),
    ]);
    expect([a, b].sort()).toEqual([
      "Счёт №1 отмечен оплаченным, клиент получил ответ.",
      "Счёт №1 уже отмечен оплаченным.",
    ]);
    const payments = await chat.store.listRows("payments");
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({
      id: "transfer-1",
      amount: 5000,
      currency: "KZT",
      provider: "kaspi",
      status: "paid",
    });
    expect(["555", "556"]).toContain(payments[0]!.confirmed_by);
    expect(chat.outbox.invites).toHaveLength(1);
    expect((await chat.store.listRows("invoices"))[0]!.status).toBe("paid");
    expect(texts(await chat.pressData("k:1"))).toEqual(["Этот счёт уже оплачен."]);
  });

  it("«Не пришли»: клиента просят проверить один раз, потом перевод ещё можно подтвердить", async () => {
    const { chat } = await bought();
    await chat.press("Перевод сделан");
    const before = chat.outbox.sent.length;
    await chat.engine.ownerAction("own:no:1", "555");
    await chat.engine.ownerAction("own:no:1", "555");
    expect(texts(chat.outbox.sent.slice(before))).toEqual([
      "Продавец пока не видит перевод. Проверьте его в приложении банка и пришлите чек.",
    ]);
    await chat.event({ kind: "file", file: { id: "P", kind: "photo" } });
    expect(chat.outbox.ownerMessages.at(-1)!.media).toEqual({ kind: "photo", url: "P" });
    await chat.engine.ownerAction("own:paid:1", "555");
    expect(chat.outbox.invites).toHaveLength(1);
  });

  it("после /start и в разговоре с человеком сообщить о переводе всё ещё можно", async () => {
    const { chat } = await bought();
    await chat.command("start");
    const conv = (await chat.store.getConversation("1001"))!;
    chat.store.conversations.set("1001", { ...conv, mode: "operator" });
    expect(texts(await chat.pressData("k:1"))[0]).toContain("Передали продавцу");
    await chat.engine.ownerAction("own:paid:1", "555");
    expect(chat.outbox.invites).toHaveLength(1);
  });

  it("чужой счёт из подделанной кнопки не открывается, неизвестный счёт продавцу назван", async () => {
    const { chat } = await bought();
    const stranger = simChat(spec(), { chatId: "2002", store: chat.store });
    await stranger.command("start");
    expect(await stranger.pressData("k:1")).toEqual([]);
    expect(stranger.outbox.ownerMessages).toEqual([]);
    expect(await chat.engine.ownerAction("own:paid:99", "555")).toBe("Такого счёта нет.");
    expect(await chat.engine.ownerAction("g:hello", "555")).toBeNull();
  });
});
