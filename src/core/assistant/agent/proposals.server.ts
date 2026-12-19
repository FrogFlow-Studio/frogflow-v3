import { serviceDb } from "@/core/db/client.server";
import { serverFailure } from "@/lib/server-failure";
import type { ConfirmKind } from "./policy";

/**
 * Предложения помощника, ждущие «Да» (4 случая, core/assistant/agent/policy).
 * Хранятся на сервере строкой `operator_settings` с ключом
 * `assistant_yes:<срок ISO>:<nonce>`: в браузер уходит только ключ, что именно
 * выполнить — браузер не подменит. «Да» забирает строку удалением с возвратом:
 * из двух одновременных нажатий выполняет только одно. Срок — 10 минут;
 * просроченные удаляются при следующем предложении.
 */

export const PROPOSAL_PREFIX = "assistant_yes:";
export const PROPOSAL_TTL_MS = 10 * 60_000;

export type Proposal = {
  /** Чьё: admin:<botId>:<логин> или operator. «Да» другого человека не принимается. */
  who: string;
  scope: "admin" | "operator";
  name: string;
  data: unknown;
  kind: ConfirmKind;
};

export async function propose(p: Proposal, now = Date.now()): Promise<string> {
  const db = serviceDb();
  const nonce = crypto.randomUUID();
  const key = `${PROPOSAL_PREFIX}${new Date(now + PROPOSAL_TTL_MS).toISOString()}:${nonce}`;
  const { error } = await db.from("operator_settings").insert({ key, value: JSON.stringify(p) });
  if (error) throw serverFailure(`assistant proposal: ${error.message}`);
  // Просроченные: ключ начинается со срока, сравнение строк ISO = сравнение времени.
  await db
    .from("operator_settings")
    .delete()
    .like("key", `${PROPOSAL_PREFIX}%`)
    .lt("key", `${PROPOSAL_PREFIX}${new Date(now).toISOString()}`)
    .then(({ error: e }) => {
      if (e) console.warn("[assistant] prune proposals:", e.message);
    });
  return key.slice(PROPOSAL_PREFIX.length);
}

export type Claim =
  { ok: true; proposal: Proposal } | { ok: false; reason: "gone" | "expired" | "foreign" };

/**
 * Забрать предложение (одно на «Да» или «Нет»). Чужое — не трогаем и не
 * удаляем: ключ мог попасть к другому человеку, а владелец ещё ответит.
 */
export async function claim(id: string, who: string, now = Date.now()): Promise<Claim> {
  if (!/^\d{4}-\d\d-\d\dT[\d:.]+Z:[0-9a-f-]{36}$/.test(id)) return { ok: false, reason: "gone" };
  const key = `${PROPOSAL_PREFIX}${id}`;
  const db = serviceDb();
  const read = await db.from("operator_settings").select("value").eq("key", key).maybeSingle();
  if (read.error) throw serverFailure(`assistant proposal: ${read.error.message}`);
  if (!read.data?.value) return { ok: false, reason: "gone" };
  const p = JSON.parse(read.data.value) as Proposal;
  if (p.who !== who) return { ok: false, reason: "foreign" };
  const del = await db.from("operator_settings").delete().eq("key", key).select("key");
  if (del.error) throw serverFailure(`assistant proposal: ${del.error.message}`);
  if (!del.data?.length) return { ok: false, reason: "gone" };
  if (Date.parse(id.slice(0, id.lastIndexOf(":"))) < now) return { ok: false, reason: "expired" };
  return { ok: true, proposal: p };
}
