/**
 * Магазин на v4 (v4-live.spec.ts): строка bots с served_by = "v4" и его данные в схеме
 * v4 подставной базы — товар с фото, перевод на Kaspi. Фото лежит в бакете
 * product-images под префиксом магазина, как после загрузки из панели.
 */
import * as F from "../fixtures.ts";
import type { StubDb } from "../pg-stub.ts";
import { add, encrypt, hash } from "./util.ts";

/** PNG 1×1: /api/img отдаёт его как есть. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

export function seedV4Live(db: StubDb, now: string) {
  const b = F.V4L_SHOP_ID;
  add(db, "bots", [
    {
      id: b,
      bot_name: F.V4L_SHOP_NAME,
      status: "active",
      vertical: "digital",
      modules: { shop: true, dashboard: true, notify_in_bot: true, crm_integration: true },
      settings: {
        served_by: "v4",
        default_locale: "ru",
        slug: "e2e-v4-live",
        telegram: { username: "e2e_v4_live_bot", webhook_ok: true },
        admin: { username: F.V4L_SELLER_LOGIN, password_hash: hash(F.V4L_SELLER_PASSWORD) },
      },
      paused_message: null,
      owner_telegram_id: F.V4L_OWNER_TG,
      owner_name: "Продавец v4",
      app_url: null,
      archived_at: null,
      bot_token: encrypt(F.V4L_TOKEN, F.SECRETS_KEY),
      subscription_plan: "business",
      subscription_expires_at: null,
      created_at: now,
    },
  ]);
  add(db, "app_settings", [
    { bot_id: b, key: "shop_name", value: F.V4L_SHOP_NAME, updated_at: now },
  ]);
  db.storage.set(`product-images/${b}/${F.V4L_PHOTO}`, { body: PNG, type: "image/png" });
  db.v4.bots.add(b);
  db.v4.sql.push(`
    do $seed$
    declare
      b uuid := '${b}';
      prod uuid;
    begin
      insert into v4.shops (bot_id, base_currency) values (b, 'KZT');
      insert into v4.payment_methods (bot_id, kind, country, currency, details)
        values (b, 'transfer', 'KZ', 'KZT', '${F.V4L_KASPI}');
      prod := v4.save_product(p_bot_id => b, p_title => '${F.V4L_PRODUCT_TITLE}',
        p_kind => 'file', p_price_minor => 990000);
      perform v4.set_product_photos(b, prod, array[b::text || '/${F.V4L_PHOTO}']);
    end $seed$;
  `);
}
