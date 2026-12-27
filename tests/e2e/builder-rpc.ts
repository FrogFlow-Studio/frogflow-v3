/** Раздел builder в подставной базе: ключи, значения по умолчанию и функции из migrations/27-1-builder.sql. */
import type { Row, StubDb } from "./pg-stub.ts";

const table = (db: StubDb, name: string) => (db.tables[name] ??= []);
const nextId = (db: StubDb) => Math.max(0, ...table(db, "records").map((r) => Number(r.id))) + 1;
const refOf = (data: unknown) => {
  const id = (data as Row | null)?.id;
  return id === undefined || id === null ? null : String(id).slice(0, 200);
};

export function builderRpc(db: StubDb) {
  const own = (d: StubDb, name: string, bot: string | null) =>
    table(d, name).filter((r) => r.bot_id === bot);
  const record = (d: StubDb, bot: unknown, key: unknown, data: unknown) =>
    table(d, "records").push({
      id: nextId(d),
      bot_id: bot,
      table_key: key,
      data,
      ref: refOf(data),
      created_at: new Date().toISOString(),
    });
  for (const r of table(db, "records")) r.ref ??= refOf(r.data);

  Object.assign(db.unique, {
    conversations: [["bot_id", "chat_id"]],
    claims: [["bot_id", "key"]],
    jobs: [["bot_id", "key"]],
    versions: [["bot_id", "version"]],
  });
  db.defaults.records = (row, d) => ({
    id: nextId(d),
    ref: refOf(row.data),
    created_at: new Date().toISOString(),
  });
  db.after.records = (row) => void (row.ref = refOf(row.data));

  // Запись события: целиком или никак.
  db.rpc.commit_event = (d, a, bot) => {
    const conv = a.p_conv as Row;
    const was = own(d, "conversations", bot).find((c) => c.chat_id === a.p_chat);
    if (a.p_expected === null ? was : !was || was.rev !== a.p_expected) return false;
    const next = {
      lang: conv.lang,
      waiting: conv.waiting ?? null,
      mode: conv.mode,
      vars: conv.vars,
      rev: conv.rev,
      updated_at: new Date().toISOString(),
    };
    if (was) Object.assign(was, next);
    else table(d, "conversations").push({ bot_id: bot, chat_id: a.p_chat, ...next });
    for (const r of a.p_rows as Row[]) record(d, bot, r.table, r.row);
    for (const u of a.p_updates as Row[])
      for (const r of own(d, "records", bot))
        if (r.table_key === u.table && refOf(r.data) === u.id)
          r.data = { ...(r.data as Row), ...(u.set as Row) };
    for (const j of a.p_jobs as Array<{ op: string; key?: string; job?: Row }>) {
      const key = j.op === "put" ? j.job!.key : j.key;
      d.tables.jobs = table(d, "jobs").filter((x) => x.bot_id !== bot || x.key !== key);
      if (j.op === "put")
        d.tables.jobs.push({
          bot_id: bot,
          key,
          chat_id: j.job!.chatId,
          step: j.job!.step,
          at: j.job!.at,
        });
    }
    return true;
  };

  db.rpc.claim_key = (d, a, bot) => {
    const held = own(d, "claims", bot).find((c) => c.key === a.p_key);
    if (held) return held.owner === a.p_owner ? "mine" : "taken";
    table(d, "claims").push({
      bot_id: bot,
      key: a.p_key,
      owner: a.p_owner,
      created_at: new Date().toISOString(),
    });
    return "claimed";
  };
  db.rpc.claimed_keys = (d, a, bot) =>
    own(d, "claims", bot)
      .map((c) => String(c.key))
      .filter((k) => k.startsWith(String(a.p_prefix)))
      .sort();
  db.rpc.next_seq = (d, a, bot) => {
    let s = own(d, "seqs", bot).find((x) => x.name === a.p_name);
    if (!s) table(d, "seqs").push((s = { bot_id: bot, name: a.p_name, value: 0 }));
    return (s.value = Number(s.value) + 1);
  };

  // builder.publish (migrations/27-1-builder.sql): новая версия описания, начальные строки —
  // только в таблицы, которых у бота раньше не было.
  db.rpc.publish = (d, args) => {
    const bot = String(args.p_bot);
    const spec = (args.p_spec ?? {}) as Row;
    const versions = (d.tables.versions ??= []).filter((v) => v.bot_id === bot);
    const version = Math.max(0, ...versions.map((v) => Number(v.version))) + 1;
    const had = (key: string) =>
      versions.some((v) => key in (((v.spec as Row)?.tables ?? {}) as Row));
    for (const [key, def] of Object.entries((spec.tables ?? {}) as Record<string, Row>)) {
      if (had(key)) continue;
      for (const data of (def.rows ?? []) as Row[]) record(d, bot, key, data);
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
