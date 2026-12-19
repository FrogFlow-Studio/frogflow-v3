import { env } from "@/config/env";
import { platformAiKey } from "@/core/ai/client.server";
import type { CatalogEntry } from "@/core/assistant/agent/catalog-types";
import { anthropicAgentModel, type AgentModel } from "@/core/assistant/agent/model";
import { claim, propose } from "@/core/assistant/agent/proposals.server";
import {
  type AssistantEvent,
  errorText,
  runAssistant,
  type AssistantLang,
  type AssistantResult,
  type HistoryItem,
  type Wallet,
} from "@/core/assistant/agent/run";
import { serviceDb } from "@/core/db/client.server";
import { previewReadonly } from "@/lib/preview";
import { serverFailure } from "@/lib/server-failure";

/**
 * ИИ-помощник оператора (окно в пульте). Платит платформа своим ключом,
 * поэтому расход ограничен пределом в день (Яков 19.12: $5, поднимается в
 * пульте). Учёт дня — строка `operator_settings` с условной записью: две
 * вкладки оператора не проскочат мимо предела.
 */

export const OPERATOR_DAILY_KEY = "operator_assistant_daily";
export const OPERATOR_LIMIT_KEY = "operator_assistant_limit_usd";
/** "false" — окно не открывается само при входе (оператор выключил). */
export const OPERATOR_AUTO_OPEN_KEY = "operator_assistant_auto_open";
export const DEFAULT_LIMIT_USD = 5;
export const MAX_LIMIT_USD = 200;
/** Бронь на ход модели, $ (как у магазина). */
/** Бронь хода, $ API (Opus 5.5, первый ход за час пишет кэш памятки функций). */
const TURN_RESERVE_USD = 0.3;
const OPERATOR_WHO = "operator";

type Daily = { date: string; usd: number };
const today = () => new Date().toISOString().slice(0, 10);
const round6 = (n: number) => Math.round(n * 1_000_000) / 1_000_000;

export function parseDaily(raw: string | null | undefined, date: string): Daily {
  try {
    const v = JSON.parse(raw ?? "") as Partial<Daily>;
    if (v.date === date && Number.isFinite(v.usd)) return { date, usd: Number(v.usd) };
  } catch {
    /* пусто или испорчено — день с нуля */
  }
  return { date, usd: 0 };
}

async function readSetting(key: string): Promise<string | null> {
  const { data, error } = await serviceDb()
    .from("operator_settings")
    .select("value")
    .eq("key", key)
    .maybeSingle();
  if (error) throw serverFailure(`operator_settings ${key}: ${error.message}`);
  return data?.value ?? null;
}

export async function operatorLimitUsd(): Promise<number> {
  const n = Number(await readSetting(OPERATOR_LIMIT_KEY));
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_LIMIT_USD;
}

async function writeSetting(key: string, value: string): Promise<void> {
  const { error } = await serviceDb()
    .from("operator_settings")
    .upsert({ key, value }, { onConflict: "key" });
  if (error) throw serverFailure(`operator_settings ${key}: ${error.message}`);
}

export const setOperatorLimitUsd = (usd: number) =>
  writeSetting(OPERATOR_LIMIT_KEY, String(round6(usd)));

export const setOperatorAutoOpen = (on: boolean) =>
  writeSetting(OPERATOR_AUTO_OPEN_KEY, on ? "true" : "false");

/**
 * Поменять расход дня на delta, если после этого он не выше предела (для
 * delta ≤ 0 — всегда). Условная запись по старому значению (строка короткая —
 * дата и сумма); проиграли гонку — перечитываем, до трёх раз.
 */
export async function changeDaily(
  delta: number,
  limit: number,
  date = today(),
): Promise<"ok" | "short" | "failed"> {
  const db = serviceDb();
  for (let i = 0; i < 3; i++) {
    const raw = await readSetting(OPERATOR_DAILY_KEY);
    const cur = parseDaily(raw, date);
    const usd = round6(Math.max(0, cur.usd + delta));
    if (delta > 0 && usd > limit) return "short";
    const value = JSON.stringify({ date, usd });
    if (raw === null) {
      const { error } = await db
        .from("operator_settings")
        .insert({ key: OPERATOR_DAILY_KEY, value });
      if (!error) return "ok";
      if (error.code !== "23505") return "failed";
      continue;
    }
    const { data, error } = await db
      .from("operator_settings")
      .update({ value })
      .eq("key", OPERATOR_DAILY_KEY)
      .eq("value", raw)
      .select("key");
    if (error) return "failed";
    if (data?.length) return "ok";
  }
  return "failed";
}

export function operatorWallet(limit: () => Promise<number>): Wallet {
  let held = 0;
  return {
    async hold() {
      const r = await changeDaily(TURN_RESERVE_USD, await limit());
      if (r === "ok") held = TURN_RESERVE_USD;
      return r;
    },
    async settle(apiUsd) {
      if (held) await changeDaily(apiUsd - held, Infinity);
      held = 0;
    },
    async release() {
      if (held) await changeDaily(-held, Infinity);
      held = 0;
    },
  };
}

export type OperatorAssistantState = {
  available: boolean;
  autoOpen: boolean;
  /** Настройка «открывать при входе» (по умолчанию да). */
  autoOpenSetting: boolean;
  spentUsd: number;
  limitUsd: number;
};

export async function operatorAssistantState(): Promise<OperatorAssistantState> {
  const available = Boolean(platformAiKey()) && !previewReadonly();
  const [limitUsd, raw, auto] = await Promise.all([
    operatorLimitUsd(),
    readSetting(OPERATOR_DAILY_KEY),
    readSetting(OPERATOR_AUTO_OPEN_KEY),
  ]);
  const autoOpenSetting = auto !== "false";
  return {
    available,
    autoOpen: available && autoOpenSetting,
    autoOpenSetting,
    spentUsd: parseDaily(raw, today()).usd,
    limitUsd,
  };
}

async function catalog(): Promise<CatalogEntry[]> {
  return (await import("@/app/assistant/catalog.gen")).OPERATOR_CATALOG;
}

export async function askOperatorAssistant(
  req: { text: string; history: HistoryItem[]; lang: AssistantLang },
  model?: AgentModel,
  onEvent?: (e: AssistantEvent) => void,
): Promise<AssistantResult | { kind: "off" }> {
  if (!platformAiKey() || previewReadonly()) return { kind: "off" };
  const { invokeEntry } = await import("@/app/assistant/invoke.server");
  const about = `Пульт оператора. Сейчас ${new Date().toLocaleString("ru-RU", { timeZone: "Asia/Almaty" })} (Алматы).`;
  return runAssistant(
    {
      scope: "operator",
      model:
        model ??
        (await anthropicAgentModel(platformAiKey()!, env().ASSISTANT_MODEL?.trim() || undefined)),
      text: req.text,
      history: req.history,
      lang: req.lang,
      about,
      ...(onEvent ? { onEvent } : {}),
    },
    {
      catalog: await catalog(),
      invoke: invokeEntry,
      propose: (entry, data, kind) =>
        propose({ who: OPERATOR_WHO, scope: "operator", name: entry.name, data, kind }),
      pay: operatorWallet(operatorLimitUsd),
      undo: (await import("@/app/assistant/undo-deps.server")).undoDeps(
        OPERATOR_WHO,
        "operator",
        await catalog(),
        req.text,
      ),
    },
  );
}

export async function answerOperatorProposal(
  id: string,
  yes: boolean,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const c = await claim(id, OPERATOR_WHO);
  if (!c.ok) return { ok: false, reason: c.reason };
  if (!yes) return { ok: false, reason: "declined" };
  const entry = (await catalog()).find((e) => e.name === c.proposal.name);
  if (!entry || c.proposal.scope !== "operator") return { ok: false, reason: "gone" };
  const { invokeEntry } = await import("@/app/assistant/invoke.server");
  try {
    await invokeEntry(entry, c.proposal.data);
    const { undoDeps } = await import("@/app/assistant/undo-deps.server");
    // Журнал помощника: сделано после «Да», отката нет (откат не обходит «Да»).
    await undoDeps(OPERATOR_WHO, "operator", await catalog())
      .journal(entry)
      .catch((e: unknown) => console.warn("[assistant] journal:", errorText(e)));
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: errorText(e) };
  }
}

/** «Отменить» под ответом помощника оператора. */
export async function undoOperatorAction(
  id: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const { undoDeps } = await import("@/app/assistant/undo-deps.server");
  return undoDeps(OPERATOR_WHO, "operator", await catalog()).run(id);
}
