import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgliteV4, v4Db } from "../test/pg";
import type { CheckoutShop } from "../channels/checkout-card";
import { emptyMemory, shopTurn } from "../channels/shop-turn";
import { OFFER_GONE } from "../channels/words";
import { notificationButtons } from "../jobs/notify";
import type { QueuedNotification } from "./cases/cases";

/**
 * «Отписаться» от рекламы (149, вопрос 14): кнопка под рекламой и слова «стоп» /
 * «подписаться». Отписанному реклама не ставится (строка skipped), сообщения о
 * заказе — ставятся; рассылка воронкой его пропускает; отписка переносится из v3.
 */

const A = "dddddddd-0000-4000-8000-000000000149";
const shop: CheckoutShop = {
  physical: false,
  flowers: false,
  countries: [],
  payMethods: [],
  zones: [],
  dates: [],
  minDate: "2026-12-01",
};

let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
}, 60_000);
afterAll(async () => pg.close());

const text = (r: Awaited<ReturnType<typeof shopTurn>>) =>
  r.delivery && "card" in r.delivery ? r.delivery.card.text : "";

async function buyerOfChat(chat: string): Promise<string> {
  return (
    await pg.query<{ buyer_id: string }>(
      "select buyer_id from v4.buyer_channels where bot_id = $1 and channel = 'telegram' and external_id = $2",
      [A, chat],
    )
  ).rows[0]!.buyer_id;
}
const off = async (buyer: string) =>
  (
    await pg.query<{ off: boolean }>(
      "select marketing_off_at is not null off from v4.buyers where id = $1",
      [buyer],
    )
  ).rows[0]!.off;
const notify = (kind: string, key: string, buyer: string) =>
  pg.query<{ ok: boolean }>(
    "select v4.notify($1, 'buyer', 'now', $2, $3, null, null, jsonb_build_object('buyer_id', $4::text)) ok",
    [A, kind, key, buyer],
  );
const status = async (key: string) =>
  (
    await pg.query<{ status: string }>(
      "select status from v4.notifications where bot_id = $1 and dedupe_key = $2",
      [A, key],
    )
  ).rows[0]?.status;

describe("отписка от рекламы (149)", () => {
  it("кнопка «Отписаться»: реклама не ставится, о заказе — ставится; «подписаться» возвращает", async () => {
    const r = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "149001",
      shop,
      memory: { ...emptyMemory(), messageId: "m1" },
      tap: { kind: "button", data: "unsub" },
    });
    expect(text(r)).toContain(OFFER_GONE.unsub.ru);
    const buyer = await buyerOfChat("149001");
    expect(await off(buyer)).toBe(true);

    expect((await notify("winback", "wb:149", buyer)).rows[0]!.ok).toBe(false);
    expect(await status("wb:149")).toBe("skipped");
    expect((await notify("fulfill_step", "fs:149", buyer)).rows[0]!.ok).toBe(true);
    expect(await status("fs:149")).toBe("queued");

    const back = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "149001",
      shop,
      memory: r.memory,
      tap: { kind: "text", text: "Подписаться" },
    });
    expect(text(back)).toContain(OFFER_GONE.resub.ru);
    expect(await off(buyer)).toBe(false);
    expect((await notify("winback", "wb2:149", buyer)).rows[0]!.ok).toBe(true);
  });

  it("слово «стоп» отписывает; рассылка воронкой отписанного пропускает", async () => {
    const r = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "149002",
      shop,
      memory: { ...emptyMemory(), messageId: "m2" },
      tap: { kind: "text", text: "стоп" },
    });
    expect(text(r)).toContain(OFFER_GONE.unsub.ru);
    const aud = await pg.query<{ external_id: string }>(
      "select external_id from v4.broadcast_audience($1, null, 500)",
      [A],
    );
    expect(aud.rows.map((x) => x.external_id)).toEqual(["149001"]);
  });

  it("под рекламой кнопка «Отписаться», под оценкой 1–5 — нет", () => {
    const n = (kind: string) =>
      ({ audience: "buyer", kind, orderId: null, params: {} }) as unknown as QueuedNotification;
    expect(notificationButtons(n("winback"), "uz").at(-1)).toEqual({
      label: "🔕 Obunadan chiqish",
      data: "unsub",
    });
    expect(notificationButtons(n("cart_nudge"), "ru").map((b) => b.data)).toEqual(["unsub"]);
    expect(notificationButtons(n("fulfill_step"), "ru").map((b) => b.data)).not.toContain("unsub");
    expect(
      notificationButtons(
        { ...n("review_ask"), params: { product_id: "p" } } as QueuedNotification,
        "ru",
      ).map((b) => b.data),
    ).not.toContain("unsub");
  });

  it("перенос из v3: отписка ставится перенесённому покупателю, чужого нет", async () => {
    const buyer = await buyerOfChat("149001");
    const svc = pgliteV4(pg);
    const yes = await svc.call("carry_marketing_off", {
      p_bot_id: A,
      p_channel: "telegram",
      p_external_id: "149001",
    });
    expect(yes[0]?.carry_marketing_off).toBe(true);
    expect(await off(buyer)).toBe(true);
    const no = await svc.call("carry_marketing_off", {
      p_bot_id: A,
      p_channel: "telegram",
      p_external_id: "nobody",
    });
    expect(no[0]?.carry_marketing_off).toBe(false);
  });
});
