import type { Db } from "@/core/db/client.server";
import { serverFailure } from "@/lib/server-failure";
import { checkSpec } from "./check";
import { toStored } from "./spec/order";
import type { BotSpec, Issue } from "./spec";
import { pageAll } from "@/core/db/page";
import { builderDb } from "./db";
import type { Row } from "./engine";

export type PublishResult = { ok: true; version: number } | { ok: false; issues: Issue[] };

/**
 * Сохраняет новую версию описания бота после проверки. Клиентам она видна, только когда её
 * номер записан в settings.builder.live_version (patchTenantSettings); откат — прежний номер.
 * db — service_role: ключ арендатора описание менять не может.
 */
export async function publishSpec(
  db: Db,
  botId: string,
  input: unknown,
  by: string | null,
): Promise<PublishResult> {
  const checked = checkSpec(input);
  if (!checked.ok) return checked;
  await syncStartRows(db, botId, checked.spec);
  const { data, error } = await builderDb(db).rpc("publish", {
    p_bot: botId,
    p_spec: toStored(checked.spec) as unknown as BotSpec,
    p_by: by,
  });
  if (error) throw serverFailure(`Конструктор, публикация: ${error.message}`);
  return { ok: true, version: Number(data) };
}

/** Порядок ключей у jsonb свой, поэтому строки сравниваем без него. */
const rowKey = (r: Row) =>
  JSON.stringify(Object.entries(r).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

/** Что сделать со строками таблицы, чтобы изменения описания дошли до живых данных. */
export function diffRows(before: Row[], after: Row[]) {
  const old = new Set(before.map(rowKey));
  const now = new Set(after.map(rowKey));
  const removed = before.filter((r) => !now.has(rowKey(r)));
  const added = after.filter((r) => !old.has(rowKey(r)));
  const changed: Array<{ from: Row; to: Row }> = [];
  for (const from of [...removed]) {
    // Та же строка с новой ценой: совпадает хотя бы одно непустое поле, лучше всего больше.
    const same = (to: Row) =>
      Object.entries(from).filter(([k, v]) => v !== null && v !== "" && to[k] === v).length;
    const to = added.reduce<Row | null>(
      (best, r) => (same(r) > (best ? same(best) : 0) ? r : best),
      null,
    );
    if (!to) continue;
    changed.push({ from, to });
    removed.splice(removed.indexOf(from), 1);
    added.splice(added.indexOf(to), 1);
  }
  return { removed, added, changed };
}

/**
 * Начальные строки новой таблицы кладёт функция publish, а у прежних таблиц живут записи.
 * Просьба «подними цену стрижки» меняет строку описания: переносим её в записи. Трогаем только
 * записи, которые остались точно такими, как в прошлом описании: исправленное владельцем и
 * заявки клиентов не меняются. Повтор после сбоя ничего не удваивает.
 */
async function syncStartRows(db: Db, botId: string, spec: BotSpec): Promise<void> {
  const b = builderDb(db);
  const fail = (e: { message: string }) =>
    serverFailure(`Конструктор, строки таблиц: ${e.message}`);
  const last = await b
    .from("versions")
    .select("spec")
    .eq("bot_id", botId)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (last.error) throw fail(last.error);
  if (!last.data) return;
  const before = (last.data.spec as BotSpec).tables;
  for (const [table, def] of Object.entries(spec.tables)) {
    const { removed, added, changed } = diffRows(
      (before[table]?.rows ?? []) as Row[],
      (def.rows ?? []) as Row[],
    );
    if (!removed.length && !added.length && !changed.length) continue;
    if (!before[table]) {
      // Таблицы не было в прошлой версии. Если не было никогда, строки положит publish.
      const ever = await b
        .from("versions")
        .select("version")
        .eq("bot_id", botId)
        .not(`spec->tables->${table}`, "is", null)
        .limit(1);
      if (ever.error) throw fail(ever.error);
      if (!ever.data.length) continue;
    }
    const records = await pageAll<{ id: number; data: Row }>(
      (from, to) =>
        b
          .from("records")
          .select("id, data")
          .eq("bot_id", botId)
          .eq("table_key", table)
          .order("id")
          .range(from, to),
      "Конструктор, строки таблиц",
    );
    const byKey = new Map(records.map((r) => [rowKey(r.data), r.id]));
    for (const { from, to } of changed) {
      const id = byKey.get(rowKey(from));
      if (id === undefined) continue;
      const { error } = await b
        .from("records")
        .update({ data: to })
        .eq("bot_id", botId)
        .eq("id", id);
      if (error) throw fail(error);
    }
    for (const r of removed) {
      const id = byKey.get(rowKey(r));
      if (id === undefined) continue;
      const { error } = await b.from("records").delete().eq("bot_id", botId).eq("id", id);
      if (error) throw fail(error);
    }
    const fresh = added.filter((r) => !byKey.has(rowKey(r)));
    if (fresh.length) {
      const { error } = await b
        .from("records")
        .insert(fresh.map((data) => ({ bot_id: botId, table_key: table, data })));
      if (error) throw fail(error);
    }
  }
}
