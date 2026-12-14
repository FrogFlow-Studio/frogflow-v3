import type { TenantContext } from "@/core/tenant/resolve.server";
import type { V4Db } from "@/v4/core/db";
import {
  addStream,
  clubChatOf,
  deleteStream,
  listStreams,
  setLessonContent,
  setLessonQuiz,
  setClubChat,
  setLessonDay,
  setStreamChat,
  type CourseStream,
} from "@/v4/seller/streams";
import { v4DbOf } from "@/v4/core/db";
import { clubBotsOf, type ClubBots } from "./v4-club-bots.server";
import { deleteLive, listLives, saveLive, type CourseLive } from "@/v4/seller/lives";

/** Потоки курса (066). Функции в базе ещё нет — «не подключено», не сбой. */
const NOT_THERE = /schema must be one of|PGRST106|PGRST202|Could not find the function/i;

export async function loadV4Streams(
  ctx: Pick<TenantContext, "db" | "tenant">,
  productId: string,
  db: V4Db = v4DbOf(ctx),
): Promise<{ streams: CourseStream[]; connected: boolean; clubChat: string | null }> {
  let streams: CourseStream[];
  try {
    streams = await listStreams(db, ctx.tenant.id, productId);
  } catch (e) {
    if (e instanceof Error && NOT_THERE.test(e.message))
      return { streams: [], connected: false, clubChat: null };
    throw e;
  }
  // Чат клуба (068): до миграции — просто без чата.
  let clubChat: string | null = null;
  try {
    clubChat = await clubChatOf(db, ctx.tenant.id, productId);
  } catch (e) {
    if (!(e instanceof Error && NOT_THERE.test(e.message))) throw e;
  }
  return { streams, connected: true, clubChat };
}

export function setV4ClubChat(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { productId: string; chatId: string | null; by: string },
  db: V4Db = v4DbOf(ctx),
) {
  return setClubChat(db, { botId: ctx.tenant.id, ...input });
}

export function setV4StreamChat(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { streamId: string; chatId: string | null; by: string },
  db: V4Db = v4DbOf(ctx),
) {
  return setStreamChat(db, { botId: ctx.tenant.id, ...input });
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

/** Тест к уроку (156): вопросы, порог, лимит и пауза; null — убрать тест. */
export function setV4LessonQuiz(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { lessonId: string; quiz: unknown; by: string },
  db: V4Db = v4DbOf(ctx),
) {
  return setLessonQuiz(db, { botId: ctx.tenant.id, ...input });
}

/** Эфиры курса (157). До миграции — «не подключено», не сбой. */
export async function loadV4Lives(
  ctx: Pick<TenantContext, "db" | "tenant">,
  productId: string,
  db: V4Db = v4DbOf(ctx),
): Promise<{ lives: CourseLive[]; connected: boolean }> {
  try {
    return { lives: await listLives(db, ctx.tenant.id, productId), connected: true };
  } catch (e) {
    if (e instanceof Error && NOT_THERE.test(e.message)) return { lives: [], connected: false };
    throw e;
  }
}

export function saveV4Live(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: {
    productId: string;
    streamId: string | null;
    id: string;
    title: string;
    startsAt: string;
    durationMin: number | null;
    link: string | null;
    recording: string | null;
    by: string;
  },
  db: V4Db = v4DbOf(ctx),
) {
  return saveLive(db, { botId: ctx.tenant.id, ...input });
}

export async function deleteV4Live(
  ctx: Pick<TenantContext, "db" | "tenant">,
  id: string,
  db: V4Db = v4DbOf(ctx),
) {
  return { ok: await deleteLive(db, ctx.tenant.id, id) };
}

/**
 * Боты чатов клуба для панели и помощника: кто шлёт ссылки и исключает, админ
 * ли он в чате клуба и в чатах потоков. Схемы ещё нет — пусто.
 */
export async function loadV4ClubBots(
  ctx: Pick<TenantContext, "db" | "tenant" | "secrets">,
  productId: string,
  db: V4Db = v4DbOf(ctx),
  ask: typeof clubBotsOf = clubBotsOf,
): Promise<ClubBots> {
  const loaded = await loadV4Streams(ctx, productId, db);
  return ask(ctx, [loaded.clubChat, ...loaded.streams.map((s) => s.chatId)]);
}
