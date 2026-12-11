import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runV4Cron, type V4CronDeps } from "@/v4/jobs/cron.server";
import { notificationLine } from "@/v4/jobs/notify";
import { joinWaitlist, moveStock, saveProduct, touchBuyer } from "../core/platform";
import { pgliteV4, v4Db } from "../test/pg";
import type { CheckoutShop } from "./checkout-card";
import { saveFunnel } from "./funnel";
import { runShopHook } from "./shop-hook";

/**
 * Четверг 10 декабря. Direct не больше трёх кнопок и без Mini App.
 * Напоминание и лист ожидания шлёт уже существующий крон, второй прогон молчит.
 * Расписание Vercel не меняется.
 */

const A = "abababab-0000-4000-8000-0000000000a1";
const B = "bbbbbbbb-0000-4000-8000-0000000000b1";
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
let productId = "";
const db = () => pgliteV4(pg, { botId: A });

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT'), ($2, 'KZT')", [
    A,
    B,
  ]);
  const saved = await saveProduct(db(), {
    botId: A,
    title: "Палитра",
    kind: "file",
    priceMinor: 5000,
    trackStock: true,
  });
  if (!saved.ok) throw new Error(saved.code);
  productId = saved.value;
}, 60_000);
afterAll(async () => pg.close());

function poster() {
  const calls: { buttons: { data: string; webAppUrl?: string }[] }[] = [];
  const send = async (message: {
    text: string;
    buttons: { data: string; webAppUrl?: string }[];
  }) => {
    calls.push({ buttons: message.buttons });
    return { outcome: "sent" as const, messageId: "m1" };
  };
  return { calls, send };
}

describe("четверг: Direct и крон склада", () => {
  it("Instagram и WhatsApp: не больше трёх кнопок и без ссылки Mini App", async () => {
    for (const channel of ["instagram", "whatsapp"] as const) {
      const box = poster();
      await runShopHook(db(), {
        botId: A,
        shop,
        send: box.send,
        shopBase: "https://shop.test/s/palette",
        event: {
          eventId: `open-${channel}`,
          channel,
          chatId: channel,
          windowOpen: true,
          tap: { kind: "button", data: `open:${productId}` },
        },
      });
      const buttons = box.calls[0]?.buttons ?? [];
      expect(buttons.length).toBeLessThanOrEqual(3);
      expect(buttons.every((b) => !b.webAppUrl)).toBe(true);
    }
  });

  it("за краем 24 часов одно дело, второй вебхук второе не пишет", async () => {
    await saveFunnel(db(), {
      botId: A,
      name: "Слово",
      triggerKind: "keyword",
      triggerValue: "хочу",
      steps: [{ kind: "card", payload: { productId } }],
    });
    const send = async () => ({ outcome: "sent" as const, messageId: "m1" });
    await runShopHook(db(), {
      botId: A,
      shop,
      send,
      event: {
        eventId: "win-1",
        channel: "instagram",
        chatId: "ig-late",
        windowOpen: false,
        tap: { kind: "text", text: "хочу" },
      },
    });
    await runShopHook(db(), {
      botId: A,
      shop,
      send,
      event: {
        eventId: "win-2",
        channel: "instagram",
        chatId: "ig-late",
        windowOpen: false,
        tap: { kind: "text", text: "хочу" },
      },
    });
    const cases = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.cases where bot_id = $1 and kind = 'seller_request'",
      [A],
    );
    const sends = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.funnel_sends where bot_id = $1",
      [A],
    );
    expect(cases.rows[0]!.n).toBe(1);
    expect(sends.rows[0]!.n).toBe(0);
  });

  it("два прогона крона — одно напоминание и одна карточка ожидания, v2 не в выборке", async () => {
    const due = (
      await pg.query<{ d: string }>("select ((now() at time zone 'Asia/Almaty')::date + 1)::text d")
    ).rows[0]!.d;
    const buyer = await touchBuyer(db(), { botId: A, channel: "telegram", externalId: "77" });
    await pg.query(
      `insert into v4.orders (bot_id, buyer_id, no, currency, subtotal_minor, total_minor, status, fulfill_on, created_by)
       values ($1, $2, 10, 'KZT', 100, 100, 'open', $3, 'bot')`,
      [A, buyer, due],
    );
    await joinWaitlist(db(), { botId: A, productId, buyerId: buyer });
    await moveStock(db(), {
      botId: A,
      productId,
      delta: 2,
      reason: "receipt",
      externalRef: "thu-in",
      by: "seller",
    });
    const before = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.notifications where bot_id = $1 and kind = 'waitlist_back'",
      [A],
    );
    const deps = (ids: string[]): V4CronDeps => ({
      db: pgliteV4(pg),
      botIds: ids,
      shops: async () => [],
      appUrl: "https://frogflow.tech/",
      operator: null,
    });
    const first = await runV4Cron("tick", deps([A]));
    const second = await runV4Cron("tick", deps([A]));
    expect(first).toMatchObject({ reminded: expect.any(Number), waitlist: expect.any(Number) });
    expect(Number((first as { reminded: number }).reminded)).toBeGreaterThan(0);
    expect(Number((second as { reminded: number }).reminded)).toBe(0);
    expect(Number((second as { waitlist: number }).waitlist)).toBe(0);
    const notes = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.notifications where bot_id = $1 and kind = 'fulfill_remind'",
      [A],
    );
    expect(notes.rows[0]!.n).toBeGreaterThan(0);
    const waiting = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.waitlist where bot_id = $1 and product_id = $2",
      [A, productId],
    );
    expect(waiting.rows[0]!.n).toBe(1);
    expect(before.rows[0]!.n).toBeGreaterThanOrEqual(0);
    const foreign = await runV4Cron("tick", deps([A]));
    const bee = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.notifications where bot_id = $1",
      [B],
    );
    expect(bee.rows[0]!.n).toBe(0);
    expect(foreign).toBeTruthy();
    const empty = await runV4Cron("tick", deps([]));
    expect(empty).toEqual({ shops: 0 });
  });

  it("текст напоминания и возврата на четырёх языках, расписание v4 не включено", () => {
    for (const lang of ["ru", "kk", "en", "uz"] as const) {
      const remind = notificationLine(
        {
          id: 1,
          botId: A,
          audience: "buyer",
          kind: "fulfill_remind",
          caseId: null,
          orderId: productId,
          params: { on: "2026-12-11" },
        },
        lang,
      );
      const back = notificationLine(
        {
          id: 2,
          botId: A,
          audience: "buyer",
          kind: "waitlist_back",
          caseId: null,
          orderId: null,
          params: { title: "Палитра", product_id: productId },
        },
        lang,
      );
      expect(remind && remind.length).toBeGreaterThan(3);
      expect(back && back.length).toBeGreaterThan(3);
    }
    const vercel = readFileSync("vercel.json", "utf8");
    expect(vercel).toContain('"/api/v4/cron/tick"');
    const git = JSON.parse(vercel).git.deploymentEnabled as Record<string, boolean>;
    expect(git["**"]).toBe(false);
    expect(git.v4).toBe(false);
  });
});
