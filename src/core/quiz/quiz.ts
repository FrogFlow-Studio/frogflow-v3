import type { TenantContext } from "@/core/tenant/resolve.server";
import { getSetting, setSetting } from "@/core/settings/settings";
import { allActiveProducts } from "@/core/catalog/active";

export {
  QUIZ_KEY,
  QUIZ_MAX_OPTIONS,
  QUIZ_MAX_QUESTIONS,
  parseQuiz,
  quizAnswer,
  scoreProducts,
  splitTags,
  tagsForAnswers,
  type Quiz,
  type QuizOption,
  type QuizProduct,
  type QuizQuestion,
} from "./pure";
import { QUIZ_KEY, parseQuiz, scoreProducts, type Quiz, type QuizProduct } from "./pure";

export async function loadQuiz(ctx: TenantContext): Promise<Quiz> {
  return parseQuiz(await getSetting(ctx, QUIZ_KEY));
}

export async function saveQuiz(ctx: TenantContext, quiz: Quiz): Promise<void> {
  await setSetting(ctx, QUIZ_KEY, JSON.stringify(quiz));
}

/** Подбор по тегам среди товаров в продаже (и на складе, если учёт включён). */
export async function quizResult<T extends QuizProduct = QuizProduct>(
  ctx: TenantContext,
  tags: readonly string[],
): Promise<T[]> {
  const all = await allActiveProducts<QuizProduct & { stock_quantity: number | null }>(
    ctx,
    "id, name, keywords, description, stock_quantity",
  );
  const stockOn = ctx.tenant.modules.stock;
  const rows = all.filter((p) => !(stockOn && p.stock_quantity != null && p.stock_quantity <= 0));
  return scoreProducts(rows, tags) as unknown as T[];
}
