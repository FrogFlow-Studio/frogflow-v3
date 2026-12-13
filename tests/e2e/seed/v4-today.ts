/**
 * «Сегодня (v4)» (v4-today.spec.ts): два магазина v3 с входом продавца и их данные в
 * схеме v4 подставной базы: товар, покупатель, заказ и чек на проверке (дело
 * receipt_review открывает триггер на событии receipt_submitted, как в проде).
 */
import * as F from "../fixtures.ts";
import type { StubDb } from "../pg-stub.ts";
import { add, encrypt, hash } from "./util.ts";

export function seedV4Today(db: StubDb, now: string) {
  F.V4T_SHOP_IDS.forEach((botId, i) => {
    add(db, "bots", [
      {
        id: botId,
        bot_name: F.V4T_SHOP_NAMES[i],
        status: "active",
        vertical: "digital",
        modules: {
          shop: true,
          dashboard: true,
          notify_in_bot: true,
          review_request: true,
          winback: true,
          quiz: true,
          helpdesk: true,
          courier: true,
          crm_pipeline: true,
          limited_offers: true,
        },
        settings: {
          served_by: "v2",
          default_locale: "ru",
          slug: `e2e-v4t-${i}`,
          telegram: { username: `e2e_v4t_${i}_bot`, webhook_ok: true },
          admin: { username: F.V4T_SELLER_LOGINS[i], password_hash: hash(F.V4T_SELLER_PASSWORD) },
        },
        paused_message: null,
        owner_telegram_id: 500000041 + i,
        owner_name: "Продавец v4",
        app_url: null,
        archived_at: null,
        bot_token: encrypt(`70000004${i}:E2E-v4t-token`, F.SECRETS_KEY),
        subscription_plan: "business",
        subscription_expires_at: null,
        created_at: now,
      },
    ]);
    add(db, "app_settings", [
      { bot_id: botId, key: "shop_name", value: F.V4T_SHOP_NAMES[i], updated_at: now },
    ]);
    db.v4.bots.add(botId);
    db.v4.sql.push(`
      do $seed$
      declare
        b uuid := '${botId}';
        prod uuid;
        buyer uuid;
        o v4.orders;
      begin
        insert into v4.shops (bot_id, base_currency) values (b, 'KZT');
        prod := v4.save_product(p_bot_id => b, p_title => '${F.V4T_PRODUCT_TITLE}',
          p_kind => 'file', p_price_minor => ${F.V4T_PRICE_MINOR});
        buyer := v4.touch_buyer(p_bot_id => b, p_channel => 'telegram',
          p_external_id => '60000004${i}', p_country => 'KZ', p_name => 'Айгерим');
        o := v4.place_order(p_bot_id => b, p_buyer_id => buyer, p_country => 'KZ',
          p_product_ids => array[prod], p_created_by => 'bot');
        perform v4.submit_receipt(p_bot_id => b, p_order_id => o.id,
          p_storage_path => 'receipts/e2e-${i}.jpg', p_fingerprint => repeat('${i}', 64));
        -- Обращение (127) без дела передачи: «Сегодня» не меняется.
        perform v4.open_ticket(b, buyer, null, 'Где мой заказ?', 'bot');
      end $seed$;
    `);
  });
}
