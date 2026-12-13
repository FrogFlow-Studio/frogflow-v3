import type { TenantContext } from "@/core/tenant/resolve.server";
import { attempt, type V4Db, type V4Result } from "@/v4/core/db";
import { listLessons, listProducts } from "@/v4/core/platform";
import { studentLessons } from "@/v4/seller/streams";
import { shopReady } from "@/v4/screens/actions";
import {
  certificateCard,
  schoolScreen,
  studentCardText,
  studentLessonsText,
} from "@/v4/screens/school-stock";
import type { SellerLang } from "@/v4/screens/screens";
import { v4DbOf } from "@/v4/core/db";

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
  input: { buyerId: string; lessonId: string; by: string },
  db: V4Db = v4DbOf(ctx),
): Promise<V4Result<boolean>> {
  if (!ctx.tenant.modules.courses) return { ok: false, code: "bad_status" };
  return attempt(async () => {
    await db.call("reset_quiz", {
      p_bot_id: ctx.tenant.id,
      p_buyer_id: input.buyerId,
      p_lesson_id: input.lessonId,
      p_by: input.by,
    });
    return true;
  });
}

export async function pauseV4Quiz(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { buyerId: string; lessonId: string; by: string },
  db: V4Db = v4DbOf(ctx),
): Promise<V4Result<boolean>> {
  if (!ctx.tenant.modules.courses) return { ok: false, code: "bad_status" };
  return attempt(async () => {
    await db.call("pause_quiz", {
      p_bot_id: ctx.tenant.id,
      p_buyer_id: input.buyerId,
      p_lesson_id: input.lessonId,
      p_by: input.by,
    });
    return true;
  });
}

export async function loadV4Student(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { buyerId: string; lang: SellerLang },
  db: V4Db = v4DbOf(ctx),
): Promise<V4School> {
  if (!ctx.tenant.modules.courses) return { state: "off" };
  const row = (
    await db.call("student_card", { p_bot_id: ctx.tenant.id, p_buyer_id: input.buyerId })
  )[0]?.student_card as
    | { name?: string | null; lessons?: number; ends_at?: string | null; language?: string | null }
    | undefined;
  if (!row) return { state: "no_shop" };
  // Уроки по каждому курсу с уроками; без доступа к курсу список пуст и не выводится.
  const courseIds = [...new Set((await listLessons(db, ctx.tenant.id)).map((l) => l.productId))];
  const titles = new Map(
    courseIds.length > 0
      ? (await listProducts(db, ctx.tenant.id)).map((p) => [p.id, p.title] as const)
      : [],
  );
  const courses = [];
  for (const productId of courseIds)
    courses.push({
      title: titles.get(productId) ?? "—",
      lessons: await studentLessons(db, {
        botId: ctx.tenant.id,
        buyerId: input.buyerId,
        productId,
      }),
    });
  const lessons = studentLessonsText(courses, input.lang);
  return {
    state: "ready",
    text: [
      studentCardText({
        name: row.name ?? null,
        lessons: Number(row.lessons ?? 0),
        endsAt: row.ends_at ?? null,
        language: row.language ?? null,
        lang: input.lang,
      }),
      lessons,
    ]
      .filter(Boolean)
      .join("\n\n"),
  };
}

export async function issueV4Certificate(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: {
    buyerId: string;
    productId: string;
    holder: string;
    lang: SellerLang;
    /** Адрес витрины (storefrontBase): есть — к сертификату добавляется ссылка проверки. */
    shopBase?: string;
  },
  db: V4Db = v4DbOf(ctx),
): Promise<V4Result<string>> {
  if (!ctx.tenant.modules.courses) return { ok: false, code: "bad_status" };
  return attempt(async () => {
    const holder = (
      await db.call("issue_certificate", {
        p_bot_id: ctx.tenant.id,
        p_buyer_id: input.buyerId,
        p_product_id: input.productId,
        p_holder: input.holder,
      })
    )[0]?.issue_certificate;
    if (typeof holder !== "string" || !holder) throw new Error("v4:bad_status");
    const code = (
      await db.call("certificate_code_of", {
        p_bot_id: ctx.tenant.id,
        p_buyer_id: input.buyerId,
        p_product_id: input.productId,
      })
    )[0]?.certificate_code_of;
    // Ссылка проверки — как в v3: /s/<магазин>/cert/<код>; продавец пересылает её ученику.
    const link =
      typeof code === "string" && input.shopBase ? `\n${input.shopBase}/cert/${code}` : "";
    return certificateCard(holder, input.lang).text + link;
  });
}

export async function extendV4Access(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { accessId: string; endsAt: string; by: string },
  db: V4Db = v4DbOf(ctx),
): Promise<V4Result<string>> {
  if (!ctx.tenant.modules.courses) return { ok: false, code: "bad_status" };
  return attempt(async () => {
    const id = (
      await db.call("extend_access", {
        p_bot_id: ctx.tenant.id,
        p_access_id: input.accessId,
        p_ends_at: input.endsAt,
        p_by: input.by,
      })
    )[0]?.extend_access;
    if (typeof id !== "string" || !id) throw new Error("v4:bad_status");
    return id;
  });
}
