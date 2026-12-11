import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Tenant } from "@/core/tenant/types";
import { pgliteV4, v4Db } from "@/v4/test/pg";

/**
 * Золотой диалог v4 целиком через вебхук Telegram (dispatchV4Telegram), а не
 * через ход магазина в обход разбора: настоящий разбор апдейта, память,
 * карточки, чек фото, чат продавца, решение в панели и уведомление крона.
 * Откуда: WEEK_REPORT «не проверено: диалог целиком через dispatchV4Telegram».
 * Подменены только внешние двери: Telegram (запись вызовов), PostgREST →
 * PGlite под ролью арендатора, настройки v3 (выдача, получатели, ключи).
 */

let pg: PGlite;
const BOT = "f0f0f0f0-0000-4000-8000-000000000441";
const SELLER = "700441";
const BUYER = "900441";
type Call = { method: string; chat: string; text: string; data: string[] };
const calls: Call[] = [];
const proofs = new Map<string, Uint8Array>();
let downloads = 0;

vi.mock("@/config/env", () => ({ env: () => ({ TELEGRAM_API_BASE: undefined }) }));
vi.mock("@/core/db/client.server", () => ({
  tenantDb: (botId: string) => ({ __bot: botId }),
  serviceDb: () => ({
    __svc: true,
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, bytes: Uint8Array) => {
          proofs.set(`${bucket}/${path}`, bytes);
          return { error: null };
        },
      }),
    },
  }),
}));
vi.mock("@/v4/core/db", async (orig) => {
  const real = await orig<typeof import("@/v4/core/db")>();
  return {
    ...real,
    postgrestV4Db: (c: { __bot?: string }) =>
      c.__bot ? pgliteV4(pg, { botId: c.__bot }) : pgliteV4(pg),
  };
});
vi.mock("@/channels/telegram/api", async (orig) => {
  const real = await orig<typeof import("@/channels/telegram/api")>();
  return {
    ...real,
    telegramApi: () => ({
      call: async (method: string, p?: Record<string, unknown>) => {
        if (method === "getFile") return { ok: true, result: { file_path: "photos/receipt.jpg" } };
        const markup = p?.reply_markup as
          { inline_keyboard?: { callback_data?: string; url?: string }[][] } | undefined;
        calls.push({
          method,
          chat: String(p?.chat_id ?? ""),
          text: String(p?.text ?? p?.caption ?? ""),
          data: (markup?.inline_keyboard?.flat() ?? []).map((b) => b.callback_data ?? b.url ?? ""),
        });
        return { ok: true, result: { message_id: calls.length } };
      },
      fileUrl: (f: string) => `https://files.test/${f}`,
    }),
  };
});
vi.mock("@/channels/telegram/update/payments", async (orig) => {
  const real = await orig<typeof import("@/channels/telegram/update/payments")>();
  return {
    ...real,
    downloadTelegramFile: async () => (
      downloads++,
      {
        bytes: new Uint8Array([3, 1, 4, 1, 5]),
        mime: "image/jpeg",
      }
    ),
  };
});
vi.mock("@/core/notify/recipients", () => ({ adminRecipients: async () => [SELLER] }));
vi.mock("@/core/settings/settings", async (orig) => {
  const real = await orig<typeof import("@/core/settings/settings")>();
  return { ...real, getSettings: async () => ({ admin_locale: "ru" }) };
});
vi.mock("@/v4/channels/shop-config.server", async (orig) => {
  const real = await orig<typeof import("@/v4/channels/shop-config.server")>();
  return {
    ...real,
    handoverFacts: async () => ({
      pickup: true,
      delivery: true,
      zones: [],
      dates: [],
      today: "2026-12-01",
    }),
  };
});
vi.mock("@/v4/channels/pay-link.server", () => ({
  v4PayLinker: async () => async () => null,
  v4GatewayReady: () => async () => false,
}));
vi.mock("@/core/tenant/resolve.server", () => ({
  tenantContext: (tenant: Tenant) => ({
    tenant,
    appUrl: "https://frogflow.tech",
    timezone: "Asia/Almaty",
    db: {},
    secrets: { telegramToken: () => "tok" },
  }),
}));

const tenant = {
  id: BOT,
  vertical: "courses",
  modules: {},
  settings: { served_by: "v4" },
} as unknown as Tenant;

let updateId = 1000;
const msg = (chat: string, text: string) => ({
  update_id: ++updateId,
  message: { message_id: updateId, chat: { id: Number(chat) }, from: { id: Number(chat) }, text },
});
const press = (chat: string, data: string) => ({
  update_id: ++updateId,
  callback_query: {
    id: `cb${updateId}`,
    data,
    message: { message_id: 1, chat: { id: Number(chat) } },
  },
});
const photo = (chat: string) => ({
  update_id: ++updateId,
  message: {
    message_id: updateId,
    chat: { id: Number(chat) },
    from: { id: Number(chat) },
    photo: [{ file_id: "ph1", width: 100, height: 100 }],
  },
});

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [BOT]);
  await pg.query(
    `insert into v4.payment_methods (bot_id, kind, country, currency, details)
     values ($1, 'transfer', 'KZ', 'KZT', 'Kaspi Gold 4400 0000 1111 2222')`,
    [BOT],
  );
  await pg.query(
    `insert into v4.products (bot_id, title, kind, base_price_minor, physical)
     values ($1, 'Курс письма', 'file', 990000, false)`,
    [BOT],
  );
}, 60_000);
afterAll(async () => pg?.close());

describe("диалог v4 через вебхук Telegram", () => {
  it("покупатель от /start до «оплачено», продавец в боте — не покупатель", async () => {
    const { dispatchV4Telegram } = await import("@/v4/channels/dispatch.server");
    const last = () => calls.filter((c) => c.chat === BUYER).at(-1)!;

    await dispatchV4Telegram(BOT, msg(BUYER, "/start"), tenant);
    expect(last().text).toContain("Курс письма");
    const open = last().data.find((d) => d.startsWith("open:"))!;
    await dispatchV4Telegram(BOT, press(BUYER, open), tenant);
    expect(last().text).toContain("9900.00 KZT");
    await dispatchV4Telegram(BOT, press(BUYER, "lang:kk"), tenant);
    await dispatchV4Telegram(BOT, press(BUYER, "country:KZ"), tenant);
    await dispatchV4Telegram(BOT, press(BUYER, "pay:transfer"), tenant);
    expect(last().text).toContain("Kaspi Gold 4400 0000 1111 2222");
    // Кнопка чека несёт id заказа (12.8) — жмём её как есть.
    const receiptButton = last().data[0]!;
    expect(receiptButton).toMatch(/^receipt:[0-9a-f-]{36}$/);
    // Повтор того же апдейта (Telegram переслал) второй карточки не даёт.
    const before = calls.length;
    const again = press(BUYER, receiptButton);
    await dispatchV4Telegram(BOT, again, tenant);
    await dispatchV4Telegram(BOT, again, tenant);
    expect(calls.length).toBe(before + 1);
    expect(last().text).toContain("Чектің фотосын");

    // Фото качается после отметки апдейта: повтор того же апдейта файл не тянет.
    const shot = photo(BUYER);
    await dispatchV4Telegram(BOT, shot, tenant);
    await dispatchV4Telegram(BOT, shot, tenant);
    expect(downloads).toBe(1);
    expect(last().text).toContain("Чек сатушыда тексерілуде");
    const receipt = await pg.query<{ path: string; n: number | null }>(
      "select storage_path path, octet_length(body)::int n from v4.receipts where bot_id = $1",
      [BOT],
    );
    expect(receipt.rows).toHaveLength(1);
    expect(receipt.rows[0]!.n).toBeNull();
    expect(Array.from(proofs.get(`payment-proofs/${receipt.rows[0]!.path}`) ?? [])).toEqual([
      3, 1, 4, 1, 5,
    ]);

    // Продавец пишет боту — подсказка, а не каталог.
    await dispatchV4Telegram(BOT, msg(SELLER, "/start"), tenant);
    const toSeller = calls.filter((c) => c.chat === SELLER);
    expect(toSeller.at(-1)!.text).toContain("чат уведомлений магазина");
    expect(toSeller.every((c) => !c.text.includes("Курс письма"))).toBe(true);

    // Продавец принял чек в панели — покупатель получил сообщение крона, карточка «Төленді».
    const { caseAction } = await import("@/v4/screens/actions");
    const kase = await pg.query<{ id: string }>(
      "select id from v4.cases where bot_id = $1 and kind = 'receipt_review' and status = 'open'",
      [BOT],
    );
    const done = await caseAction(pgliteV4(pg, { botId: BOT }), {
      botId: BOT,
      caseId: kase.rows[0]!.id,
      action: "receipt_accept",
      by: "seller",
    });
    expect(done).toMatchObject({ ok: true, becamePaid: true });
    const { runV4Cron } = await import("@/v4/jobs/cron.server");
    const { telegramApi } = await import("@/channels/telegram/api");
    await runV4Cron("notify-now", {
      db: pgliteV4(pg),
      botIds: [BOT],
      shops: async () => [
        {
          botId: BOT,
          telegram: telegramApi("tok"),
          zernio: { instagram: null, whatsapp: null },
          sellerChatIds: [SELLER],
          sellerLang: "ru",
        },
      ],
      appUrl: "https://frogflow.tech",
      operator: null,
    });
    expect(calls.some((c) => c.chat === BUYER && c.text.includes("чек қабылданды"))).toBe(true);
    await dispatchV4Telegram(BOT, press(BUYER, "cart"), tenant);
    const orders = await pg.query<{ state: string }>(
      "select money_state state from v4.order_money where order_id in (select id from v4.orders where bot_id = $1)",
      [BOT],
    );
    expect(orders.rows).toEqual([{ state: "paid" }]);
  });

  it("продавец проверяет магазин как покупатель: /buyer — каталог и заказ, /seller — снова продавец (4.13)", async () => {
    const { dispatchV4Telegram } = await import("@/v4/channels/dispatch.server");
    const toSeller = () => calls.filter((c) => c.chat === SELLER);
    await dispatchV4Telegram(BOT, msg(SELLER, "/buyer"), tenant);
    expect(toSeller().at(-1)!.text).toContain("вы — покупатель");
    await dispatchV4Telegram(BOT, msg(SELLER, "/start"), tenant);
    expect(toSeller().at(-1)!.text).toContain("Курс письма");
    const open = toSeller()
      .at(-1)!
      .data.find((d) => d.startsWith("open:"))!;
    await dispatchV4Telegram(BOT, press(SELLER, open), tenant);
    expect(toSeller().at(-1)!.text).toContain("9900.00 KZT");
    await dispatchV4Telegram(BOT, msg(SELLER, "/seller"), tenant);
    expect(toSeller().at(-1)!.text).toContain("снова продавец");
    await dispatchV4Telegram(BOT, msg(SELLER, "/start"), tenant);
    expect(toSeller().at(-1)!.text).toContain("чат уведомлений магазина");
  });
});
