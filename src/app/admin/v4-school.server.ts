import type { TenantContext } from "@/core/tenant/resolve.server";
import { attempt, type V4Db, type V4Result } from "@/v4/core/db";
import { listLessons } from "@/v4/core/platform";
import { shopReady } from "@/v4/screens/actions";
import { schoolScreen } from "@/v4/screens/school-stock";
import type { SellerLang } from "@/v4/screens/screens";
import { v4DbOf } from "./v4-today.server";

/**
 * Экран школы. Пункт живёт на странице учеников, а она открыта только
 * при модуле курсов. Домашка и сброс теста зовут уже существующий SQL.
 */

const SCHEMA = /schema must be one of|PGRST106/i;

export type V4School =
  | { state: "off" }
  | { state: "not_connected" }
  | { state: "no_shop" }
  | { state: "ready"; text: string };

export async function loadV4School(
  ctx: Pick<TenantContext, "db" | "tenant">,
  lang: SellerLang,
  db: V4Db = v4DbOf(ctx),
): Promise<V4School> {
  if (!ctx.tenant.modules.courses) return { state: "off" };
  try {
    if (!(await shopReady(db, ctx.tenant.id))) return { state: "no_shop" };
    const lessons = await listLessons(db, ctx.tenant.id);
    return { state: "ready", text: schoolScreen({ lessons, lang }) };
  } catch (e) {
    if (e instanceof Error && SCHEMA.test(e.message)) return { state: "not_connected" };
    throw e;
  }
}

export async function submitV4Homework(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { buyerId: string; lessonId: string; body: string; by: string },
  db: V4Db = v4DbOf(ctx),
): Promise<V4Result<string>> {
  if (!ctx.tenant.modules.courses) return { ok: false, code: "bad_status" };
  return attempt(async () => {
    const id = (
      await db.call("submit_homework", {
        p_bot_id: ctx.tenant.id,
        p_buyer_id: input.buyerId,
        p_lesson_id: input.lessonId,
        p_body: input.body,
        p_by: input.by,
      })
    )[0]?.submit_homework;
    if (typeof id !== "string" || !id) throw new Error("v4:bad_status");
    return id;
  });
}

export async function resetV4Quiz(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { buyerId: string; lessonId: string },
  db: V4Db = v4DbOf(ctx),
): Promise<V4Result<boolean>> {
  if (!ctx.tenant.modules.courses) return { ok: false, code: "bad_status" };
  return attempt(async () => {
    await db.call("reset_quiz", {
      p_bot_id: ctx.tenant.id,
      p_buyer_id: input.buyerId,
      p_lesson_id: input.lessonId,
    });
    return true;
  });
}
