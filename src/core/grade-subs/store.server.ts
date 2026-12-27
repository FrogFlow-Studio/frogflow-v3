import type { TenantContext } from "@/core/tenant/resolve.server";
import { pageAll } from "@/core/db/page";
import { readSetting, selectIn } from "@/core/courses/db.server";
import { updateSettingAtomic, updateSettingStamped } from "@/core/settings/settings";
import { serverFailure } from "@/lib/server-failure";
import {
  parseConfig,
  parseMarks,
  productTarget,
  type GradeConfig,
  type NotifyMarks,
  type Purchase,
} from "./model";

/**
 * Хранение модуля «Подписки по классам» без изменения схемы:
 * - `grade_subs` — настройка (четверти, классы, предметы, товары);
 * - `gsub_m:<класс>:<предмет>:<неделя>` — материалы одной недели;
 * - `gsub_n:<telegram>:<класс>` — отметки сообщений покупателю.
 * Подписки — вывод из выданных заказов (core/grade-subs/model).
 */
export const CONFIG_KEY = "grade_subs";
export const MATERIALS_PREFIX = "gsub_m:";
export const MARKS_PREFIX = "gsub_n:";

export const FILES_PER_WEEK_MAX = 20;
export const LINKS_PER_WEEK_MAX = 10;

export type WeekFile = { path: string; name: string; size: number | null };
export type WeekLink = { title: string; url: string };
export type WeekMaterials = { files: WeekFile[]; links: WeekLink[] };

export const materialsKey = (classId: string, subjectId: string, weekKey: string) =>
  `${MATERIALS_PREFIX}${classId}:${subjectId}:${weekKey}`;
export const marksKey = (telegramId: number, classId: string) =>
  `${MARKS_PREFIX}${telegramId}:${classId}`;

/** Модуль включён у магазина (флажок ставит оператор). */
export function gradeSubsOn(ctx: TenantContext): boolean {
  return ctx.tenant.settings.grade_subs === true;
}

export async function readConfig(ctx: TenantContext): Promise<GradeConfig> {
  return parseConfig(await readSetting(ctx, CONFIG_KEY));
}

/**
 * Изменить настройку: прочитать, поправить, записать условно на метку
 * записи (значение бывает больше 8 КБ — условие на него дало бы 431).
 * Чужая правка между чтением и записью не затирается: повтор перечитает.
 */
export async function updateConfig(
  ctx: TenantContext,
  change: (cfg: GradeConfig) => GradeConfig | null,
): Promise<GradeConfig | null> {
  let saved: GradeConfig | null = null;
  const r = await updateSettingStamped(ctx, CONFIG_KEY, (raw) => {
    const next = change(parseConfig(raw));
    saved = next ? parseConfig(next) : null;
    return saved ? JSON.stringify(saved) : null;
  });
  if (r === "failed") throw serverFailure("Настройка подписок не сохранилась");
  return r === "written" ? saved : null;
}

const isHttps = (u: string) => {
  try {
    return new URL(u).protocol === "https:";
  } catch {
    return false;
  }
};

export function parseMaterials(raw: string | null): WeekMaterials {
  if (!raw) return { files: [], links: [] };
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    const files = (Array.isArray(o.files) ? o.files : [])
      .slice(0, FILES_PER_WEEK_MAX)
      .flatMap((f): WeekFile[] => {
        const r = f as Record<string, unknown>;
        const path = typeof r?.path === "string" ? r.path : "";
        if (!path) return [];
        const name =
          typeof r.name === "string" && r.name.trim() ? r.name.trim().slice(0, 120) : path;
        const size = typeof r.size === "number" && r.size >= 0 ? r.size : null;
        return [{ path, name, size }];
      });
    const links = (Array.isArray(o.links) ? o.links : [])
      .slice(0, LINKS_PER_WEEK_MAX)
      .flatMap((l): WeekLink[] => {
        const r = l as Record<string, unknown>;
        const url = typeof r?.url === "string" ? r.url.trim() : "";
        if (!isHttps(url)) return [];
        const title = typeof r.title === "string" ? r.title.trim().slice(0, 120) : "";
        return [{ title: title || url, url }];
      });
    return { files, links };
  } catch {
    return { files: [], links: [] };
  }
}

export const materialsCount = (m: WeekMaterials) => m.files.length + m.links.length;

export async function readWeekMaterials(
  ctx: TenantContext,
  classId: string,
  subjectId: string,
  weekKey: string,
): Promise<WeekMaterials> {
  return parseMaterials(await readSetting(ctx, materialsKey(classId, subjectId, weekKey)));
}

/** Все материалы класса: ключ настройки → материалы. Постранично, ошибка — сбой. */
export async function readClassMaterials(
  ctx: TenantContext,
  classId: string,
): Promise<Map<string, WeekMaterials>> {
  const prefix = `${MATERIALS_PREFIX}${classId}:`;
  const rows = await pageAll<{ key: string; value: string | null }>(
    (from, to) =>
      ctx.db
        .from("app_settings")
        .select("key, value")
        .like("key", `${prefix}%`)
        .order("key")
        .range(from, to),
    "материалы класса",
  );
  const out = new Map<string, WeekMaterials>();
  for (const r of rows) out.set(r.key, parseMaterials(r.value));
  return out;
}

/** Есть ли в неделе класса хоть один файл (по любому предмету). */
export function weekFilled(
  all: ReadonlyMap<string, WeekMaterials>,
  classId: string,
  weekKey: string,
): boolean {
  for (const [key, m] of all)
    if (key.startsWith(`${MATERIALS_PREFIX}${classId}:`) && key.endsWith(`:${weekKey}`))
      if (materialsCount(m) > 0) return true;
  return false;
}

/**
 * Изменить материалы недели условной записью (метка записи): двое в админке
 * одновременно не затрут файлы друг друга.
 */
export async function updateWeekMaterials(
  ctx: TenantContext,
  classId: string,
  subjectId: string,
  weekKey: string,
  change: (m: WeekMaterials) => WeekMaterials | null,
): Promise<WeekMaterials | null> {
  let saved: WeekMaterials | null = null;
  const r = await updateSettingStamped(ctx, materialsKey(classId, subjectId, weekKey), (raw) => {
    const next = change(parseMaterials(raw));
    saved = next ? parseMaterials(JSON.stringify(next)) : null;
    return saved ? JSON.stringify(saved) : null;
  });
  if (r === "failed") throw serverFailure("Материалы недели не сохранились");
  return r === "written" ? saved : null;
}

type ItemRow = { id: string; order_id: number; product_id: string | null };
type OrderRow = { id: number; status: string; telegram_id: number | null; created_at: string };

/** Товары модуля: id → класс и срок. */
export function gradeProductIds(cfg: GradeConfig): string[] {
  return cfg.classes.flatMap((c) => Object.values(c.products).filter(Boolean) as string[]);
}

/**
 * Покупки подписок из заказов: только выданные (оплата подтверждена).
 * `telegramId` — одного покупателя, без него — всех (для крона).
 * Результат: покупатель → его покупки.
 */
export async function readPurchases(
  ctx: TenantContext,
  cfg: GradeConfig,
  telegramId?: number,
): Promise<Map<number, Purchase[]>> {
  const productIds = gradeProductIds(cfg);
  const out = new Map<number, Purchase[]>();
  if (productIds.length === 0) return out;
  let orders: OrderRow[];
  if (telegramId != null) {
    orders = await pageAll<OrderRow>(
      (from, to) =>
        ctx.db
          .from("orders")
          .select("id, status, telegram_id, created_at")
          .eq("telegram_id", telegramId)
          .eq("status", "delivered")
          .order("id")
          .range(from, to),
      "заказы покупателя",
    );
  } else {
    const items = await pageAll<ItemRow>(
      (from, to) =>
        ctx.db
          .from("order_items")
          .select("id, order_id, product_id")
          .in("product_id", productIds)
          .order("id")
          .range(from, to),
      "позиции подписок",
    );
    orders = await selectIn<OrderRow>(
      "заказы подписок",
      items.map((i) => i.order_id),
      (chunk) =>
        ctx.db
          .from("orders")
          .select("id, status, telegram_id, created_at")
          .in("id", chunk as number[])
          .eq("status", "delivered"),
    );
  }
  const byId = new Map(orders.map((o) => [o.id, o]));
  if (byId.size === 0) return out;
  const items = await selectIn<ItemRow>("позиции заказов", [...byId.keys()], (chunk) =>
    ctx.db
      .from("order_items")
      .select("id, order_id, product_id")
      .in("order_id", chunk as number[]),
  );
  for (const it of items) {
    const o = byId.get(it.order_id);
    const target = it.product_id ? productTarget(cfg, it.product_id) : null;
    if (!o?.telegram_id || !target) continue;
    const at = Date.parse(o.created_at);
    if (!Number.isFinite(at)) continue;
    const list = out.get(o.telegram_id) ?? [];
    list.push({ orderId: o.id, itemId: String(it.id), at, ...target });
    out.set(o.telegram_id, list);
  }
  return out;
}

export async function readMarks(
  ctx: TenantContext,
  telegramId: number,
  classId: string,
): Promise<NotifyMarks> {
  return parseMarks(await readSetting(ctx, marksKey(telegramId, classId)));
}

/**
 * Поставить отметку сообщения условной записью ДО отправки. true — отметку
 * поставил этот вызов, и только он шлёт сообщение; false — уже стояла
 * (повтор крона, два крона сразу) или запись не удалась.
 */
export async function claimMark(
  ctx: TenantContext,
  telegramId: number,
  classId: string,
  field: keyof NotifyMarks,
  value: string,
): Promise<boolean> {
  const r = await updateSettingAtomic(ctx, marksKey(telegramId, classId), (raw) => {
    const marks = parseMarks(raw);
    if (marks[field] === value) return null;
    return JSON.stringify({ ...marks, [field]: value });
  });
  return r === "written";
}
