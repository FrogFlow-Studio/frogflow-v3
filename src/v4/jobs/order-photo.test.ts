import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TelegramApi, TgResult } from "@/channels/telegram/api";
import { pgliteV4, v4Db } from "../test/pg";
import { createOrder } from "../core/money/money";
import { sendOrderPhoto } from "../core/tracking";
import { v4BuyerSender } from "../channels/senders.server";
import { runNotifications, type NotifyDeps } from "./notify";

/**
 * Фото упаковки (138, этап 10.8): продавец загрузил фото собранного заказа —
 * покупатель получает его в своём канале с подписью «заказ №N собран». То же
 * фото второй раз не уходит; ключ чужого магазина и отменённый заказ — отказ.
 */
const A = "aaaaaaaa-0000-4000-8000-00000000a138";
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });
let orderId = "";
let orderNo = 0;

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  const product = (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor, physical) values ($1, 'Торт', 'file', 500000, true) returning id",
      [A],
    )
  ).rows[0]!.id;
  const buyer = (
    await pg.query<{ id: string }>(
      "insert into v4.buyers (bot_id, country, language, name) values ($1, 'KZ', 'ru', 'b') returning id",
      [A],
    )
  ).rows[0]!.id;
  const o = await createOrder(db(), {
    botId: A,
    buyerId: buyer,
    country: "KZ",
    productIds: [product],
    by: "bot",
  });
  if (!o.ok) throw new Error(o.code);
  orderId = o.value.id;
  orderNo = o.value.no;
}, 60_000);
afterAll(async () => pg?.close());

function telegram(fail = false) {
  const calls: { method: string; payload: Record<string, unknown> }[] = [];
  const api: TelegramApi = {
    call: async <T>(method: string, payload?: unknown) => {
      calls.push({ method, payload: payload as Record<string, unknown> });
      return (
        fail && method === "sendPhoto"
          ? { ok: false, error_code: 400, description: "Bad Request: wrong file" }
          : { ok: true, result: { message_id: 1 } }
      ) as TgResult<T>;
    },
    fileUrl: (f) => f,
  };
  return { api, calls };
}

function deps(api: TelegramApi): NotifyDeps {
  const send = v4BuyerSender({ telegram: api, zernioAccount: {} });
  return {
    db: pgliteV4(pg),
    panelUrl: () => "https://x/admin/v4-today",
    imageUrl: (botId, path) => `https://x/api/img/${botId}/${encodeURIComponent(path)}`,
    resolve: async () => ({
      lang: "ru",
      send: (text, signal, buttons, photoUrl) =>
        send(
          "telegram",
          { externalId: "777", conversationId: null, accountId: null },
          text,
          signal,
          buttons,
          photoUrl,
        ),
    }),
  };
}

describe("фото упаковки", () => {
  it("уходит покупателю фото с подписью; то же фото второй раз не ставится", async () => {
    const path = `${A}/pack/1.jpg`;
    expect(await sendOrderPhoto(db(), { botId: A, orderId, path })).toEqual({
      ok: true,
      value: "sent",
    });
    expect(await sendOrderPhoto(db(), { botId: A, orderId, path })).toEqual({
      ok: true,
      value: "already",
    });
    const tg = telegram();
    const r = await runNotifications(deps(tg.api), "now");
    expect(r.sent).toBe(1);
    expect(tg.calls).toHaveLength(1);
    expect(tg.calls[0]!.method).toBe("sendPhoto");
    expect(tg.calls[0]!.payload.photo).toBe(`https://x/api/img/${A}/${encodeURIComponent(path)}`);
    expect(String(tg.calls[0]!.payload.caption)).toContain(`№${orderNo}`);
    const again = telegram();
    await runNotifications(deps(again.api), "now");
    expect(again.calls).toEqual([]);
  });

  it("Telegram точно отверг картинку — уходит текст; одно сообщение", async () => {
    expect(
      await sendOrderPhoto(db(), { botId: A, orderId, path: `${A}/pack/2.jpg` }),
    ).toMatchObject({ ok: true, value: "sent" });
    const tg = telegram(true);
    expect((await runNotifications(deps(tg.api), "now")).sent).toBe(1);
    expect(tg.calls.map((c) => c.method)).toEqual(["sendPhoto", "sendMessage"]);
  });

  it("ключ чужого магазина и отменённый заказ — отказ", async () => {
    expect(
      await sendOrderPhoto(db(), {
        botId: A,
        orderId,
        path: "bbbbbbbb-0000-4000-8000-00000000b138/x.jpg",
      }),
    ).toEqual({ ok: false, code: "bad_status" });
    await pg.query(
      "update v4.orders set status = 'cancelled', close_reason = 'test', closed_at = now() where id = $1",
      [orderId],
    );
    expect(await sendOrderPhoto(db(), { botId: A, orderId, path: `${A}/pack/3.jpg` })).toEqual({
      ok: false,
      code: "bad_status",
    });
  });
});
