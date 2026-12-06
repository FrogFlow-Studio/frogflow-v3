import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgliteV4, v4Db } from "../test/pg";
import { closeCase } from "../core/cases/cases";
import { createOrder, recordPayment, submitReceipt } from "../core/money/money";
import { advanceFulfillment, salesDays } from "../core/platform";
import { today } from "./screens";
import { sellerOrderLine } from "./order-line";
import {
  buyerCardText,
  catalogShelf,
  channelDesk,
  moneyBoardText,
  noteCase,
  orderSheetText,
  SETTINGS_LINKS,
} from "./seller-day";

/**
 * День продавца. Строка в базе и текст, который видит продавец.
 * Команд модели на «Сегодня» нет.
 */

const A = "ffffffff-0000-4000-8000-000000000044";
let pg: PGlite;
let productId = "";
const db = () => pgliteV4(pg, { botId: A });

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  productId = (
    await pg.query<{ id: string }>(
      `insert into v4.products (bot_id, title, kind, base_price_minor, photo_paths)
       values ($1, 'Папка', 'file', 8000, '{}') returning id`,
      [A],
    )
  ).rows[0]!.id;
}, 60_000);
afterAll(async () => pg.close());

describe("день продавца", () => {
  it("лист заказа: книга, чек, шаг и логин; каталог без фото снимок не обещает", async () => {
    const buyer = (
      await pg.query<{ id: string }>(
        "insert into v4.buyers (bot_id, language) values ($1, 'ru') returning id",
        [A],
      )
    ).rows[0]!.id;
    await pg.query(
      `insert into v4.buyer_channels (bot_id, channel, external_id, buyer_id)
       values ($1, 'telegram', '77', $2)`,
      [A, buyer],
    );
    const made = await createOrder(db(), {
      botId: A,
      buyerId: buyer,
      country: "KZ",
      productIds: [productId],
      by: "karim",
    });
    if (!made.ok) throw new Error(made.code);
    const pay = await recordPayment(db(), {
      botId: A,
      orderId: made.value.id,
      amountMinor: 3000,
      currency: "KZT",
      method: "transfer",
      externalRef: "hand-1",
      by: "karim",
    });
    if (!pay.ok) throw new Error(pay.code);
    const receipt = await submitReceipt(db(), {
      botId: A,
      orderId: made.value.id,
      storagePath: `${A}/receipt-a.jpg`,
      fingerprint: "ab".repeat(32),
      by: "karim",
    });
    if (!receipt.ok) throw new Error(receipt.code);
    const step = await advanceFulfillment(db(), {
      botId: A,
      orderId: made.value.id,
      step: "accepted",
      by: "karim",
    });
    expect(step.ok).toBe(true);
    const sheet = (await db().call("order_sheet", { p_bot_id: A, p_order_id: made.value.id }))[0]
      ?.order_sheet as {
      events: { kind: string; by: string }[];
      receipt: { fingerprint: string; status: string } | null;
      step: string | null;
    };
    const money = sellerOrderLine(
      {
        no: made.value.no,
        paidMinor: 3000,
        dueMinor: 5000,
        totalMinor: 8000,
        currency: "KZT",
        moneyState: "partial",
      },
      "ru",
    );
    const text = orderSheetText({
      money,
      receipt: sheet.receipt,
      step: sheet.step,
      events: sheet.events,
    });
    expect(text).toContain("Задаток");
    expect(text).toContain("30.00 KZT");
    expect(text).toContain("50.00 KZT");
    expect(text).toContain("Чек ждёт");
    expect(text).not.toContain("abababababab");
    expect(text).toContain("Принят");
    expect(text).toContain("karim · оплата");
    const ledger = await pg.query<{ n: string }>(
      "select count(*)::text n from v4.ledger where order_id = $1",
      [made.value.id],
    );
    expect(ledger.rows[0]!.n).toBe("1");

    const bare = catalogShelf({
      title: "Папка",
      priceMinor: 8000,
      currency: "KZT",
      photo: false,
    });
    expect(bare).toContain("80.00 KZT");
    expect(bare).toContain("Купить");
    expect(bare).toContain("Назад");
    expect(bare.toLowerCase()).not.toContain("фото");
    await pg.query("update v4.products set photo_paths = array['folder.jpg'] where id = $1", [
      productId,
    ]);
    const photo = (await db().call("product_photo", { p_bot_id: A, p_product_id: productId }))[0]
      ?.product_photo;
    expect(photo).toBe("folder.jpg");
    expect(
      catalogShelf({ title: "Папка", priceMinor: 8000, currency: "KZT", photo: true }),
    ).toContain("Фото");

    const beforeBlock = await pg.query<{ n: string }>(
      "select count(*)::text n from v4.orders where buyer_id = $1",
      [buyer],
    );
    await db().call("block_buyer", {
      p_bot_id: A,
      p_buyer_id: buyer,
      p_reason: "спам",
      p_by: "karim",
    });
    const card = (await db().call("buyer_card", { p_bot_id: A, p_buyer_id: buyer }))[0]
      ?.buyer_card as { orders: number; blocked: boolean; language: string; channel: string };
    const face = buyerCardText({ ...card, lang: "ru" });
    expect(face).toContain("Заказы: 1");
    expect(face).toContain("Заблокирован");
    expect(face).toContain("ru");
    expect(face).toContain("telegram");
    const afterBlock = await pg.query<{ n: string }>(
      "select count(*)::text n from v4.orders where buyer_id = $1",
      [buyer],
    );
    expect(afterBlock.rows[0]!.n).toBe(beforeBlock.rows[0]!.n);
  });

  it("одна строка дела из панели и из Telegram, деньги дня книгу не пишут", async () => {
    const line = "Покупатель просит другой цвет";
    const panel = await noteCase(db(), { botId: A, line, by: "panel:karim" });
    const telegram = await noteCase(db(), { botId: A, line, by: "telegram:karim" });
    expect(panel.ok && telegram.ok && panel.caseId === telegram.caseId).toBe(true);
    expect(telegram.ok && telegram.created).toBe(false);
    const rows = await pg.query<{ n: string }>(
      "select count(*)::text n from v4.cases where bot_id = $1 and kind = 'seller_request'",
      [A],
    );
    expect(rows.rows[0]!.n).toBe("1");
    if (!panel.ok) throw new Error("дело не открылось");
    const closed = await closeCase(db(), {
      botId: A,
      caseId: panel.caseId,
      note: "закрыл",
      by: "panel:karim",
    });
    expect(closed.ok).toBe(true);
    const reopened = await noteCase(db(), { botId: A, line, by: "panel:karim" });
    expect(reopened.ok && reopened.created).toBe(true);
    const home = await today(db(), A, "ru");
    expect(home.cards.some((c) => c.subject === line)).toBe(true);
    expect(readFileSync("src/routes/admin._authed.v4-today.tsx", "utf8")).not.toMatch(
      /anthropic|cancel_order/,
    );

    const ledgerBefore = await pg.query<{ n: string }>(
      "select count(*)::text n from v4.ledger where bot_id = $1",
      [A],
    );
    const sales = await salesDays(db(), A);
    const board = moneyBoardText({
      sales,
      methods: [{ kind: "transfer", currency: "KZT" }],
      balances: [
        { currency: "KZT", dueMinor: 5000, overMinor: 0 },
        { currency: "USD", dueMinor: 100, overMinor: 0 },
      ],
    });
    expect(board).toContain("Перевод KZT");
    expect(board).toContain("Долг 50.00 KZT");
    expect(board).toContain("Долг 1.00 USD");
    expect(board).not.toContain("51.00");
    const ledgerAfter = await pg.query<{ n: string }>(
      "select count(*)::text n from v4.ledger where bot_id = $1",
      [A],
    );
    expect(ledgerAfter.rows[0]!.n).toBe(ledgerBefore.rows[0]!.n);

    const secret = "bot-token-should-not-appear";
    const channels = channelDesk("https://shop.test/s/palette", "ru");
    expect(channels).toContain("Telegram");
    expect(channels).toContain("Instagram");
    expect(channels).toContain("WhatsApp");
    expect(channels).toContain("https://shop.test/s/palette");
    expect(channels).toContain("посты");
    expect(channelDesk("https://shop.test/s/palette", "kk")).toContain("жазбалар");
    expect(channels).not.toContain(secret);
    expect(SETTINGS_LINKS.map((l) => l.to)).toEqual([
      "/admin/settings",
      "/admin/bot-texts",
      "/admin/modules",
      "/admin/billing",
      "/admin/log",
      "/admin/help/start",
    ]);
    const broadcasts = readFileSync("src/routes/admin._authed.broadcasts.tsx", "utf8");
    expect(broadcasts).toContain("CartReminderCard");
    expect(broadcasts).toContain("WinbackCard");
    expect(broadcasts).toContain("V4FunnelList");
    expect(readFileSync("src/app/admin/broadcasts/shared.tsx", "utf8")).toContain('value: "test"');
  });

  it("подписи каталога и покупателя на четырёх языках", () => {
    for (const lang of ["ru", "kk", "en", "uz"] as const) {
      const shelf = catalogShelf({
        title: "Папка",
        priceMinor: 100,
        currency: "KZT",
        lang,
        photo: true,
      });
      expect(shelf.split("\n")[2]!.length).toBeGreaterThan(3);
      const open = catalogShelf({
        title: "Папка",
        priceMinor: 100,
        currency: "KZT",
        lang,
        photo: false,
        productId: "11111111-1111-4111-8111-111111111111",
        shopBase: "https://shop.test/s/palette",
      });
      expect(open).toContain(
        lang === "en" ? "Open" : lang === "kk" ? "Ашу" : lang === "uz" ? "Ochish" : "Открыть",
      );
      const buyer = buyerCardText({
        orders: 2,
        blocked: true,
        language: lang,
        channel: "whatsapp",
        lang,
      });
      expect(buyer).toContain("2");
      expect(buyer).toContain("whatsapp");
    }
    expect(
      catalogShelf({ title: "А", priceMinor: 1, currency: "KZT", lang: "kk", photo: true }),
    ).toContain("Сурет");
    expect(
      catalogShelf({ title: "А", priceMinor: 1, currency: "KZT", lang: "uz", photo: true }),
    ).toContain("Foto");
  });
});
