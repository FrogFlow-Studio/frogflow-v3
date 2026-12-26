/** Магазины с открытым разделом «Свой бот» на бесплатной неделе и один без раздела (builder.spec.ts). */
import * as F from "../fixtures.ts";
import type { Row, StubDb } from "../pg-stub.ts";
import { add, encrypt, hash } from "./util.ts";

export function seedBuilder(db: StubDb, now: string) {
  const trialUntil = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  const shops = [
    ...Object.values(F.BUILDER_SHOPS),
    F.BUILDER_OFF,
    ...Object.values(F.BUILDER_BLANK),
    ...Object.values(F.BUILDER_LOGIC),
  ];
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

  // builder.publish (migrations/27-1-builder.sql): новая версия описания, начальные строки —
  // только в таблицы, которых у бота раньше не было.
  db.rpc.publish = (d, args) => {
    const bot = String(args.p_bot);
    const spec = (args.p_spec ?? {}) as Row;
    const versions = (d.tables.versions ??= []).filter((v) => v.bot_id === bot);
    const version = Math.max(0, ...versions.map((v) => Number(v.version))) + 1;
    const had = (key: string) =>
      versions.some((v) => key in (((v.spec as Row)?.tables ?? {}) as Row));
    const records = (d.tables.records ??= []);
    let id = Math.max(0, ...records.map((r) => Number(r.id)));
    for (const [key, def] of Object.entries((spec.tables ?? {}) as Record<string, Row>)) {
      if (had(key)) continue;
      for (const data of (def.rows ?? []) as Row[])
        records.push({ id: ++id, bot_id: bot, table_key: key, data, created_at: now });
    }
    d.tables.versions.push({
      bot_id: bot,
      version,
      spec,
      created_at: new Date().toISOString(),
      created_by: args.p_by ?? null,
    });
    return version;
  };
}
