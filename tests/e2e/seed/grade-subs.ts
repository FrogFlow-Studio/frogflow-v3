/**
 * «Классы и недели» (grade-subs.spec.ts): магазин с модулем подписок по классам
 * (settings.grade_subs), четверть идёт с прошлой недели, три товара на 1 класс,
 * файлы в двух клетках и один подписчик с оплаченным месяцем.
 */
import * as F from "../fixtures.ts";
import type { StubDb } from "../pg-stub.ts";
import { add, encrypt, hash, nulls } from "./util.ts";

/** Понедельник прошлой недели (UTC), YYYY-MM-DD. */
function lastMonday(now: string): string {
  const d = new Date(now);
  const back = ((d.getUTCDay() + 6) % 7) + 7;
  return new Date(d.getTime() - back * 86_400_000).toISOString().slice(0, 10);
}

/** Группа «Несколько ботов»: магазин подписок и основной магазин одного продавца. */
const GROUP = "e2e9c500-0000-4000-8000-0000000000ff";

export function seedGradeSubs(db: StubDb, now: string) {
  const own = <T extends object>(r: T) => ({ bot_id: F.GS_SHOP_ID, ...r });
  add(db, "bots", [
    {
      id: F.GS_SHOP_ID,
      bot_name: F.GS_SHOP_NAME,
      status: "active",
      vertical: "digital",
      modules: { shop: true, dashboard: true, multi_bot: true },
      settings: {
        served_by: "v2",
        default_locale: "ru",
        slug: "e2e-grade-subs",
        grade_subs: true,
        multi_bot: { group: GROUP },
        telegram: { username: "e2e_gs_bot", webhook_ok: true },
        admin: { username: F.GS_SELLER_LOGIN, password_hash: hash(F.GS_SELLER_PASSWORD) },
      },
      paused_message: null,
      owner_telegram_id: 500000951,
      owner_name: "Анастасия Е2Е",
      app_url: null,
      archived_at: null,
      bot_token: encrypt("700000951:E2E-gs-token", F.SECRETS_KEY),
      subscription_plan: "business",
      subscription_expires_at: null,
      created_at: now,
    },
  ]);
  const config = {
    openTime: "08:00",
    quarters: [{ id: "q3", title: "3 четверть", start: lastMonday(now), weeks: 9, holidays: [5] }],
    classes: [
      {
        id: "c1",
        title: "1 класс",
        open: true,
        subjects: [
          { id: "s1", title: "Математика" },
          { id: "s2", title: "Русский язык" },
          { id: "s3", title: "Познание мира" },
        ],
        products: {
          week: F.GS_PRODUCT_IDS[0],
          month: F.GS_PRODUCT_IDS[1],
          quarter: F.GS_PRODUCT_IDS[2],
        },
      },
      { id: "c2", title: "2 класс", open: false, subjects: [], products: {} },
    ],
  };
  const file = (name: string, n: number) => ({
    path: `${F.GS_SHOP_ID}/${String(n).padStart(24, "0")}.pdf`,
    name,
    size: 1000,
  });
  add(db, "app_settings", [
    own({ key: "shop_name", value: F.GS_SHOP_NAME, updated_at: now }),
    own({ key: "grade_subs", value: JSON.stringify(config), updated_at: now }),
    own({
      key: "gsub_m:c1:s1:q3:1",
      value: JSON.stringify({ files: [file("Сложение до 10.pdf", 1)], links: [] }),
      updated_at: now,
    }),
    own({
      key: "gsub_m:c1:s1:q3:2",
      value: JSON.stringify({
        files: [file("Сложение до 20.pdf", 2), file("Задачи.pdf", 3)],
        links: [{ title: "Видеоразбор", url: "https://youtu.be/e2e" }],
      }),
      updated_at: now,
    }),
  ]);
  const price = [2000, 7000, 15000];
  add(
    db,
    "products",
    F.GS_PRODUCT_IDS.map((id, i) =>
      own({
        id,
        name: F.GS_PRODUCT_NAMES[i],
        description: "Подписка на материалы 1 класса.",
        price: price[i],
        currency: "KZT",
        country_prices: {},
        is_active: true,
        category_ids: [],
        category_id: null,
        fulfillment_kind: "digital",
        stock_quantity: null,
        lead_time_days: null,
        ...nulls([
          "file_path",
          "file_name",
          "file_path_kz",
          "file_name_kz",
          "file_url_kz",
          "rating_avg",
        ]),
        file_url: "https://t.me/e2e_gs_bot?start=gs",
        rating_count: 0,
        sort_order: i,
        created_at: now,
      }),
    ),
  );
  add(db, "bot_users", [
    own({
      user_key: "tg_595959",
      platform: "telegram",
      telegram_id: 595959,
      first_name: F.GS_BUYER_NAME,
      last_name: null,
      username: "aigerim_e2e",
      language_code: "ru",
      contact_phone: null,
      email: null,
      loyalty_points: 0,
      opt_out: false,
      state: {},
      metadata: {},
      created_at: now,
      updated_at: now,
    }),
  ]);
  add(db, "orders", [
    own({
      id: 95901,
      order_no: 1,
      display_no: null,
      status: "delivered",
      platform: "telegram",
      telegram_id: 595959,
      user_key: "tg_595959",
      display_name: F.GS_BUYER_NAME,
      username: null,
      total: 7000,
      currency: "KZT",
      fulfillment_kind: "digital",
      created_at: now,
      updated_at: now,
    }),
  ]);
  add(db, "order_items", [
    own({
      id: "e2e9c500-0000-4000-8000-0000000000b1",
      order_id: 95901,
      product_id: F.GS_PRODUCT_IDS[1],
      product_variant_id: null,
      name_snapshot: F.GS_PRODUCT_NAMES[1],
      quantity: 1,
      price_snapshot: 7000,
    }),
  ]);

  // Основной магазин той же группы: тот же покупатель купил и здесь (общая аналитика).
  const main = <T extends object>(r: T) => ({ bot_id: F.GS_MAIN_ID, ...r });
  add(db, "bots", [
    {
      id: F.GS_MAIN_ID,
      bot_name: F.GS_MAIN_NAME,
      status: "active",
      vertical: "digital",
      modules: { shop: true, dashboard: true, multi_bot: true },
      settings: {
        served_by: "v2",
        default_locale: "ru",
        slug: "e2e-grade-main",
        multi_bot: { group: GROUP },
      },
      paused_message: null,
      owner_telegram_id: 500000951,
      owner_name: "Анастасия Е2Е",
      app_url: null,
      archived_at: null,
      bot_token: encrypt("700000952:E2E-gs-main-token", F.SECRETS_KEY),
      subscription_plan: "business",
      subscription_expires_at: null,
      created_at: now,
    },
  ]);
  add(db, "app_settings", [main({ key: "shop_name", value: F.GS_MAIN_NAME, updated_at: now })]);
  add(db, "bot_users", [
    main({
      user_key: "tg_595959",
      platform: "telegram",
      telegram_id: 595959,
      first_name: F.GS_BUYER_NAME,
      last_name: null,
      username: "aigerim_e2e",
      language_code: "ru",
      contact_phone: null,
      email: null,
      loyalty_points: 0,
      opt_out: false,
      state: {},
      metadata: {},
      created_at: now,
      updated_at: now,
    }),
  ]);
  add(db, "orders", [
    main({
      id: 95902,
      order_no: 1,
      display_no: null,
      status: "delivered",
      platform: "telegram",
      telegram_id: 595959,
      user_key: "tg_595959",
      display_name: F.GS_BUYER_NAME,
      username: null,
      total: 5000,
      currency: "KZT",
      fulfillment_kind: "digital",
      created_at: now,
      updated_at: now,
    }),
  ]);
}
