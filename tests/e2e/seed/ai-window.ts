/** ИИ-окно (ai-window.spec.ts): магазин «ИИ-окно» с ИИ-балансом и одним промокодом. */
import * as F from "../fixtures.ts";
import type { StubDb } from "../pg-stub.ts";
import { add, encrypt, hash } from "./util.ts";

const own = <T extends object>(r: T) => ({ bot_id: F.AIWIN_SHOP_ID, ...r });

export function seedAiWindow(db: StubDb, now: string) {
  add(db, "bots", [
    {
      id: F.AIWIN_SHOP_ID,
      bot_name: F.AIWIN_SHOP_NAME,
      status: "active",
      vertical: "digital",
      modules: { shop: true, dashboard: true, coupons: true },
      settings: {
        served_by: "v2",
        default_locale: "ru",
        slug: F.AIWIN_SHOP_SLUG,
        telegram: { username: "e2e_aiwin_bot", webhook_ok: true },
        admin: { username: F.AIWIN_SELLER_LOGIN, password_hash: hash(F.AIWIN_SELLER_PASSWORD) },
      },
      paused_message: null,
      owner_telegram_id: 500000912,
      owner_name: "Продавец ИИ-окно",
      app_url: null,
      archived_at: null,
      bot_token: encrypt("700000912:E2E-aiwin-token", F.SECRETS_KEY),
      subscription_plan: "business",
      subscription_expires_at: null,
      created_at: now,
    },
  ]);
  add(db, "app_settings", [
    own({ key: "shop_name", value: F.AIWIN_SHOP_NAME, updated_at: now }),
    own({ key: "ai_balance", value: JSON.stringify({ usd: 5 }), updated_at: now }),
  ]);
  add(
    db,
    "promo_codes",
    Object.values(F.AIWIN_PROMOS).map((p) =>
      own({
        id: p.id,
        code: p.code,
        discount_type: "percent",
        discount_value: 10,
        used_count: 0,
        max_uses: null,
        valid_until: null,
        is_active: true,
        created_at: now,
      }),
    ),
  );
}
