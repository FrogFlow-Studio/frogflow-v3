/** Магазины на Pro и Basic для выбора канала (pro-channel.spec.ts). */
import * as F from "../fixtures.ts";
import type { StubDb } from "../pg-stub.ts";
import { add, encrypt, hash } from "./util.ts";

export function seedProChannel(db: StubDb, now: string) {
  const shops = Object.values(F.PROCH_SHOPS).flatMap((s) => [
    { ...s.pro, tier: "pro" },
    { ...s.basic, tier: "basic" },
  ]);
  shops.forEach((s, i) => {
    const pro = s.tier === "pro";
    add(db, "bots", [
      {
        id: s.id,
        bot_name: s.name,
        status: "active",
        vertical: "digital",
        modules: { shop: true, instagram: pro, dm_shop: pro },
        settings: {
          served_by: "v2",
          default_locale: "ru",
          slug: s.slug,
          telegram: { username: `e2e_proch${i}_bot`, webhook_ok: true },
          admin: { username: s.login, password_hash: hash(F.PROCH_PASSWORD) },
          billing: { plan: `digital.${s.tier}`, connection_paid_at: now },
        },
        paused_message: null,
        owner_telegram_id: 500000920 + i,
        owner_name: "Продавец",
        app_url: null,
        archived_at: null,
        bot_token: encrypt(`70000092${i}:E2E-proch-token`, F.SECRETS_KEY),
        subscription_plan: s.tier,
        subscription_expires_at: null,
        created_at: now,
      },
    ]);
    add(db, "app_settings", [{ bot_id: s.id, key: "shop_name", value: s.name, updated_at: now }]);
  });
}
