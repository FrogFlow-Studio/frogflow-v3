import { describe, expect, it } from "vitest";
import {
  parseTicketQr,
  QR_MEDIA,
  TICKET_QR,
  ticketCode,
} from "@/core/builder/engine/blocks/ticket";
import { checkSpec } from "@/core/builder/check";
import type { BotSpec } from "@/core/builder/spec";
import { simChat } from "./sim";
import { clubSpec } from "./fixtures";

function spec(): BotSpec {
  const s = clubSpec("KZT", 5000);
  s.steps.hello = {
    type: "message",
    text: { ru: "Вечеринка в субботу." },
    buttons: [{ text: { ru: "Купить" }, go: "name" }],
  };
  s.steps.name = {
    type: "ask",
    text: { ru: "Как вас зовут?" },
    input: "text",
    saveAs: "name",
    next: "bill",
  };
  s.steps.bill = {
    type: "block",
    block: "pay.transfer",
    params: {
      product: "party",
      title: { ru: "Билет" },
      amount: 5000,
      to: "Kaspi +7 701 000 00 00",
    },
    next: "wait",
    onFail: "oops",
  };
  s.steps.wait = { type: "end", text: { ru: "Ждём продавца." } };
  s.steps.paid = {
    type: "block",
    block: "ticket.issue",
    params: { event: "Ночной двор, суббота" },
    next: "thanks",
    onFail: "oops",
  };
  return s;
}

async function boughtAndConfirmed() {
  const chat = simChat(spec(), { userName: "Аружан" });
  await chat.command("start");
  await chat.press("Купить");
  await chat.send("Аружан");
  await chat.press("Перевод сделан");
  const out = await chat.owner("own:paid:1");
  return { chat, out };
}

describe("билет с QR: ticket.issue", () => {
  it("описание с блоком билета проходит полную проверку", () => {
    expect(checkSpec(spec()).ok).toBe(true);
  });

  it("после «Деньги пришли» гость получает билет с QR, в таблице строка valid", async () => {
    const { chat, out } = await boughtAndConfirmed();
    const ticket = out.find((m) => m.media?.url.startsWith(QR_MEDIA));
    expect(ticket?.text).toContain("A-0001");
    expect(ticket?.text).toContain("Ночной двор, суббота");
    expect(ticket?.text).toContain("Аружан");
    const code = parseTicketQr(ticket!.media!.url.slice(QR_MEDIA.length));
    expect(code).toMatch(/^[A-Z2-9]{20}$/);
    const rows = await chat.store.listRows("tickets");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: code,
      number: "A-0001",
      holder: "Аружан",
      status: "valid",
      payment: "transfer-1",
    });
  });

  it("повтор подтверждения не выдаёт второй билет", async () => {
    const { chat } = await boughtAndConfirmed();
    await chat.owner("own:paid:1");
    expect(await chat.store.listRows("tickets")).toHaveLength(1);
  });

  it("без оплаты билет не выдаётся", async () => {
    const s = spec();
    s.steps.hello = {
      type: "message",
      text: { ru: "Вечеринка в субботу." },
      buttons: [
        { text: { ru: "Купить" }, go: "name" },
        { text: { ru: "Билет" }, go: "paid" },
      ],
    };
    const chat = simChat(s);
    await chat.command("start");
    const out = await chat.press("Билет");
    expect(out.map((m) => m.text)).toContain("Не удалось выставить счёт.");
    expect(await chat.store.listRows("tickets")).toEqual([]);
  });

  it("бесплатный билет — один на событие", async () => {
    const s = spec();
    s.steps.hello = {
      type: "message",
      text: { ru: "Вход свободный." },
      buttons: [{ text: { ru: "Регистрация" }, go: "free" }],
    };
    s.steps.free = {
      type: "block",
      block: "ticket.issue",
      params: { event: "Лекция", holder: "{user.name}", free: true },
      next: "hello",
    };
    const chat = simChat(s, { userName: "Тимур" });
    await chat.command("start");
    await chat.press("Регистрация");
    await chat.press("Регистрация");
    const rows = await chat.store.listRows("tickets");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ holder: "Тимур", payment: null, status: "valid" });
  });

  it("код билета нельзя угадать, а сканер принимает только наш QR", () => {
    const codes = new Set(Array.from({ length: 200 }, () => ticketCode()));
    expect(codes.size).toBe(200);
    const code = ticketCode();
    expect(parseTicketQr(`${TICKET_QR}${code}`)).toBe(code);
    expect(parseTicketQr(code)).toBeNull();
    expect(parseTicketQr(`${TICKET_QR}abc`)).toBeNull();
    expect(parseTicketQr("https://evil.example/FFT1-AAAA")).toBeNull();
  });
});
