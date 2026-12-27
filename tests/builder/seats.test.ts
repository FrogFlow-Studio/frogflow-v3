import { describe, expect, it } from "vitest";
import { seatKey } from "@/core/builder/engine/blocks/seats";
import { checkSpec } from "@/core/builder/check";
import type { BotSpec } from "@/core/builder/spec";
import { MemoryStore, simChat } from "./sim";

const ru = (s: string) => ({ ru: s });

function spec(over: Record<string, unknown> = {}): BotSpec {
  return {
    specVersion: 1,
    bot: { name: "Концерт", languages: ["ru"], defaultLanguage: "ru" },
    tables: {
      seats: {
        label: ru("Места"),
        fields: {
          seat: { type: "text", label: ru("Место") },
          row: { type: "text", label: ru("Ряд") },
          price: { type: "money", label: ru("Цена") },
        },
        rows: [
          { seat: "А1", row: "А", price: 5000 },
          { seat: "А2", row: "А", price: 5000 },
          { seat: "Б1", row: "Б", price: 3000 },
        ],
      },
    },
    start: "hello",
    steps: {
      hello: {
        type: "message",
        text: ru("Концерт в субботу."),
        buttons: [{ text: ru("Купить"), go: "pick" }],
      },
      pick: {
        type: "block",
        block: "seats.pick",
        params: {
          price: "price",
          group: "row",
          event: "Суббота",
          max: 2,
          onExpire: "free",
          ...over,
        },
        next: "bill",
        onFail: "oops",
      },
      bill: {
        type: "block",
        block: "pay.transfer",
        params: {
          product: "seat",
          title: ru("Места {seats.list}"),
          amount: "{seats.total}",
          to: "Kaspi +7 701 000 00 00",
        },
        next: "wait",
        onFail: "oops",
      },
      wait: { type: "end", text: ru("Ждём продавца.") },
      free: { type: "block", block: "seats.release", next: "freed" },
      freed: { type: "end" },
      paid: { type: "block", block: "seats.confirm", next: "thanks", onFail: "oops" },
      thanks: { type: "end", text: ru("Места {seats.list} ваши.") },
      oops: { type: "handoff", text: ru("Позовём человека.") },
    },
    payments: { onPaid: "paid", table: "payments" },
  };
}

const pick = (seats: string[]) => ({ kind: "web_app" as const, data: JSON.stringify({ seats }) });

async function atPick(store: MemoryStore, chatId: string, s = spec()) {
  let t = Date.parse("2026-12-26T12:00:00Z");
  const chat = simChat(s, { store, chatId, now: () => new Date(t) });
  await chat.command("start");
  const out = await chat.press("Купить");
  return { chat, out, later: (min: number) => (t += min * 60_000) };
}

describe("места в зале: seats.pick", () => {
  it("описание с местами проходит полную проверку", () => {
    expect(checkSpec(spec()).ok).toBe(true);
  });

  it("кнопка открывает схему в приложении бота, выбор считает сумму", async () => {
    const store = new MemoryStore({ seats: spec().tables.seats!.rows! });
    const { chat, out } = await atPick(store, "1001");
    expect(out[0]!.request).toMatchObject({ kind: "web_app", text: "🎟 Выбрать места" });
    const url = new URL(out[0]!.request!.url!);
    expect(url.pathname).toBe("/app/sim/seats");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      table: "seats",
      label: "seat",
      price: "price",
      group: "row",
      ns: "суббота",
      max: "2",
    });
    const next = await chat.event(pick(["А1", "Б1"]));
    expect(next.map((m) => m.text).join(" ")).toContain("8 000 ₸");
    expect(await store.claimedKeys("seat:суббота:")).toEqual(
      new Set([seatKey("суббота", "А1"), seatKey("суббота", "Б1")]),
    );
  });

  it("последнее место достаётся одному из двух", async () => {
    const store = new MemoryStore({ seats: spec().tables.seats!.rows! });
    const a = await atPick(store, "1");
    const b = await atPick(store, "2");
    const [ra, rb] = await Promise.all([a.chat.event(pick(["А2"])), b.chat.event(pick(["А2"]))]);
    const texts = [...ra, ...rb].map((m) => m.text).join("\n");
    expect(texts).toContain("Эти места только что заняли: А2");
    expect(texts).toContain("5 000 ₸");
    expect(await store.claimedKeys("seat:суббота:")).toEqual(new Set([seatKey("суббота", "А2")]));
  });

  it("выдуманное место, лишние места и мусор не принимаются", async () => {
    const store = new MemoryStore({ seats: spec().tables.seats!.rows! });
    const { chat } = await atPick(store, "1");
    for (const bad of [
      pick(["Я99"]),
      pick(["А1", "А2", "Б1"]),
      { kind: "web_app" as const, data: "{" },
    ]) {
      const out = await chat.event(bad);
      expect(out[0]!.text).toContain("Не получилось прочитать выбор");
      expect(out[0]!.request?.kind).toBe("web_app");
    }
    expect(await store.claimedKeys("seat:")).toEqual(new Set());
  });

  it("без оплаты бронь снимается, место снова свободно", async () => {
    const store = new MemoryStore({ seats: spec().tables.seats!.rows! });
    const { chat, later } = await atPick(store, "1", spec({ holdMinutes: 30 }));
    await chat.event(pick(["А1"]));
    later(29);
    expect(await chat.runJobs()).toEqual([]);
    later(2);
    const out = await chat.runJobs();
    expect(out[0]!.text).toContain("Бронь мест снята");
    expect(await store.claimedKeys("seat:")).toEqual(new Set());
  });

  it("«Деньги пришли» закрепляет места, бронь больше не снимается", async () => {
    const store = new MemoryStore({ seats: spec().tables.seats!.rows! });
    const { chat, later } = await atPick(store, "1");
    await chat.event(pick(["Б1"]));
    await chat.press("Перевод сделан");
    const paid = await chat.owner("own:paid:1");
    expect(paid.map((m) => m.text)).toContain("Места Б1 ваши.");
    later(24 * 60);
    expect(await chat.runJobs()).toEqual([]);
    expect(await store.claimedKeys("seat:")).toEqual(new Set([seatKey("суббота", "Б1")]));
  });

  it("бронь истекла и место взял другой, а деньги пришли: продавец узнаёт", async () => {
    const store = new MemoryStore({ seats: spec().tables.seats!.rows! });
    const a = await atPick(store, "1");
    await a.chat.event(pick(["Б1"]));
    a.later(61);
    await a.chat.runJobs();
    const b = await atPick(store, "2");
    await b.chat.event(pick(["Б1"]));
    await a.chat.press("Перевод сделан");
    await a.chat.owner("own:paid:1");
    expect(a.chat.outbox.ownerNotes.join("\n")).toContain("места Б1 уже занял другой");
  });

  it("без схемы: гость выбирает число мест, бот берёт свободные", async () => {
    const store = new MemoryStore({ seats: spec().tables.seats!.rows! });
    const { chat } = await atPick(store, "1", spec({ general: true }));
    const out = await chat.event({ kind: "web_app", data: JSON.stringify({ count: 2 }) });
    expect(out.map((m) => m.text).join(" ")).toContain("10 000 ₸");
    const other = await atPick(store, "2", spec({ general: true }));
    const no = await other.chat.event({ kind: "web_app", data: JSON.stringify({ count: 2 }) });
    expect(no[0]!.text).toContain("Свободных мест меньше");
  });
});

describe("места в пробе на экране конструктора", () => {
  it("телефон показывает свободные места и принимает выбор", async () => {
    const { phoneSession } = await import("@/core/builder/sim/phone");
    const phone = phoneSession(spec(), { lang: "ru" });
    await phone.start();
    await phone.press(phone.buttons()[0]!);
    expect(phone.waits()).toBe("seats");
    const hall = await phone.seats();
    expect(hall).toEqual({ free: ["А1", "А2", "Б1"], max: 2, general: false });
    const lines = await phone.pickSeats(["А2", "Б1"]);
    const said = lines.flatMap((l) => (l.from === "bot" ? [l.msg.text] : []));
    expect(said.join("\n")).toContain("Переведите 8 000 ₸");
    expect(phone.waits()).not.toBe("seats");
  });
});
