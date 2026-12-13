import { parseQuiz, scoreProducts, type Quiz } from "@/core/quiz/pure";
import type { V4Db } from "./db";

/**
 * Квиз-подбор (126, модуль quiz), как в v3: квиз того же вида, что app_settings.quiz,
 * разбор и подбор — core/quiz/pure (одна логика на обе версии).
 */
export async function quizOf(db: V4Db, botId: string): Promise<Quiz> {
  const v = (await db.call("quiz_of", { p_bot_id: botId }))[0]?.quiz_of;
  return parseQuiz(v == null ? null : JSON.stringify(v));
}

/** Сохранить квиз; лишнее (пустые вопросы, варианты без названия) отбрасывает разбор, как в v3. */
export async function setQuiz(db: V4Db, botId: string, quiz: Quiz): Promise<Quiz> {
  const clean = parseQuiz(JSON.stringify(quiz));
  const v = (await db.call("set_quiz", { p_bot_id: botId, p_quiz: clean }))[0]?.set_quiz;
  return parseQuiz(v == null ? null : JSON.stringify(v));
}

/** До трёх товаров в продаже по тегам ответов. */
export async function quizPicks(
  db: V4Db,
  botId: string,
  tags: readonly string[],
): Promise<{ id: string; title: string }[]> {
  const rows = (await db.call("quiz_candidates", { p_bot_id: botId })).map((r) => ({
    id: String(r.id),
    name: String(r.title),
    keywords: null,
    description: String(r.hay ?? ""),
  }));
  return scoreProducts(rows, tags).map((p) => ({ id: p.id, title: p.name }));
}
