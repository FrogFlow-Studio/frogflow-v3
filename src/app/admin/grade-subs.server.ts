import {
  FILES_PER_WEEK_MAX,
  LINKS_PER_WEEK_MAX,
  MATERIALS_PREFIX,
  gradeProductIds,
  gradeSubsOn,
  materialsCount,
  readClassMaterials,
  readConfig,
  readPurchases,
  readWeekMaterials,
  updateConfig,
  updateWeekMaterials,
  type WeekMaterials,
} from "@/core/grade-subs/store.server";
import {
  accessByClass,
  accessEndsAt,
  calendar,
  parseConfig,
  type GradeConfig,
} from "@/core/grade-subs/model";
import { selectIn } from "@/core/courses/db.server";
import { UserError } from "@/core/i18n/user-error";
import { isIssuedUploadKey } from "@/core/storage/upload";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { serverFailure } from "@/lib/server-failure";

/**
 * Админка «Классы и недели» (персональный модуль, settings.grade_subs):
 * четверти, классы, предметы, товары подписки, материалы по неделям и кто
 * сейчас подписан. Правила недель — в core/grade-subs/model.
 */

function ensureOn(ctx: TenantContext) {
  if (!gradeSubsOn(ctx))
    throw new UserError("err.gradeSubs.off", "Подписки по классам не подключены у этого магазина.");
}

export type GradeProduct = { id: string; name: string; price: number; currency: string };
export type GradeSubscriber = {
  telegramId: number;
  name: string;
  username: string | null;
  classId: string;
  /** До какого момента открыт доступ (мс), null — оплаченных недель нет. */
  until: number | null;
};

export async function gradeSubsPage(ctx: TenantContext, now = Date.now()) {
  ensureOn(ctx);
  const cfg = await readConfig(ctx);
  const weeks = calendar(cfg, ctx.timezone);
  const { data: rows, error } = await ctx.db
    .from("products")
    .select("id, name, price, currency, fulfillment_kind")
    .eq("fulfillment_kind", "digital")
    .order("name")
    .order("id");
  if (error) throw serverFailure(`Товары подписок: ${error.message}`);
  const products: GradeProduct[] = (rows ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    price: Number(r.price),
    currency: r.currency ?? "KZT",
  }));

  // Сколько материалов в каждой клетке «предмет × неделя»: ключ `класс:предмет:четверть:номер`.
  const counts: Record<string, number> = {};
  for (const cls of cfg.classes) {
    const all = await readClassMaterials(ctx, cls.id);
    for (const [key, m] of all) counts[key.slice(MATERIALS_PREFIX.length)] = materialsCount(m);
  }

  // Подписчики: у кого по классу есть оплаченные недели.
  const purchases = await readPurchases(ctx, cfg);
  const subs: GradeSubscriber[] = [];
  for (const [telegramId, list] of purchases) {
    for (const [classId, acc] of accessByClass(weeks, list))
      subs.push({ telegramId, name: "", username: null, classId, until: accessEndsAt(weeks, acc) });
  }
  const people = await selectIn<{
    telegram_id: number;
    first_name: string | null;
    last_name: string | null;
    username: string | null;
  }>("подписчики", [...new Set(subs.map((s) => s.telegramId))], (chunk) =>
    ctx.db
      .from("bot_users")
      .select("telegram_id, first_name, last_name, username")
      .in("telegram_id", chunk as number[]),
  );
  const byTg = new Map(people.map((p) => [Number(p.telegram_id), p]));
  for (const s of subs) {
    const p = byTg.get(s.telegramId);
    s.name = [p?.first_name, p?.last_name].filter(Boolean).join(" ") || String(s.telegramId);
    s.username = p?.username ?? null;
  }
  subs.sort((a, b) => (b.until ?? 0) - (a.until ?? 0) || a.telegramId - b.telegramId);

  return {
    cfg,
    weeks: weeks.map((w) => ({
      key: w.key,
      quarterId: w.quarterId,
      no: w.no,
      day: w.day,
      holiday: w.holiday,
      startsAt: w.startsAt,
      endsAt: w.endsAt,
    })),
    now,
    timezone: ctx.timezone,
    products,
    counts,
    subscribers: subs,
  };
}

/** Сохранить настройку целиком (как её прислала страница), проверив товары и id. */
export async function saveGradeConfig(ctx: TenantContext, input: unknown): Promise<GradeConfig> {
  ensureOn(ctx);
  const next = parseConfig(input);
  const raw = input as {
    classes?: Array<{ title?: unknown; subjects?: unknown[] }>;
    quarters?: Array<{ title?: unknown }>;
  };
  const titled = (v: unknown) => typeof v === "string" && v.trim() !== "";
  // Разбор отбрасывает битое по одной записи; здесь — молча ничего не теряем.
  const classesOk =
    (raw.classes?.length ?? 0) === next.classes.length &&
    (raw.classes ?? []).every(
      (c, i) => titled(c.title) && (c.subjects?.length ?? 0) === next.classes[i]!.subjects.length,
    );
  if (!classesOk)
    throw new UserError(
      "err.gradeSubs.badClass",
      "Проверьте классы: у каждого класса и предмета нужно название.",
    );
  if (
    (raw.quarters?.length ?? 0) !== next.quarters.length ||
    !(raw.quarters ?? []).every((q) => titled(q.title))
  )
    throw new UserError(
      "err.gradeSubs.badQuarter",
      "Проверьте четверти: нужны название, дата начала и число недель.",
    );
  // Один товар — один класс и один срок: иначе покупка откроет не то.
  const ids = gradeProductIds(next);
  if (new Set(ids).size !== ids.length)
    throw new UserError(
      "err.gradeSubs.sameProduct",
      "Один товар выбран дважды. У каждого срока каждого класса свой товар.",
    );
  if (ids.length > 0) {
    const { data, error } = await ctx.db
      .from("products")
      .select("id")
      .in("id", ids)
      .eq("fulfillment_kind", "digital");
    if (error) throw serverFailure(`Товары подписок: ${error.message}`);
    if ((data ?? []).length !== ids.length)
      throw new UserError(
        "err.gradeSubs.product",
        "Товар подписки не найден среди цифровых товаров магазина.",
      );
  }
  const saved = await updateConfig(ctx, () => next);
  if (!saved) throw serverFailure("Настройка подписок не сохранилась");
  return saved;
}

/** Материалы одной клетки (для окна правки). */
export async function gradeWeekMaterials(
  ctx: TenantContext,
  at: { classId: string; subjectId: string; weekKey: string },
): Promise<WeekMaterials> {
  ensureOn(ctx);
  await ensureCell(ctx, at);
  return readWeekMaterials(ctx, at.classId, at.subjectId, at.weekKey);
}

async function ensureCell(
  ctx: TenantContext,
  at: { classId: string; subjectId: string; weekKey: string },
) {
  const cfg = await readConfig(ctx);
  const cls = cfg.classes.find((c) => c.id === at.classId);
  const subject = cls?.subjects.some((s) => s.id === at.subjectId);
  const week = calendar(cfg, ctx.timezone).some((w) => w.key === at.weekKey);
  if (!cls || !subject || !week)
    throw new UserError(
      "err.gradeSubs.cell",
      "Такой недели или предмета уже нет. Обновите страницу.",
    );
}

/** Заменить материалы клетки. Файлы — только загруженные в этот магазин. */
export async function saveGradeWeek(
  ctx: TenantContext,
  input: {
    classId: string;
    subjectId: string;
    weekKey: string;
    files: Array<{ path: string; name: string; size: number | null }>;
    links: Array<{ title: string; url: string }>;
  },
): Promise<WeekMaterials> {
  ensureOn(ctx);
  await ensureCell(ctx, input);
  if (input.files.length > FILES_PER_WEEK_MAX || input.links.length > LINKS_PER_WEEK_MAX)
    throw new UserError(
      "err.gradeSubs.tooMany",
      "В одной неделе предмета до {files} файлов и {links} ссылок.",
      { files: FILES_PER_WEEK_MAX, links: LINKS_PER_WEEK_MAX },
    );
  if (input.files.some((f) => !isIssuedUploadKey(ctx.tenant.id, f.path)))
    throw new UserError("err.gradeSubs.file", "Файл не найден. Загрузите его ещё раз.");
  if (input.links.some((l) => !/^https:\/\//i.test(l.url)))
    throw new UserError("err.gradeSubs.link", "Ссылка должна начинаться с https://");
  const saved = await updateWeekMaterials(
    ctx,
    input.classId,
    input.subjectId,
    input.weekKey,
    () => ({ files: input.files, links: input.links }),
  );
  if (!saved) throw serverFailure("Материалы недели не сохранились");
  return saved;
}
