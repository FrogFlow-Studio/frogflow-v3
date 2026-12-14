import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Tenant } from "@/core/tenant/types";
import { pgliteV4, v4Db } from "@/v4/test/pg";

/**
 * Урок сообщением боту (172) через настоящий вебхук Telegram (dispatchV4Telegram).
 * Откуда: план 14.12, п. 6 — в v3 продавец магазина с delivery.lessons_by_bot
 * присылает боту ссылку с подписью «1.2 Материалы», и урок появляется в курсе.
 * Продавец в личке: ссылка с подписью → урок и ответ «Новый урок 2»; тот же
 * апдейт повторно — ни второго урока, ни второго ответа; «Посмотреть урок» —
 * урок со ссылкой; видео файлом — просьба прислать ссылку; без модуля курсов —
 * прежняя подсказка чата продавца; покупатель со ссылкой — не урок.
 */

let pg: PGlite;
const BOT = "f0f0f0f0-0000-4000-8000-000000000172";
const SELLER = "700172";
const BUYER = "900172";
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
  modules: { courses: true },
  settings: { served_by: "v4" },
} as unknown as Tenant;

let updateId = 5000;
const msg = (chat: string, message: Record<string, unknown>) => ({
  update_id: ++updateId,
  message: {
    message_id: updateId,
    chat: { id: Number(chat), type: "private" },
    from: { id: Number(chat) },
    ...message,
  },
});
const press = (chat: string, data: string) => ({
  update_id: ++updateId,
  callback_query: {
    id: `cb${updateId}`,
    data,
    message: { message_id: 1, chat: { id: Number(chat) } },
  },
});

let course = "";
beforeAll(async () => {
  pg = await v4Db();
  await pg.query(
    "insert into v4.shops (bot_id, base_currency, lessons_by_bot) values ($1, 'KZT', true)",
    [BOT],
  );
  course = (
    await pg.query<{ id: string }>(
      `insert into v4.products (bot_id, title, kind, base_price_minor, physical)
       values ($1, 'Курс письма', 'file', 990000, false) returning id`,
      [BOT],
    )
  ).rows[0]!.id;
  await pg.query("select v4.append_lesson($1, $2, 'Знакомство')", [BOT, course]);
}, 60_000);
afterAll(async () => pg?.close());

const titles = async () =>
  (
    await pg.query<{ title: string; link: string | null }>(
      "select title, link from v4.lessons where product_id = $1 order by position",
      [course],
    )
  ).rows;

describe("урок сообщением боту через вебхук Telegram (172)", () => {
  it("ссылка с подписью — урок; повтор апдейта — ничего; «Посмотреть» — урок со ссылкой", async () => {
    const { dispatchV4Telegram } = await import("@/v4/channels/dispatch.server");
    const toSeller = () => calls.filter((c) => c.chat === SELLER);
    const lesson = msg(SELLER, { text: "1.2 Материалы https://youtu.be/abc" });
    await dispatchV4Telegram(BOT, lesson, tenant);
    await dispatchV4Telegram(BOT, lesson, tenant);
    expect(toSeller()).toHaveLength(1);
    expect(toSeller()[0]!.text).toContain("✅ Новый урок 2 «1.2 Материалы» в курсе «Курс письма».");
    expect(await titles()).toEqual([
      { title: "Знакомство", link: null },
      { title: "1.2 Материалы", link: "https://youtu.be/abc" },
    ]);
    await dispatchV4Telegram(BOT, press(SELLER, toSeller()[0]!.data[0]!), tenant);
    expect(toSeller().at(-1)).toMatchObject({
      text: "📖 2. 1.2 Материалы",
      data: ["https://youtu.be/abc"],
    });
  });

  it("видео файлом — просьба прислать ссылку; без модуля курсов — подсказка чата продавца", async () => {
    const { dispatchV4Telegram } = await import("@/v4/channels/dispatch.server");
    const toSeller = () => calls.filter((c) => c.chat === SELLER);
    await dispatchV4Telegram(
      BOT,
      msg(SELLER, { video: { file_id: "BAACAgIAAxkBAAI" }, caption: "1.3" }),
      tenant,
    );
    expect(toSeller().at(-1)!.text).toContain("Видео файлом урок пока не принимает");
    const noCourses = { ...tenant, modules: {} } as unknown as Tenant;
    await dispatchV4Telegram(BOT, msg(SELLER, { text: "1.4 https://youtu.be/def" }), noCourses);
    expect(toSeller().at(-1)!.text).toContain("чат уведомлений магазина");
    expect(await titles()).toHaveLength(2);
  });

  it("покупатель присылает ссылку — урок не появляется", async () => {
    const { dispatchV4Telegram } = await import("@/v4/channels/dispatch.server");
    await dispatchV4Telegram(BOT, msg(BUYER, { text: "1.5 https://youtu.be/ghi" }), tenant);
    expect(await titles()).toHaveLength(2);
  });
});
