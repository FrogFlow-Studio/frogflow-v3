import { describe, expect, it } from "vitest";
import { addStep } from "@/core/builder/build/palette";
import { templateSpec } from "@/core/builder/build/templates";
import type { BotSpec } from "@/core/builder/spec";
import { MemoryStore, simChat } from "./sim";

/**
 * Заказ живёт в счёте, а не в памяти разговора: клиент может начать заново или купить ещё раз,
 * пока продавец проверяет перевод.
 */
const o = { locale: "ru" as const, name: "Бот", utcOffset: "+05:00" };
const seed = (s: BotSpec) =>
  Object.fromEntries(Object.entries(s.tables).map(([k, t]) => [k, t.rows ?? []]));

function open(s: BotSpec, store = new MemoryStore(seed(s)), chatId = "1001") {
  let t = Date.parse("2026-12-28T04:00:00Z");
  const chat = simChat(s, { store, chatId, userName: "Гость", now: () => new Date(t) });
  return { chat, store, later: (min: number) => (t += min * 60_000) };
}
const seats = (list: string[]) => ({
  kind: "web_app" as const,
  data: JSON.stringify({ seats: list }),
});

async function buySeats(x: ReturnType<typeof open>, name: string, list: string[]) {
  await x.chat.command("start");
  await x.chat.press("Выбрать места");
  await x.chat.send(name);
  await x.chat.send("+77010000001");
  await x.chat.event(seats(list));
}

describe("заказ не теряется", () => {
  const hall = templateSpec("hall", o);
  const tickets = templateSpec("tickets", o);

  it("/start до оплаты: бронь всё равно снимается в срок", async () => {
    const x = open(hall);
    await buySeats(x, "Асель", ["А1"]);
    await x.chat.command("start");
    x.later(61);
    await x.chat.runJobs();
    expect(await x.store.claimedKeys("seat:")).toEqual(new Set());
  });

  it("/start после «Перевод сделан»: билет на то место и имя, которые оплачены", async () => {
    const x = open(hall);
    await buySeats(x, "Асель", ["А1"]);
    await x.chat.press("Перевод сделан");
    await x.chat.command("start");
    await x.chat.owner("own:paid:1");
    expect(await x.store.listRows("tickets")).toMatchObject([{ event: "А1", holder: "Асель" }]);
    expect(await x.store.listRows("guests")).toMatchObject([
      { seats: "А1", name: "Асель", phone: "+77010000001" },
    ]);
  });

  it("два заказа подряд: у каждого билета своё место и имя", async () => {
    const x = open(hall);
    await buySeats(x, "Асель", ["А1"]);
    await x.chat.press("Перевод сделан");
    await buySeats(x, "Марат", ["Б2"]);
    await x.chat.press("Перевод сделан");
    await x.chat.owner("own:paid:1");
    await x.chat.owner("own:paid:2");
    expect(await x.store.listRows("tickets")).toMatchObject([
      { event: "А1", holder: "Асель" },
      { event: "Б2", holder: "Марат" },
    ]);
    x.later(24 * 60);
    await x.chat.runJobs();
    expect((await x.store.claimedKeys("seat:")).size).toBe(2);
  });

  it("своё оплаченное место второй раз не купить", async () => {
    const x = open(hall);
    await buySeats(x, "Асель", ["А1"]);
    await x.chat.press("Перевод сделан");
    await buySeats(x, "Асель", ["А1"]);
    expect(x.chat.outbox.sent.at(-1)!.text).toContain("только что заняли: А1");
  });

  it("перевод уже проверяет продавец: бронь ждёт его, «Не пришли» снова включает срок", async () => {
    const x = open(hall);
    await buySeats(x, "Асель", ["А1"]);
    await x.chat.press("Перевод сделан");
    x.later(61);
    expect(await x.chat.runJobs()).toEqual([]);
    expect((await x.store.claimedKeys("seat:")).size).toBe(1);
    await x.chat.owner("own:no:1");
    x.later(61);
    await x.chat.runJobs();
    expect(await x.store.claimedKeys("seat:")).toEqual(new Set());
  });

  it("передумал и выбрал другие места: прежние свободны", async () => {
    const x = open(hall);
    await buySeats(x, "Асель", ["А1"]);
    await buySeats(x, "Асель", ["Б1", "Б2"]);
    expect((await x.store.claimedKeys("seat:")).size).toBe(2);
    x.later(61);
    await x.chat.runJobs();
    expect(await x.store.claimedKeys("seat:")).toEqual(new Set());
  });

  it("билет после /start полный, а текущий разговор оплата не сбивает", async () => {
    const x = open(tickets);
    await x.chat.command("start");
    await x.chat.press("Купить билет");
    await x.chat.pressFirst();
    await x.chat.send("Асель");
    await x.chat.send("+77010000001");
    await x.chat.press("Перевод сделан");
    await x.chat.command("start");
    await x.chat.press("Купить билет");
    await x.chat.pressFirst();
    await x.chat.owner("own:paid:1");
    expect(await x.store.listRows("tickets")).toMatchObject([{ holder: "Асель" }]);
    // Клиент на середине второй покупки: ответ идёт в неё, а не теряется.
    await x.chat.send("Марат");
    expect(x.chat.outbox.sent.at(-1)!.text).toContain("телефон");
    await x.chat.send("+77010000002");
    await x.chat.press("Перевод сделан");
    await x.chat.owner("own:paid:2");
    expect(await x.store.listRows("guests")).toMatchObject([{ name: "Асель" }, { name: "Марат" }]);
  });

  it("напоминание называет ту запись, для которой его поставили", async () => {
    const x = open(templateSpec("booking", o));
    const book = async (service: string) => {
      await x.chat.command("start");
      await x.chat.press("Записаться");
      await x.chat.press(service);
      await x.chat.press("29.12");
      await x.chat.pressFirst();
      await x.chat.send("Асель");
      await x.chat.send("+77010000001");
    };
    await book("Стрижка");
    await book("Маникюр");
    await x.chat.command("start");
    x.later(24 * 60);
    const said = (await x.chat.runJobs()).map((m) => m.text).join("\n");
    expect(said).toContain("Стрижка");
    expect(said).toContain("Маникюр");
  });

  it("у двух товаров своё «после оплаты»", async () => {
    const blank = templateSpec("blank", o);
    const a = addStep(blank, "hello", "button:new", "transfer", o)!;
    const b = addStep(a.spec, "hello", "button:new", "transfer", o)!;
    const s = structuredClone(b.spec);
    const say = (id: string, ru: string) => (s.steps[id] = { type: "end", text: { ru, kk: ru } });
    say(a.last, "Первый товар ваш");
    say(b.last, "Второй товар ваш");
    const x = open(s);
    await x.chat.command("start");
    await x.chat.pressData(`g:${b.id}`);
    await x.chat.press("Перевод сделан");
    const out = await x.chat.owner("own:paid:1");
    expect(out.map((m) => m.text)).toContain("Второй товар ваш");
    expect(out.map((m) => m.text)).not.toContain("Первый товар ваш");
  });

  it("выбранный вариант клиент, продавец и таблица видят словами, а развилка сравнивает код", async () => {
    const survey = templateSpec("survey", o);
    const x = open(survey);
    await x.chat.command("start");
    await x.chat.press("Начать");
    await x.chat.press("Не понравилось");
    await x.chat.press("Карты");
    await x.chat.send("Долго ждали");
    expect(await x.store.listRows("answers")).toMatchObject([
      { mark: "Не понравилось", source: "Карты" },
    ]);
    expect(x.chat.outbox.ownerNotes.join("\n")).toContain("Гостю не понравилось");
  });
});

describe("заказ из каталога", () => {
  it("в таблице видно, кто заказал и оплачен ли; чужая оплата статус не меняет", async () => {
    const spec = templateSpec("shop", o);
    const shop = spec.steps.shop!;
    if (shop.type === "block") shop.params = {};
    const x = open(spec);
    const order = async () => {
      await x.chat.command("start");
      await x.chat.press((await x.chat.command("start"))[0]!.buttons![0]!.text);
      await x.chat.pressFirst();
      await x.chat.pressFirst();
      const cart = x.chat.outbox.sent.at(-1)!.buttons!.find((b) => b.data?.endsWith(":c"));
      if (cart) await x.chat.press(cart.text);
      await x.chat.press("Оформить заказ");
      await x.chat.send("Асель");
      await x.chat.send("+77010000001");
    };
    await order();
    await order();
    expect(await x.store.listRows("orders")).toMatchObject([
      { number: 1, status: "new", client: "Гость" },
      { number: 2, status: "new", client: "Гость" },
    ]);
    await x.chat.engine.ownerAction("own:paid:1", "777");
    expect((await x.store.listRows("orders")).map((r) => r.status)).toEqual(["paid", "new"]);
  });
});
