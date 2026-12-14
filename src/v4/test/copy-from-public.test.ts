import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { v4Db } from "./pg";
import { PUBLIC_V3 } from "./public-v3";

/**
 * Перенос клиента из public в v4 (миграция 107, `v4.copy_from_public`) на
 * настоящем Postgres: таблицы v3 — только нужные колонки, данные — в форме
 * Копилки (ключи ig_/tg_/wa_, варианты, файлы ru/kk, цены {"KZ","RU"},
 * VIP-участники вне основного бота). public только читается.
 */

const BOT = "4f9562e2-0000-4000-8000-000000000001";
const OTHER = "4f9562e2-0000-4000-8000-000000000002";
const P1 = "11111111-0000-4000-8000-000000000001";
const P2 = "11111111-0000-4000-8000-000000000002";
const V1 = "22222222-0000-4000-8000-000000000001";
const T1 = "33333333-0000-4000-8000-000000000001";
const P3 = "11111111-0000-4000-8000-000000000003";
const P4 = "11111111-0000-4000-8000-000000000004";
let pg: PGlite;
type Report = {
  copied: Record<string, number>;
  order_counter: number;
  not_copied: Record<string, number>;
  v4_totals: Record<string, number>;
};
const copy = async () =>
  (await pg.query<{ r: Report }>("select v4.copy_from_public($1) r", [BOT])).rows[0]!.r;

beforeAll(async () => {
  pg = await v4Db();
  await pg.exec(PUBLIC_V3);
  await pg.query(
    'insert into public.bots values ($1, \'{"timezone": ""}\', \'{"prodamus": true, "kaspi_pay": true, "robokassa": false}\'), ($2, \'{}\', \'{"robokassa": true}\')',
    [BOT, OTHER],
  );
  await pg.query(
    `insert into public.bot_users (bot_id, user_key, platform, telegram_id, first_name, language_code, loyalty_points) values
      ($1, 'ig_1746922216556948', 'instagram', -1, 'Айгерим', 'kk', 120),
      ($1, 'tg_555', 'telegram', 555, 'Мария', 'ru', 0),
      ($1, 'wa_77010000000', 'whatsapp', -2, null, 'de', null),
      ($1, null, 'telegram', 9, 'Без ключа', null, 50),
      ($2, 'ig_999', 'instagram', -3, 'Чужой', 'ru', 500)`,
    [BOT, OTHER],
  );
  await pg.query(
    "update public.bot_users set zernio_conversation_id = 'conv-ig-1', zernio_account_id = 'acc-ig-2' where user_key = 'ig_1746922216556948'",
  );
  await pg.query(
    `insert into public.products (id, bot_id, name, price, currency, is_active, country_prices) values
      ($1, $3, 'Рабочая тетрадь', 1500, 'KZT', true, '{"KZ": 1500, "RU": 490}'),
      ($2, $3, 'Старый курс', 900, 'KZT', false, null)`,
    [P1, P2, BOT],
  );
  await pg.query(
    `insert into public.products (id, bot_id, name, price, currency, is_active, description, fulfillment_kind, stock_quantity) values
      ($1, $3, 'Свеча', 4000, 'KZT', true, 'Соевый воск, 40 часов', 'physical', 7),
      ($2, $3, 'Курс в долларах', 20, 'USD', true, null, 'digital', null)`,
    [P3, P4, BOT],
  );
  await pg.query(
    `insert into public.product_images (bot_id, product_id, image_path, sort_order) values
      ($1, $2, 'candle-2.jpg', 2), ($1, $2, 'candle-1.jpg', 1)`,
    [BOT, P3],
  );
  await pg.query("insert into public.categories (bot_id, name) values ($1, 'Свечи')", [BOT]);
  await pg.query(
    "insert into public.product_variants values ($1, $2, $3, '5 класс', 1700, 1), (gen_random_uuid(), $2, $3, ' ', 1, 2)",
    [V1, BOT, P1],
  );
  await pg.query(
    `insert into public.product_material_files (bot_id, product_id, language, file_path, file_name, sort_order) values
      ($1, $2, 'ru', 'kop/5-ru-1.pdf', '5 класс (ru).pdf', 1), ($1, $2, 'ru', 'kop/5-ru-2.pdf', '', 2),
      ($1, $2, 'kk', 'kop/5-kk.pdf', '5 сынып.pdf', 1)`,
    [BOT, P1],
  );
  await pg.query(
    "insert into public.payment_methods (bot_id, country_code, currency, instructions, is_active) values ($1, 'KZ', 'KZT', 'Kaspi 8 700 …', true)",
    [BOT],
  );
  await pg.query(
    `insert into public.orders values
      (1, $1, 'ig_1746922216556948', 'delivered', 'KZ', 273, 273, now() - interval '3 days'),
      (2, $1, 'tg_555', 'awaiting_confirmation', 'KZ', 274, 274, now()),
      (3, $1, 'tg_555', 'delivered', 'RU', 270, 270, now() - interval '9 days')`,
    [BOT],
  );
  await pg.query(
    `insert into public.order_items (order_id, product_id, product_variant_id, bot_id) values
      (1, $1, $2, $3), (3, $1, null, $3), (3, null, null, $3), (2, $1, null, $3)`,
    [P1, V1, BOT],
  );
  await pg.query(
    "insert into public.vip_tariffs values ($1, $2, 'VIP-клуб', 5000, 'KZT', 30, null, true)",
    [T1, BOT],
  );
  await pg.query(
    "insert into public.app_settings values ($1, 'vip_group_id', ' -1001234567890 '), ($2, 'vip_group_id', '-100999')",
    [BOT, OTHER],
  );
  await pg.query(
    `insert into public.vip_subscriptions (bot_id, telegram_id, first_name, tariff_id, status, started_at, expires_at) values
      ($1, 555, 'Мария', $2, 'active', now() - interval '10 days', now() + interval '20 days'),
      ($1, 777, 'Вне бота', $2, 'active', now() - interval '5 days', now() + interval '25 days'),
      ($1, 888, 'Не оплатила', $2, 'pending_payment', null, now() + interval '30 days'),
      ($1, 999, 'Истекла', $2, 'active', now() - interval '40 days', now() - interval '10 days')`,
    [BOT, T1],
  );
}, 60_000);
afterAll(async () => {
  await pg?.close();
});

describe("copy_from_public", () => {
  it("переносит магазин Копилки и честно говорит, что не перенесено", async () => {
    const r = await copy();
    expect(r.copied).toEqual({
      buyers: 3,
      channels: 3,
      points_balances: 1,
      products: 3,
      variants: 1,
      country_prices: 1,
      files: 3,
      payment_methods: 1,
      gateway_methods: 2,
      clubs: 1,
      club_access: 2,
      file_access: 2,
      stock: 1,
    });
    expect(r.order_counter).toBe(274);
    expect(r.not_copied).toEqual({
      open_orders: 1,
      vip_not_active: 2,
      items_without_product: 1,
      products_other_currency: 1,
      categories: 1,
      users_without_key: 1,
    });
    expect(r.v4_totals.points_migrated).toBe(r.v4_totals.points_in_v3);
  });

  it("повторный запуск ничего не дублирует", async () => {
    const r = await copy();
    expect(Object.values(r.copied).every((n) => n === 0)).toBe(true);
    expect(r.v4_totals).toMatchObject({ buyers: 4, products: 5, access: 4 });
  });

  it("автооплаты — способ на каждый включённый модуль, выключенный не переносится (12.11)", async () => {
    const rows = await pg.query<{ kind: string; country: string | null; currency: string }>(
      "select kind, country, currency from v4.payment_methods where bot_id = $1 and kind <> 'transfer' order by kind",
      [BOT],
    );
    expect(rows.rows).toEqual([
      { kind: "apipay", country: null, currency: "KZT" },
      { kind: "prodamus", country: null, currency: "KZT" },
    ]);
  });

  it("описание, фото по порядку, физический товар и остаток склада", async () => {
    const rows = (
      await pg.query<{
        description: string;
        photo_paths: string[];
        physical: boolean;
        track_stock: boolean;
      }>("select description, photo_paths, physical, track_stock from v4.products where id = $1", [
        P3,
      ])
    ).rows;
    expect(rows).toEqual([
      {
        description: "Соевый воск, 40 часов",
        photo_paths: ["candle-1.jpg", "candle-2.jpg"],
        physical: true,
        track_stock: true,
      },
    ]);
    const stock = (
      await pg.query<{ n: number }>(
        "select sum(delta)::int n from v4.stock_moves where bot_id = $1 and product_id = $2",
        [BOT, P3],
      )
    ).rows[0]!.n;
    expect(stock).toBe(7);
    const digital = (
      await pg.query<{ physical: boolean }>("select physical from v4.products where id = $1", [P1])
    ).rows[0]!;
    expect(digital.physical).toBe(false);
    const usd = await pg.query("select 1 from v4.products where id = $1", [P4]);
    expect(usd.rows).toEqual([]);
  });

  it("магазин цветов: каждый товар — вещь, признак один, у товара (3.5)", async () => {
    const FLOW = "f10e0000-0000-4000-8000-000000000001";
    const ROSE = "f10e0000-0000-4000-8000-0000000000a1";
    await pg.query(
      "insert into public.bots (id, settings, vertical) values ($1, '{}', 'flowers')",
      [FLOW],
    );
    await pg.query(
      "insert into public.products (id, bot_id, name, price, currency, is_active) values ($1, $2, 'Розы', 15000, 'KZT', true)",
      [ROSE, FLOW],
    );
    await pg.query("select v4.copy_from_public($1)", [FLOW]);
    const r = await pg.query<{ physical: boolean }>(
      "select physical from v4.products where id = $1",
      [ROSE],
    );
    expect(r.rows).toEqual([{ physical: true }]);
  });

  it("цены, файлы по языку, вариант и часовой пояс как в v3", async () => {
    const q = async <T>(sql: string, args: unknown[] = []) =>
      (await pg.query<T & Record<string, unknown>>(sql, args)).rows;
    expect(await q("select timezone from v4.shops where bot_id = $1", [BOT])).toEqual([
      { timezone: "Asia/Almaty" },
    ]);
    expect(
      await q("select currency, amount_minor::int from v4.product_prices where product_id = $1", [
        P1,
      ]),
    ).toEqual([{ currency: "RUB", amount_minor: 49000 }]);
    expect(
      await q("select variant_label, base_price_minor::int from v4.products where id = $1", [V1]),
    ).toEqual([{ variant_label: "5 класс", base_price_minor: 170000 }]);
    expect((await q("select status from v4.products where id = $1", [P2]))[0]).toEqual({
      status: "archived",
    });
    const kk = await q<{ storage_path: string }>(
      "select storage_path from v4.files_for($1, $2, 'kk')",
      [BOT, P1],
    );
    expect(kk.map((f) => f.storage_path)).toEqual(["kop/5-kk.pdf"]);
    const en = await q<{ storage_path: string }>(
      "select storage_path from v4.files_for($1, $2, 'en')",
      [BOT, P1],
    );
    expect(en).toHaveLength(3);
  });

  it("VIP: участник вне основного бота получает покупателя и доступ до своего срока", async () => {
    const rows = (
      await pg.query<{ external_id: string; ends_in_days: number }>(
        `select bc.external_id, round(extract(epoch from a.ends_at - now()) / 86400)::int ends_in_days
         from v4.access a join v4.buyer_channels bc on bc.buyer_id = a.buyer_id and bc.channel = 'telegram'
         where a.bot_id = $1 and a.kind = 'club' order by bc.external_id`,
        [BOT],
      )
    ).rows;
    expect(rows).toEqual([
      { external_id: "555", ends_in_days: 20 },
      { external_id: "777", ends_in_days: 25 },
    ]);
  });

  it("VIP: группа VIP — чат клуба (дальше её ведёт основной бот), в отчёте club_chat", async () => {
    const r = await copy();
    expect((r as unknown as { club_chat: string }).club_chat).toBe("-1001234567890");
    const chats = (
      await pg.query<{ club_chat_id: string | null }>(
        "select club_chat_id from v4.products where bot_id = $1 and kind = 'club'",
        [BOT],
      )
    ).rows;
    expect(chats).toEqual([{ club_chat_id: "-1001234567890" }]);
  });

  it("переписка и аккаунт Zernio переносятся в канал покупателя (нужны для выдачи в Direct)", async () => {
    const rows = (
      await pg.query<{
        channel: string;
        conversation_id: string | null;
        account_id: string | null;
      }>(
        "select channel, conversation_id, account_id from v4.buyer_channels where bot_id = $1 order by channel",
        [BOT],
      )
    ).rows;
    expect(rows.find((r) => r.channel === "instagram")?.conversation_id).toBe("conv-ig-1");
    expect(rows.find((r) => r.channel === "instagram")?.account_id).toBe("acc-ig-2");
    expect(rows.find((r) => r.channel === "telegram")?.conversation_id).toBeNull();
  });

  it("заказ v3 «Все языки» открывает файлы на всех языках (165), повтор безопасен", async () => {
    await pg.query("update public.orders set delivery_lang_choice = 'all' where id = 3");
    const carried = async () =>
      (await pg.query<{ n: number }>("select v4.carry_all_langs_from_public($1) n", [BOT])).rows[0]!
        .n;
    expect(await carried()).toBe(1);
    expect(await carried()).toBe(0);
    const flags = (
      await pg.query<{ all_langs: boolean; n: number }>(
        "select all_langs, count(*)::int n from v4.access where bot_id = $1 and kind = 'file' group by all_langs order by all_langs",
        [BOT],
      )
    ).rows;
    expect(flags).toEqual([
      { all_langs: false, n: 1 },
      { all_langs: true, n: 1 },
    ]);
    await pg.query("update public.orders set delivery_lang_choice = null where id = 3");
  });

  it("файлы вариантов v3 (variant_materials) — у варианта, по id или названию (166)", async () => {
    await pg.query(
      `insert into public.app_settings (bot_id, key, value) values
        ($1, $2, $3), ($1, 'variant_materials:' || $4, 'не json'), ($5, $2, $3)`,
      [
        BOT,
        `variant_materials:${P1}`,
        JSON.stringify({
          "5 КЛАСС ": { filePath: "kop/v5.pdf", fileName: "5 класс.pdf" },
          [V1]: { filePath: "kop/v5-kk.pdf", fileName: null, language: "kk" },
          "вариант удалён": { filePath: "kop/old.pdf" },
          пусто: { filePath: " " },
        }),
        P2,
        OTHER,
      ],
    );
    const carry = async () =>
      (
        await pg.query<{ r: Record<string, number> }>(
          "select v4.carry_variant_files_from_public($1) r",
          [BOT],
        )
      ).rows[0]!.r;
    // Как v3: у варианта один файл — по id; запись по названию лишняя.
    expect(await carry()).toEqual({ copied: 1, unmatched: 2, bad: 1 });
    expect(await carry()).toEqual({ copied: 0, unmatched: 2, bad: 1 });
    const files = (
      await pg.query<{ language: string | null; storage_path: string; file_name: string }>(
        "select language, storage_path, file_name from v4.product_files where bot_id = $1 and product_id = $2 order by storage_path",
        [BOT, V1],
      )
    ).rows;
    expect(files).toEqual([
      { language: "kk", storage_path: "kop/v5-kk.pdf", file_name: "kop/v5-kk.pdf" },
    ]);
    // Без записи по id файл находится по названию без учёта регистра.
    await pg.query("delete from v4.product_files where bot_id = $1 and product_id = $2", [BOT, V1]);
    await pg.query(
      "update public.app_settings set value = (value::jsonb - $2)::text where bot_id = $1 and key = $3",
      [BOT, V1, `variant_materials:${P1}`],
    );
    expect(await carry()).toEqual({ copied: 1, unmatched: 1, bad: 1 });
    const byName = await pg.query<{ storage_path: string }>(
      "select storage_path from v4.product_files where bot_id = $1 and product_id = $2",
      [BOT, V1],
    );
    expect(byName.rows).toEqual([{ storage_path: "kop/v5.pdf" }]);
    await pg.query("delete from public.app_settings where key like 'variant_materials:%'");
  });

  it("чужой магазин и public не тронуты", async () => {
    expect(
      (await pg.query("select 1 from v4.buyers where bot_id = $1", [OTHER])).rows,
    ).toHaveLength(0);
    expect(
      (await pg.query<{ n: number }>("select count(*)::int n from public.bot_users")).rows[0]!.n,
    ).toBe(5);
  });
});
