import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Tenant } from "@/core/tenant/types";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import { PUBLIC_V3 } from "@/v4/test/public-v3";

/**
 * Магазин переехал целиком (разбор 06.12, 34.8 и 34.10): магазин, покупатель,
 * товар с файлами и реквизиты лежат только в public (v3). Магазин v4 создаёт
 * настоящая `v4.copy_from_public` — без `insert into v4.shops` в тесте, — потом
 * покупатель v3 проходит вебхук Telegram: /start → карточка перенесённого товара →
 * реквизиты из v3 → чек → продавец принял → «оплачено» → доступ к файлам v3.
 * Подменены только внешние двери, как в v4-dispatch-telegram.test.ts.
 */

let pg: PGlite;
const BOT = "f0f0f0f0-0000-4000-8000-000000000348";
const SELLER = "700348";
const BUYER = "555";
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

const PRODUCT = "11111111-0000-4000-8000-000000000348";

beforeAll(async () => {
  pg = await v4Db();
  await pg.exec(PUBLIC_V3);
  await pg.query("insert into public.bots values ($1, '{\"timezone\": \"Asia/Almaty\"}', '{}')", [
    BOT,
  ]);
  await pg.query(
    `insert into public.bot_users (bot_id, user_key, platform, telegram_id, first_name, language_code, loyalty_points)
     values ($1, 'tg_555', 'telegram', 555, 'Мария', 'ru', 40)`,
    [BOT],
  );
  await pg.query(
    `insert into public.products (id, bot_id, name, price, currency, is_active, description)
     values ($1, $2, 'Рабочая тетрадь', 1500, 'KZT', true, 'Тетрадь для 5 класса')`,
    [PRODUCT, BOT],
  );
  await pg.query(
    `insert into public.product_material_files (bot_id, product_id, language, file_path, file_name, sort_order)
     values ($1, $2, 'ru', 'kop/5-ru.pdf', '5 класс.pdf', 1)`,
    [BOT, PRODUCT],
  );
  await pg.query(
    `insert into public.payment_methods (bot_id, country_code, currency, instructions, is_active)
     values ($1, 'KZ', 'KZT', 'Kaspi Gold 4400 0000 3333 4444', true)`,
    [BOT],
  );
  await pg.query("select v4.copy_from_public($1)", [BOT]);
}, 60_000);
afterAll(async () => pg?.close());

describe("магазин переехал целиком: copy_from_public → вебхук → карточка → оплата → выдача", () => {
  it("магазин создан переносом, как в тестах: строка v4.shops та же, что от прямой записи", async () => {
    const OTHER = "f0f0f0f0-0000-4000-8000-000000000349";
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [OTHER]);
    const rows = await pg.query<Record<string, unknown>>(
      "select * from v4.shops where bot_id in ($1, $2) order by bot_id",
      [BOT, OTHER],
    );
    const strip = (r: Record<string, unknown>) => {
      const { bot_id: _b, created_at: _c, updated_at: _u, ...rest } = r;
      return rest;
    };
    expect(rows.rows).toHaveLength(2);
    expect(strip(rows.rows[0]!)).toEqual(strip(rows.rows[1]!));
  });

  it("покупатель v3 покупает перенесённый товар и получает файл из v3", async () => {
    const { dispatchV4Telegram } = await import("@/v4/channels/dispatch.server");
    const last = () => calls.filter((c) => c.chat === BUYER).at(-1)!;
    const step = async (data: string) => dispatchV4Telegram(BOT, press(BUYER, data), tenant);

    await dispatchV4Telegram(BOT, msg(BUYER, "/start"), tenant);
    expect(last().text).toContain("Рабочая тетрадь");
    await step(last().data.find((d) => d.startsWith("open:"))!);
    expect(last().text).toContain("1500.00 KZT");
    const offer = last().data.find((d) => d.startsWith("offer:"));
    if (offer) await step(offer);
    for (let i = 0; i < 4 && !last().data.some((d) => d.startsWith("pay:")); i++) {
      const next = last().data.find((d) => d.startsWith("lang:") || d.startsWith("country:"));
      if (!next) break;
      await step(next.startsWith("lang:") ? "lang:ru" : "country:KZ");
    }
    await step("pay:transfer");
    expect(last().text).toContain("Kaspi Gold 4400 0000 3333 4444");
    await step(last().data.find((d) => d.startsWith("receipt:"))!);
    await dispatchV4Telegram(BOT, photo(BUYER), tenant);
    expect(downloads).toBe(1);

    const { caseAction } = await import("@/v4/screens/actions");
    const kase = await pg.query<{ id: string }>(
      "select id from v4.cases where bot_id = $1 and kind = 'receipt_review' and status = 'open'",
      [BOT],
    );
    expect(
      await caseAction(pgliteV4(pg, { botId: BOT }), {
        botId: BOT,
        caseId: kase.rows[0]!.id,
        action: "receipt_accept",
        by: "seller",
      }),
    ).toMatchObject({ ok: true, becamePaid: true });

    // Заказ — у покупателя, перенесённого из v3 (тот же id из ключа tg_555), с его баллами.
    const order = await pg.query<{ buyer: string; state: string; points: number }>(
      `select o.buyer_id buyer, m.money_state state,
         (select coalesce(sum(delta), 0)::int from v4.points p where p.bot_id = o.bot_id and p.buyer_id = o.buyer_id) points
       from v4.orders o join v4.order_money m on m.order_id = o.id where o.bot_id = $1`,
      [BOT],
    );
    expect(order.rows).toHaveLength(1);
    expect(order.rows[0]).toMatchObject({ state: "paid" });
    expect(order.rows[0]!.points).toBeGreaterThanOrEqual(40);
    const v3Key = await pg.query<{ id: string }>(
      "select (md5('v4buyer:' || $1 || ':tg_555'))::uuid::text id",
      [BOT],
    );
    expect(order.rows[0]!.buyer).toBe(v3Key.rows[0]!.id);
    // Доступ — к файлу v3 (тот же путь хранилища).
    const files = await pg.query<{ path: string }>(
      `select f.storage_path path from v4.product_files f where f.bot_id = $1 and f.product_id = $2`,
      [BOT, PRODUCT],
    );
    expect(files.rows.map((r) => r.path)).toContain("kop/5-ru.pdf");
    const access = await pg.query(
      "select 1 from v4.access where bot_id = $1 and buyer_id = $2 and product_id = $3",
      [BOT, order.rows[0]!.buyer, PRODUCT],
    );
    expect(access.rows).toHaveLength(1);
  });
});
