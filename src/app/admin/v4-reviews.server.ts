import type { TenantContext } from "@/core/tenant/resolve.server";
import { v4DbOf, type V4Db } from "@/v4/core/db";
import { listReviews, reviewAskDays, setReviewAskDays, type ReviewRow } from "@/v4/core/reviews";
import { shopReady } from "@/v4/screens/actions";

/**
 * «Оценки (v4)» (124, модуль review_request): через сколько дней после выдачи бот
 * просит оценить товар, и оценки покупателей страницей, новые сверху.
 */
export type V4ReviewsView =
  | { state: "no_shop" }
  | { state: "ready"; days: number; rows: ReviewRow[]; page: number; more: boolean };

type Ctx = Pick<TenantContext, "db" | "tenant">;

export async function loadV4Reviews(
  ctx: Ctx,
  page: number,
  db: V4Db = v4DbOf(ctx),
): Promise<V4ReviewsView> {
  if (!(await shopReady(db, ctx.tenant.id))) return { state: "no_shop" };
  const days = await reviewAskDays(db, ctx.tenant.id);
  const list = await listReviews(db, ctx.tenant.id, page);
  return { state: "ready", days, page, ...list };
}

export function saveV4ReviewAskDays(ctx: Ctx, days: number, db: V4Db = v4DbOf(ctx)) {
  return setReviewAskDays(db, { botId: ctx.tenant.id, days });
}
