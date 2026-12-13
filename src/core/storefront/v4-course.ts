import type { CoursePreview } from "@/core/courses/preview.server";
import type { TenantContext } from "@/core/tenant/resolve.server";
import type { V4Db } from "@/v4/core/db";

type LessonRow = { product_id: string; title: string; position: number; open_day: number | null };
type StreamRow = { title: string; starts_at: string; enroll_until: string | null };

/**
 * Программа курса на странице товара у магазина на v4 (Mini App и сайт):
 * уроки и ближайший поток — из схемы v4, а не из настроек курса v3
 * (`course:<id>` в bots.settings), которых у курса v4 нет. Тексты уроков и
 * ссылки наружу не отдаются: только название и номер. Открытых «пробных»
 * уроков и тарифов с ДЗ в v4 нет — `open` пустой, `tariffs` пустые.
 */
export function v4CourseOf(
  productId: string,
  lessons: readonly LessonRow[],
  streams: readonly StreamRow[],
  now: Date,
): CoursePreview | null {
  const mine = lessons
    .filter((l) => l.product_id === productId && l.title)
    .sort((a, b) => a.position - b.position);
  if (mine.length === 0) return null;
  const days = mine.map((l) => Math.max(0, Number(l.open_day ?? 0)));
  const step = days.length > 1 ? days[1]! - days[0]! : 0;
  // Ровный шаг (0, n, 2n…) — «раз в n дней»; все в день 0 — «сразу»; иначе — по расписанию.
  const even = step > 0 && days.every((d, i) => d === i * step);
  const allAtOnce = days.every((d) => d === 0);
  const t = now.getTime();
  const next = streams
    .filter((s) => new Date(s.enroll_until ?? s.starts_at).getTime() >= t)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))[0];
  return {
    lessons: mine.map((l, i) => ({ no: i + 1, title: l.title, homework: false, open: null })),
    everyDays: even ? step : null,
    afterTask: null,
    byDate: !even && !allAtOnce,
    cohort: next ? { title: next.title, start: new Date(next.starts_at).toISOString() } : null,
    // В v4 покупка открыта и без набора в поток: старт — с покупки (course_start, 117).
    enrollOpen: true,
    channel: false,
    tariffs: {},
  };
}

export async function v4CoursePreview(
  ctx: TenantContext,
  productId: string,
  now = new Date(),
  db?: V4Db,
): Promise<CoursePreview | null> {
  if (!ctx.tenant.modules.courses) return null;
  const { postgrestV4Db } = await import("@/v4/core/db");
  const v4 = db ?? postgrestV4Db(ctx.db);
  const [lessons, streams] = await Promise.all([
    v4.call("list_lessons", { p_bot_id: ctx.tenant.id }),
    v4.call("list_streams", { p_bot_id: ctx.tenant.id, p_product_id: productId }),
  ]);
  return v4CourseOf(
    productId,
    lessons.map((r) => ({
      product_id: String(r.product_id ?? ""),
      title: String(r.title ?? ""),
      position: Number(r.position ?? 0),
      open_day: r.open_day == null ? null : Number(r.open_day),
    })),
    streams.map((r) => ({
      title: String(r.title ?? ""),
      starts_at: String(r.starts_at ?? ""),
      enroll_until: r.enroll_until == null ? null : String(r.enroll_until),
    })),
    now,
  );
}
