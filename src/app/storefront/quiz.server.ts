import type { TenantContext } from "@/core/tenant/resolve.server";
import type { Quiz } from "@/core/quiz/pure";
import { servedByV4 } from "@/core/tenant/directory";

/**
 * Квиз витрины для магазина любой версии: v3 хранит квиз в app_settings.quiz,
 * v4 — в v4.quizzes (126). Разбор и подбор — одна логика core/quiz/pure, поэтому
 * сайт магазина v4 отвечает так же, как его чат.
 */
export async function shopQuiz(ctx: TenantContext): Promise<Quiz> {
  if (servedByV4(ctx.tenant)) {
    const { postgrestV4Db } = await import("@/v4/core/db");
    const { quizOf } = await import("@/v4/core/quiz");
    return quizOf(postgrestV4Db(ctx.db), ctx.tenant.id);
  }
  const { loadQuiz } = await import("@/core/quiz/quiz");
  return loadQuiz(ctx);
}

/** До трёх товаров в продаже по тегам ответов: id товаров каталога этой версии. */
export async function shopQuizPicks(
  ctx: TenantContext,
  tags: readonly string[],
): Promise<string[]> {
  if (servedByV4(ctx.tenant)) {
    const { postgrestV4Db } = await import("@/v4/core/db");
    const { quizPicks } = await import("@/v4/core/quiz");
    return (await quizPicks(postgrestV4Db(ctx.db), ctx.tenant.id, tags)).map((p) => p.id);
  }
  const { quizResult } = await import("@/core/quiz/quiz");
  return (await quizResult(ctx, tags)).map((p) => p.id);
}
