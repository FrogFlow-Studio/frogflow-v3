import type { ConsultantTurn } from "@/core/consultant/engine.server";
import type { ZernioInboxMessage } from "./inbox-types";
import { BOT_ECHO_GRACE_MS, foldReply, sentByZernioScenario } from "./manager-guard";

/**
 * Что было в переписке, пока консультант молчал: пауза, диалог у менеджера,
 * пауза магазина. Берём из хвоста ленты Zernio — там и ответы из приложения
 * Instagram, которых в базе нет.
 */

/** Глубже недели не смотрим: старый разговор только запутает. */
const LOOKBACK_MS = 7 * 24 * 3600_000;
/** Сообщения последних минут — это текущий ход и очередь диалога (consultant/burst). */
const CURRENT_MS = 2 * 60_000;
const TEXT_MAX = 700;

/** С какого момента бот мог что-то пропустить: последний ответ или «начать заново». */
export function missedSince(
  lastBotReplyAt: string | null,
  resetAt: string | undefined,
): number | null {
  const at = [lastBotReplyAt, resetAt]
    .map((x) => Date.parse(x ?? ""))
    .filter((x) => Number.isFinite(x));
  return at.length ? Math.max(...at) : null;
}

export function missedTurns(
  tail: ZernioInboxMessage[],
  o: { since: number | null; ourReplies: string[]; sentAt?: string | null; now?: number },
): ConsultantTurn[] {
  const now = o.now ?? Date.now();
  // Опрос ящика отвечает и на сообщение пятиминутной давности: само оно и всё после — не «пропущено».
  const own = Date.parse(o.sentAt ?? "");
  const until = Math.min(now - CURRENT_MS, Number.isFinite(own) ? own - 1000 : Infinity);
  const since = Math.max(o.since ?? 0, now - LOOKBACK_MS);
  const ours = new Set(o.ourReplies.map(foldReply).filter(Boolean));
  return tail
    .map((m) => ({ m, at: Date.parse(m.createdAt ?? ""), text: (m.message ?? "").trim() }))
    .filter(({ m, at, text }) => {
      if (!text || !Number.isFinite(at)) return false;
      if (m.direction !== "outgoing") return at > since && at < until;
      // Наши ответы появляются в ленте с задержкой; рассылки и сценарии — не разговор.
      if (at <= since + BOT_ECHO_GRACE_MS || sentByZernioScenario(m)) return false;
      if (m.sentVia !== null && m.sentVia !== "human") return false;
      return !ours.has(foldReply(text));
    })
    .sort((a, b) => a.at - b.at)
    .map(({ m, text }) => ({
      role: m.direction === "outgoing" ? ("assistant" as const) : ("customer" as const),
      text: text.slice(0, TEXT_MAX),
    }));
}

/** Дописать пропущенное к истории; уже записанное (повтор вебхука) — не дублировать. */
export function mergeMissed(
  recent: ConsultantTurn[],
  missed: ConsultantTurn[],
  max: number,
): ConsultantTurn[] {
  const known = new Set(recent.map((t) => `${t.role}:${t.text}`));
  return [...recent, ...missed.filter((t) => !known.has(`${t.role}:${t.text}`))].slice(-max);
}
