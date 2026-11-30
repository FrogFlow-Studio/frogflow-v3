import { serverFailure } from "@/lib/server-failure";
import { isParkedModel, type AgentModel } from "../agent/model";
import { aiHold, aiRelease, aiSettle } from "../agent/wallet";
import type { V4Db } from "../core/db";
import type { BuyerLang } from "./texts";

/**
 * «Почему не купили» (070, идея 27). Разговоры недели, после которых не было
 * оплаты, → до трёх причин с советом, что поправить. Один вызов модели с баланса
 * ИИ (модель на стоянке, пока нет бюджета). Отчёт недели один: отметка до вызова,
 * второй клик денег не тратит. Без имён: модель видит только, кто говорил, и текст.
 */
export type LostTalk = { messages: { from: "buyer" | "bot" | "seller"; text: string }[] };
export type LostReason = { reason: string; fix: string; talks: number | null };
export type LostReport = {
  weekStart: string;
  lang: BuyerLang | null;
  talks: number;
  reasons: LostReason[];
  doneAt: string | null;
};
export type LostResult =
  | { ok: true; report: LostReport; costMicroUsd: number; fresh: boolean }
  | {
      ok: false;
      code: "parked" | "no_talks" | "busy" | "wallet_empty" | "limit_day" | "bad_answer";
    };

export const LOST_TALKS_MAX = 30;
const DAY = 86_400_000;

/** Понедельник недели (по Алматы, UTC+5) в виде YYYY-MM-DD. */
export function weekStart(now: Date): string {
  const local = new Date(now.getTime() + 5 * 3_600_000);
  const shift = (local.getUTCDay() + 6) % 7;
  return new Date(local.getTime() - shift * DAY).toISOString().slice(0, 10);
}

export async function lostTalks(
  db: V4Db,
  input: { botId: string; since: Date; until: Date; limit?: number },
): Promise<{ total: number; talks: LostTalk[] }> {
  const r = (
    await db.call("lost_talks", {
      p_bot_id: input.botId,
      p_since: input.since.toISOString(),
      p_until: input.until.toISOString(),
      p_limit: input.limit ?? LOST_TALKS_MAX,
    })
  )[0]?.lost_talks as { total?: unknown; talks?: unknown } | undefined;
  if (!r || !Array.isArray(r.talks)) throw serverFailure("v4.lost_talks: пустой ответ");
  return { total: Number(r.total ?? 0), talks: r.talks as LostTalk[] };
}

function reportOf(raw: unknown): LostReport | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const lang =
    r.lang === "ru" || r.lang === "kk" || r.lang === "en" || r.lang === "uz" ? r.lang : null;
  return {
    weekStart: String(r.week_start),
    lang,
    talks: Number(r.talks ?? 0),
    reasons: Array.isArray(r.reasons) ? (r.reasons as LostReason[]) : [],
    doneAt: r.done_at == null ? null : new Date(String(r.done_at)).toISOString(),
  };
}

export async function lostReportLast(db: V4Db, botId: string): Promise<LostReport | null> {
  return reportOf((await db.call("lost_report_last", { p_bot_id: botId }))[0]?.lost_report_last);
}

const LANG_NAME: Record<BuyerLang, string> = {
  ru: "Russian",
  kk: "Kazakh",
  en: "English",
  uz: "Uzbek (Latin script)",
};

const system = (lang: BuyerLang) =>
  [
    "You read a week of chats between buyers and a small online shop (its AI assistant and the seller). None of these buyers paid.",
    "Find up to 3 most frequent concrete reasons why they did not buy: price, delivery terms or time, missing answer, slow reply, payment method, product not in stock, unclear next step, and so on.",
    `For each reason: one short sentence in ${LANG_NAME[lang]} with a typical quote from the chats, one short concrete fix the seller can do, and how many chats show it.`,
    "Only what the chats show. Do not invent facts.",
    'Answer with JSON only: {"reasons":[{"reason":"...","fix":"...","talks":3}]}.',
  ].join("\n");

/** Разбор ответа модели: до 3 причин (причина и совет по 300 знаков), иначе null. */
export function parseReasons(text: string): LostReason[] | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const raw = JSON.parse(text.slice(start, end + 1)) as { reasons?: unknown };
    if (!Array.isArray(raw.reasons)) return null;
    return raw.reasons
      .filter(
        (r): r is { reason: string; fix?: unknown; talks?: unknown } =>
          !!r &&
          typeof r === "object" &&
          typeof (r as { reason?: unknown }).reason === "string" &&
          (r as { reason: string }).reason.trim() !== "",
      )
      .slice(0, 3)
      .map((r) => ({
        reason: r.reason.trim().slice(0, 300),
        fix: typeof r.fix === "string" ? r.fix.trim().slice(0, 300) : "",
        talks:
          typeof r.talks === "number" && Number.isInteger(r.talks) && r.talks >= 0 ? r.talks : null,
      }));
  } catch {
    return null;
  }
}

/** Разбор недели одним вызовом модели. Готовый отчёт недели — без нового вызова. */
export async function aiLostReasons(input: {
  db: V4Db;
  walletDb: V4Db;
  model: AgentModel;
  markupBp: () => Promise<number>;
  botId: string;
  lang: BuyerLang;
  by: string;
  now?: Date;
}): Promise<LostResult> {
  if (isParkedModel(input.model)) return { ok: false, code: "parked" };
  const now = input.now ?? new Date();
  const week = weekStart(now);
  const last = await lostReportLast(input.db, input.botId);
  if (last && last.weekStart === week)
    return { ok: true, report: last, costMicroUsd: 0, fresh: false };
  const found = await lostTalks(input.db, {
    botId: input.botId,
    since: new Date(now.getTime() - 7 * DAY),
    until: now,
  });
  if (!found.talks.length) return { ok: false, code: "no_talks" };
  const claimed = (
    await input.db.call("claim_lost_report", {
      p_bot_id: input.botId,
      p_week_start: week,
      p_by: input.by,
      p_now: now.toISOString(),
    })
  )[0]?.claim_lost_report;
  if (claimed !== true) return { ok: false, code: "busy" };
  let finished = false;
  let holdId: number | null = null;
  try {
    const hold = await aiHold(input.db, {
      botId: input.botId,
      purpose: "lost_reasons",
      mode: "live",
      now,
    });
    if (!hold.ok) return { ok: false, code: hold.reason };
    holdId = hold.holdId;
    const turn = await input.model.turn({
      system: [{ text: system(input.lang), cache: true }],
      messages: [
        {
          role: "user",
          content: JSON.stringify({ talks_total: found.total, talks: found.talks }),
        },
      ],
      tools: [],
      toolChoice: "none",
      signal: AbortSignal.timeout(60_000),
    });
    const reasons = parseReasons(turn.text);
    if (!reasons) return { ok: false, code: "bad_answer" };
    const id = holdId;
    holdId = null;
    const cost = await aiSettle(input.walletDb, {
      botId: input.botId,
      holdId: id,
      apiMicroUsd: turn.costMicroUsd,
      markupBp: await input.markupBp(),
      now,
    });
    await input.db.call("finish_lost_report", {
      p_bot_id: input.botId,
      p_week_start: week,
      p_lang: input.lang,
      p_talks: found.total,
      p_reasons: reasons,
      p_cost: cost,
      p_now: now.toISOString(),
    });
    finished = true;
    return {
      ok: true,
      report: {
        weekStart: week,
        lang: input.lang,
        talks: found.total,
        reasons,
        doneAt: now.toISOString(),
      },
      costMicroUsd: cost,
      fresh: true,
    };
  } finally {
    if (holdId !== null)
      await aiRelease(input.walletDb, { botId: input.botId, holdId, now }).catch(() => undefined);
    if (!finished)
      await input.db
        .call("drop_lost_report", { p_bot_id: input.botId, p_week_start: week })
        .catch(() => undefined);
  }
}
