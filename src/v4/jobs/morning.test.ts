import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { recordPayment, submitReceipt } from "../core/money/money";
import { placeOrder, saveProduct, touchBuyer } from "../core/platform";
import { pgliteV4, v4Db } from "../test/pg";
import { runMorning } from "./morning";

/**
 * Утренняя сводка (056): после 9:00 по поясу магазина — одна в день, второй крон и
 * два крона сразу второй не шлют; до 9:00 и после 13:00 — не шлём; пустой магазин —
 * «quiet», без сообщения; некуда слать — «failed», без повтора. Текст: вчерашние
 * заказы и деньги, чек на проверке, ссылка на «Сегодня».
 */
const A = "a6a6a6a6-0000-4000-8000-000000005601";
const B = "b6b6b6b6-0000-4000-8000-000000005602";
let pg: PGlite;
// «Сегодня» по Алматы (UTC+5) — заказы этого дня станут «вчера» для утра завтрашнего.
const localToday = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
const dayAfter = (n: number) =>
  new Date(Date.parse(`${localToday}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const at = (n: number, utcHour: string) => Date.parse(`${dayAfter(n)}T${utcHour}:00:00Z`);

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query(
      "insert into v4.shops (bot_id, base_currency, timezone) values ($1, 'KZT', 'Asia/Almaty')",
      [bot],
    );
  const db = pgliteV4(pg, { botId: A });
  const p = await saveProduct(db, { botId: A, title: "Гайд", kind: "file", priceMinor: 1500 });
  if (!p.ok) throw new Error(p.code);
  const buyerId = await touchBuyer(db, {
    botId: A,
    channel: "telegram",
    externalId: "m-1",
    country: "KZ",
    name: "Айгуль",
  });
  const orders = [];
  for (let i = 0; i < 2; i++) {
    const o = await placeOrder(db, {
      botId: A,
      buyerId,
      country: "KZ",
      productIds: [p.value],
      by: "bot",
    });
    if (!o.ok) throw new Error(o.code);
    orders.push(o.value);
  }
  const paid = await recordPayment(db, {
    botId: A,
    orderId: orders[0]!.id,
    amountMinor: 1500,
    currency: "KZT",
    method: "transfer",
    externalRef: "m-pay-1",
    by: "seller",
  });
  if (!paid.ok) throw new Error(paid.code);
  const receipt = await submitReceipt(db, {
    botId: A,
    orderId: orders[1]!.id,
    storagePath: "r/m-1.jpg",
    fingerprint: "ab".repeat(32),
  });
  if (!receipt.ok) throw new Error(receipt.code);
}, 60_000);
afterAll(async () => pg?.close());

type Sent = { botId: string; text: string };
const deps = (sent: Sent[], now: number, opts: { noTarget?: boolean } = {}) => ({
  db: pgliteV4(pg),
  botIds: [A, B],
  panelUrl: "https://frogflow.tech/admin/v4-today",
  now: () => now,
  target: (botId: string) =>
    opts.noTarget
      ? null
      : {
          lang: "ru" as const,
          send: async (text: string) => {
            sent.push({ botId, text });
            return "sent" as const;
          },
        },
});
const outcomes = async (bot: string) =>
  (
    await pg.query<{ day: string; outcome: string | null }>(
      "select day::text, outcome from v4.morning_digests where bot_id = $1 order by day",
      [bot],
    )
  ).rows;

describe("утренняя сводка v4", () => {
  it("до 9:00 по Алматы — рано, ничего не занято и не отправлено", async () => {
    const sent: Sent[] = [];
    const r = await runMorning(deps(sent, at(1, "03"))); // 08:00 Алматы
    expect(r).toMatchObject({ sent: 0, notDue: 2 });
    expect(sent).toEqual([]);
    expect(await outcomes(A)).toEqual([]);
  });

  it("10:00 — одна сводка с вчерашними цифрами; пустой магазин молчит; повтор крона не шлёт", async () => {
    const sent: Sent[] = [];
    const r = await runMorning(deps(sent, at(1, "05"))); // 10:00 Алматы
    expect(r).toMatchObject({ sent: 1, quiet: 1 });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.botId).toBe(A);
    const text = sent[0]!.text;
    expect(text).toContain("Вчера: заказов 2, оплачено 15.00 KZT");
    expect(text).toContain("Чеков на проверке: 1");
    expect(text).toContain("Открыть «Сегодня»: https://frogflow.tech/admin/v4-today");
    expect(await outcomes(A)).toEqual([{ day: dayAfter(1), outcome: "sent" }]);
    expect(await outcomes(B)).toEqual([{ day: dayAfter(1), outcome: "quiet" }]);

    const again: Sent[] = [];
    expect(await runMorning(deps(again, at(1, "06")))).toMatchObject({ sent: 0, notDue: 2 });
    expect(again).toEqual([]);
  });

  it("два крона одновременно — одна сводка", async () => {
    const sent: Sent[] = [];
    await Promise.all([runMorning(deps(sent, at(2, "04"))), runMorning(deps(sent, at(2, "04")))]);
    expect(sent.filter((s) => s.botId === A)).toHaveLength(1);
  });

  it("после 13:00 — не утро, не шлём; некуда слать — «failed», без повтора", async () => {
    const late: Sent[] = [];
    expect(await runMorning(deps(late, at(3, "09")))).toMatchObject({ notDue: 2 }); // 14:00
    expect(late).toEqual([]);
    const r = await runMorning(deps([], at(3, "05"), { noTarget: true }));
    expect(r).toMatchObject({ failed: 1, quiet: 1 });
    expect((await outcomes(A)).at(-1)).toEqual({ day: dayAfter(3), outcome: "failed" });
    expect(await runMorning(deps([], at(3, "06")))).toMatchObject({ sent: 0, notDue: 2 });
  });
});
