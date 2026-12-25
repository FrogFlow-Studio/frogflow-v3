/** Магазины с открытым разделом «Свой бот» на бесплатной неделе и один без раздела (builder.spec.ts). */
import * as F from "../fixtures.ts";
import type { StubDb } from "../pg-stub.ts";
import { add, encrypt, hash } from "./util.ts";

export function seedBuilder(db: StubDb, now: string) {
  const trialUntil = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  const shops = [...Object.values(F.BUILDER_SHOPS), F.BUILDER_OFF];
  shops.forEach((s, i) => {
    add(db, "bots", [
      {
        id: s.id,
        bot_name: s.name,
        status: "active",
        vertical: "digital",
        modules: { shop: true },
        settings: {
          served_by: "v2",
          default_locale: "ru",
          slug: s.slug,
          telegram: { username: `e2e_builder${i}_bot`, webhook_ok: true },
          admin: { username: s.login, password_hash: hash(F.BUILDER_PASSWORD) },
          billing: { plan: "digital.basic", trial_until: trialUntil },
          builder_on: s !== F.BUILDER_OFF,
        },
        paused_message: null,
        owner_telegram_id: 500000960 + i,
        owner_name: "Продавец",
        app_url: null,
        archived_at: null,
        bot_token: encrypt(`70000096${i}:E2E-builder-token`, F.SECRETS_KEY),
        subscription_plan: "basic",
        subscription_expires_at: null,
        created_at: now,
      },
    ]);
    add(db, "app_settings", [{ bot_id: s.id, key: "shop_name", value: s.name, updated_at: now }]);
  });
}
