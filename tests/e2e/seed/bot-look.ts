/** «Внешний вид бота» (bot-look.spec.ts): магазин с модулем «Мультиязычность». */
import * as F from "../fixtures.ts";
import type { StubDb } from "../pg-stub.ts";
import { add, encrypt, hash } from "./util.ts";

export function seedBotLook(db: StubDb, now: string) {
  add(db, "bots", [
    {
      id: F.LOOK_SHOP_ID,
      bot_name: F.LOOK_SHOP_NAME,
      status: "active",
      vertical: "digital",
      modules: { shop: true, dashboard: true, multi_language: true, legal_docs: true },
      settings: {
        served_by: "v2",
        default_locale: "ru",
        slug: "e2e-look",
        telegram: { username: "e2e_look_bot", webhook_ok: true },
        admin: { username: F.LOOK_SELLER_LOGIN, password_hash: hash(F.LOOK_SELLER_PASSWORD) },
      },
      paused_message: null,
      owner_telegram_id: 500000471,
      owner_name: "Продавец ароматов",
      app_url: null,
      archived_at: null,
      bot_token: encrypt("700000471:E2E-look-token", F.SECRETS_KEY),
      subscription_plan: "business",
      subscription_expires_at: null,
      created_at: now,
    },
  ]);
  add(db, "app_settings", [
    { bot_id: F.LOOK_SHOP_ID, key: "shop_name", value: F.LOOK_SHOP_NAME, updated_at: now },
  ]);
}
