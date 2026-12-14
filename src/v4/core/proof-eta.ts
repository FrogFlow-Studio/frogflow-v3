import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "./db";

/**
 * «Чек получен — кто проверит» (171), как v3 delivery.proof_eta: вместо общего
 * «Чек у продавца на проверке» покупатель видит, кто проверяет чек и что ответ
 * придёт сюда же. Имя проверяющего вписывает продавец; пусто — «Продавец».
 */
export const PROOF_CHECKER_MAX = 40;

export type ProofEta = { on: boolean; checker: string | null };

/** Имя проверяющего: пробелы схлопнуты; пусто — null; длинное или с < > & — нельзя. */
export function cleanProofChecker(raw: string | null | undefined): string | null | false {
  const v = (raw ?? "").replace(/\s+/g, " ").trim();
  if (!v) return null;
  if (v.length > PROOF_CHECKER_MAX || /[<>&]/.test(v)) return false;
  return v;
}

export async function proofEta(db: V4Db, botId: string): Promise<ProofEta> {
  const r = (await db.call("proof_eta", { p_bot_id: botId }))[0]?.proof_eta as
    { on?: unknown; checker?: unknown } | null | undefined;
  return {
    on: r?.on === true,
    checker: typeof r?.checker === "string" && r.checker ? r.checker : null,
  };
}

export async function setProofEta(
  db: V4Db,
  input: { botId: string; on: boolean; checker: string | null },
): Promise<boolean> {
  const clean = cleanProofChecker(input.checker);
  if (clean === false) return false;
  const r = (
    await db.call("set_proof_eta", { p_bot_id: input.botId, p_on: input.on, p_checker: clean })
  )[0]?.set_proof_eta;
  if (typeof r !== "boolean") throw serverFailure("v4.set_proof_eta: пустой ответ");
  return r;
}
