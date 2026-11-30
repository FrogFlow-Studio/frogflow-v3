import type { TenantContext } from "@/core/tenant/resolve.server";
import type { V4Db } from "@/v4/core/db";
import {
  addStream,
  deleteStream,
  listStreams,
  setLessonContent,
  setLessonDay,
  type CourseStream,
} from "@/v4/seller/streams";
import { v4DbOf } from "./v4-today.server";

/** Потоки курса (066). Функции в базе ещё нет — «не подключено», не сбой. */
const NOT_THERE = /schema must be one of|PGRST106|PGRST202|Could not find the function/i;

export async function loadV4Streams(
  ctx: Pick<TenantContext, "db" | "tenant">,
  productId: string,
  db: V4Db = v4DbOf(ctx),
): Promise<{ streams: CourseStream[]; connected: boolean }> {
  try {
    return { streams: await listStreams(db, ctx.tenant.id, productId), connected: true };
  } catch (e) {
    if (e instanceof Error && NOT_THERE.test(e.message)) return { streams: [], connected: false };
    throw e;
  }
}

export function addV4Stream(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: {
    productId: string;
    title: string;
    startsAt: string;
    enrollUntil: string | null;
    by: string;
  },
  db: V4Db = v4DbOf(ctx),
) {
  return addStream(db, { botId: ctx.tenant.id, ...input });
}

export async function deleteV4Stream(
  ctx: Pick<TenantContext, "db" | "tenant">,
  id: string,
  db: V4Db = v4DbOf(ctx),
) {
  return { ok: await deleteStream(db, ctx.tenant.id, id) };
}

export function setV4LessonDay(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { lessonId: string; day: number | null; by: string },
  db: V4Db = v4DbOf(ctx),
) {
  return setLessonDay(db, { botId: ctx.tenant.id, ...input });
}

export function setV4LessonContent(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { lessonId: string; body: string | null; link: string | null; by: string },
  db: V4Db = v4DbOf(ctx),
) {
  return setLessonContent(db, { botId: ctx.tenant.id, ...input });
}
