import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { V4Db } from "../core/db";
import { saveProduct } from "../core/platform";
import { pgliteV4, v4Db } from "../test/pg";
import type { CheckoutShop } from "./checkout-card";
import { runShopHook } from "./shop-hook";

/**
 * Разбор 8.11: память карточки пишется условием на rev. Второе нажатие в ту же
 * секунду проигрывало запись и молчало (`lost: true`, покупатель без ответа).
 * Теперь ход перечитывает память и повторяется от свежего экрана; бесконечной
 * гонки нет — после нескольких проигрышей ход сдаётся.
 */
const A = "acacacac-0000-4000-8000-00000000c811";
const shop: CheckoutShop = {
  physical: false,
  flowers: false,
  countries: [
    { id: "KZ", label: { ru: "Казахстан", kk: "Қазақстан", en: "Kazakhstan", uz: "Qozog'iston" } },
  ],
  payMethods: [
    { id: "transfer", label: { ru: "Перевод", kk: "Аударым", en: "Transfer", uz: "O'tkazma" } },
  ],
  zones: [],
  dates: [],
  minDate: "2026-12-10",
};

let pg: PGlite;
let events = 0;
let productId = "";

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  const saved = await saveProduct(pgliteV4(pg, { botId: A }), {
    botId: A,
    title: "Гайд",
    kind: "file",
    priceMinor: 500_000,
  });
  if (!saved.ok) throw new Error(saved.code);
  productId = saved.value;
}, 60_000);
afterAll(async () => pg.close());

/** База, в которой перед записью памяти «другое нажатие» успевает записать своё. */
function racing(chatId: string, times: number): V4Db {
  const db = pgliteV4(pg, { botId: A });
  let left = times;
  return {
    call: async (fn, args) => {
      if (fn === "save_shop_memory" && left > 0) {
        left -= 1;
        await pg.query(
          `update v4.buyer_channels set shop_rev = shop_rev + 1
           where bot_id = $1 and channel = 'telegram' and external_id = $2`,
          [A, chatId],
        );
      }
      return db.call(fn, args);
    },
  };
}

function tap(db: V4Db, chatId: string, sent: string[]) {
  return runShopHook(db, {
    botId: A,
    shop,
    send: async (m) => {
      sent.push(m.text);
      return { outcome: "sent", messageId: `m${sent.length}` };
    },
    event: {
      eventId: `${chatId}-${++events}`,
      channel: "telegram",
      chatId,
      windowOpen: true,
      tap: { kind: "button", data: `open:${productId}` },
    },
  });
}

describe("двойное нажатие (8.11)", () => {
  it("проигравшая запись повторяет ход от свежей памяти и отвечает", async () => {
    const sent: string[] = [];
    const r = await tap(racing("race-1", 1), "race-1", sent);
    expect(r.lost).toBe(false);
    expect(r.sent).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("Гайд");
    const row = await pg.query<{ offer: string | null }>(
      `select shop_memory->>'offerId' offer from v4.buyer_channels
       where bot_id = $1 and external_id = 'race-1'`,
      [A],
    );
    expect(row.rows[0]?.offer).toBeTruthy();
  });

  it("гонка без конца — ход сдаётся, а не крутится", async () => {
    const sent: string[] = [];
    const r = await tap(racing("race-2", 100), "race-2", sent);
    expect(r.lost).toBe(true);
    expect(sent).toHaveLength(0);
  });
});
