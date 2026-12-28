import type { TenantContext } from "@/core/tenant/resolve.server";
import { pageAll } from "@/core/db/page";
import { readSetting, selectIn } from "@/core/courses/db.server";
import { trySetSetting, updateSettingAtomic, updateSettingStamped } from "@/core/settings/settings";
import { serverFailure } from "@/lib/server-failure";
import {
  applyAdjustments,
  parseAdjustments,
  parseConfig,
  parseMarks,
  parseWeekDay,
  productTarget,
  WEEK_DAYS,
  type Adjustments,
  type GradeConfig,
  type NotifyMarks,
  type Purchase,
  type WeekDay,
} from "./model";

export { WEEK_DAYS, parseWeekDay, type WeekDay };

/**
 * Хранение модуля «Подписки по классам» без изменения схемы:
 * - `grade_subs` — настройка (четверти, классы, предметы, товары);
 * - `gsub_m:<класс>:<предмет>:<неделя>` — материалы одной недели;
 * - `gsub_n:<telegram>:<класс>` — отметки сообщений покупателю;
 * - `gsub_g:<telegram>` — ручные правки продавца (выданные недели, перенос класса);
 * - `gsub_x:<telegram>` — покупатель заблокировал бота (когда узнали);
 * - `gsub_f:<файл>` — file_id Telegram уже отправленного файла.
 * Подписки — вывод из выданных заказов и ручных правок (core/grade-subs/model).
 */
export const CONFIG_KEY = "grade_subs";
export const MATERIALS_PREFIX = "gsub_m:";
export const MARKS_PREFIX = "gsub_n:";
export const ADJUST_PREFIX = "gsub_g:";
export const BLOCKED_PREFIX = "gsub_x:";
export const FILE_PREFIX = "gsub_f:";

export const FILES_PER_WEEK_MAX = 20;
export const LINKS_PER_WEEK_MAX = 10;

export type WeekFile = {
  path: string;
  name: string;
  size: number | null;
  day?: WeekDay;
  /** Доступен без оплаты по кнопке «🎁 Бесплатный пример» (лид-магнит). */
  sample?: boolean;
};
export type WeekLink = {
  title: string;
  url: string;
  day?: WeekDay;
  /** Доступна без оплаты по кнопке «🎁 Бесплатный пример» (лид-магнит). */
  sample?: boolean;
};
export type WeekMaterials = { files: WeekFile[]; links: WeekLink[] };

/** Есть ли в материалах недели разбиение по дням (хотя бы у одного файла или ссылки). */
export function hasWeekDays(m: WeekMaterials): boolean {
  return m.files.some((f) => f.day != null) || m.links.some((l) => l.day != null);
}

/** Сколько разных учебных дней (Пн–Пт) заполнено в этой клетке. */
export function distinctWeekDaysCount(m: WeekMaterials): number {
  const days = new Set<WeekDay>();
  for (const f of m.files) if (f.day != null) days.add(f.day);
  for (const l of m.links) if (l.day != null) days.add(l.day);
  return days.size;
}

/** Есть ли в материалах хотя бы один бесплатный пример (`sample: true`). */
export function hasSampleMaterials(m: WeekMaterials): boolean {
  return m.files.some((f) => f.sample === true) || m.links.some((l) => l.sample === true);
}

/** Только бесплатные примеры (`sample: true`) из материалов недели. */
export function filterSampleMaterials(m: WeekMaterials): WeekMaterials {
  return {
    files: m.files.filter((f) => f.sample === true),
    links: m.links.filter((l) => l.sample === true),
  };
}

/** Материалы одного дня (`1..5`) или общие на всю неделю (`0` = без дня). */
export function filterMaterialsByDay(m: WeekMaterials, day: WeekDay | 0): WeekMaterials {
  const match = (d: WeekDay | undefined) => (day === 0 ? d == null : d === day);
  return {
    files: m.files.filter((f) => match(f.day)),
    links: m.links.filter((l) => match(l.day)),
  };
}

export const materialsKey = (classId: string, subjectId: string, weekKey: string) =>
  `${MATERIALS_PREFIX}${classId}:${subjectId}:${weekKey}`;
export const marksKey = (telegramId: number, classId: string) =>
  `${MARKS_PREFIX}${telegramId}:${classId}`;
export const adjustKey = (telegramId: number) => `${ADJUST_PREFIX}${telegramId}`;
export const blockedKey = (telegramId: number) => `${BLOCKED_PREFIX}${telegramId}`;
export const fileKey = (path: string) => `${FILE_PREFIX}${path}`;

/** Все строки настроек с префиксом: ключ без префикса → значение. Постранично. */
async function readPrefixed(
  ctx: TenantContext,
  prefix: string,
  what: string,
): Promise<Map<string, string | null>> {
  const rows = await pageAll<{ key: string; value: string | null }>(
    (from, to) =>
      ctx.db
        .from("app_settings")
        .select("key, value")
        .like("key", `${prefix}%`)
        .order("key")
        .range(from, to),
    what,
  );
  return new Map(rows.map((r) => [r.key.slice(prefix.length), r.value]));
}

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
        const day = parseWeekDay(r.day);
        const sample = r.sample === true;
        return [{ path, name, size, ...(day ? { day } : {}), ...(sample ? { sample: true } : {}) }];
      });
    const links = (Array.isArray(o.links) ? o.links : [])
      .slice(0, LINKS_PER_WEEK_MAX)
      .flatMap((l): WeekLink[] => {
        const r = l as Record<string, unknown>;
        const url = typeof r?.url === "string" ? r.url.trim() : "";
        if (!isHttps(url)) return [];
        const title = typeof r.title === "string" ? r.title.trim().slice(0, 120) : "";
        const day = parseWeekDay(r.day);
        const sample = r.sample === true;
        return [
          {
            title: title || url,
            url,
            ...(day ? { day } : {}),
            ...(sample ? { sample: true } : {}),
          },
        ];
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
 * Покупки подписок из заказов: только выданные (оплата подтверждена), с
 * ручными правками продавца. `telegramId` — одного покупателя, без него —
 * всех (для крона). Результат: покупатель → его покупки.
 */
export async function readPurchases(
  ctx: TenantContext,
  cfg: GradeConfig,
  telegramId?: number,
): Promise<Map<number, Purchase[]>> {
  const productIds = gradeProductIds(cfg);
  const out = new Map<number, Purchase[]>();
  let orders: OrderRow[] = [];
  if (productIds.length === 0) {
    // Товаров ещё нет — заказов подписок тоже, остаются ручные выдачи.
  } else if (telegramId != null) {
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
    const items: ItemRow[] = [];
    for (let i = 0; i < productIds.length; i += 200) {
      const chunk = productIds.slice(i, i + 200);
      const part = await pageAll<ItemRow>(
        (from, to) =>
          ctx.db
            .from("order_items")
            .select("id, order_id, product_id")
            .in("product_id", chunk)
            .order("id")
            .range(from, to),
        "позиции подписок",
      );
      items.push(...part);
    }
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
  if (byId.size > 0) await collectPurchases(ctx, cfg, byId, out);
  // Ручные правки продавца: перенос класса и выданные недели (подарок, компенсация).
  const adjustments =
    telegramId != null
      ? new Map([[telegramId, await readAdjustments(ctx, telegramId)]])
      : await readAllAdjustments(ctx);
  const classes = new Set(cfg.classes.map((c) => c.id));
  for (const [tg, adj] of adjustments) {
    if (!adj.grants.length && !adj.moves.length) continue;
    const list = applyAdjustments(out.get(tg) ?? [], adj).filter((p) => classes.has(p.classId));
    if (list.length) out.set(tg, list);
    else out.delete(tg);
  }
  return out;
}

async function collectPurchases(
  ctx: TenantContext,
  cfg: GradeConfig,
  byId: Map<number, OrderRow>,
  out: Map<number, Purchase[]>,
): Promise<void> {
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
}

export async function readAdjustments(ctx: TenantContext, telegramId: number) {
  return parseAdjustments(await readSetting(ctx, adjustKey(telegramId)));
}

export async function readAllAdjustments(ctx: TenantContext): Promise<Map<number, Adjustments>> {
  const out = new Map<number, Adjustments>();
  for (const [k, v] of await readPrefixed(ctx, ADJUST_PREFIX, "правки подписок")) {
    const tg = Number(k);
    if (Number.isSafeInteger(tg)) out.set(tg, parseAdjustments(v));
  }
  return out;
}

/**
 * Изменить правки покупателя условной записью на метку: две вкладки
 * админки одновременно не затрут выдачу друг друга. null — отказ `change`.
 */
export async function updateAdjustments(
  ctx: TenantContext,
  telegramId: number,
  change: (a: Adjustments) => Adjustments | null,
): Promise<Adjustments | null> {
  let saved: Adjustments | null = null;
  const r = await updateSettingStamped(ctx, adjustKey(telegramId), (raw) => {
    const next = change(parseAdjustments(raw));
    saved = next ? parseAdjustments(JSON.stringify(next)) : null;
    return saved ? JSON.stringify(saved) : null;
  });
  if (r === "failed") throw serverFailure("Правка подписки не сохранилась");
  return r === "written" ? saved : null;
}

/** Покупатели, заблокировавшие бота: telegram → когда узнали (ISO). */
export async function readBlocked(ctx: TenantContext): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  for (const [k, v] of await readPrefixed(ctx, BLOCKED_PREFIX, "заблокировавшие бота"))
    if (v && Number.isSafeInteger(Number(k))) out.set(Number(k), v);
  return out;
}

/** Отметить «заблокировал бота»: только для продавца, сбой записи не мешает крону. */
export async function markBlocked(ctx: TenantContext, telegramId: number, now = new Date()) {
  await trySetSetting(ctx, blockedKey(telegramId), now.toISOString());
}

/** Покупатель снова написал боту: отметку снимаем (если была). */
export async function clearBlocked(ctx: TenantContext, telegramId: number): Promise<void> {
  if (await readSetting(ctx, blockedKey(telegramId))) {
    const { error } = await ctx.db.from("app_settings").delete().eq("key", blockedKey(telegramId));
    if (error) console.warn(`[grade-subs] отметка блокировки не снята: ${error.message}`);
  }
}

export type CachedFile = { id: string; kind: "document" | "photo" };

/** file_id Telegram для файла хранилища, если он уже уходил этим ботом. */
export async function cachedFile(ctx: TenantContext, path: string): Promise<CachedFile | null> {
  const raw = await readSetting(ctx, fileKey(path));
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    const id = typeof o.id === "string" ? o.id : "";
    const kind = o.kind === "photo" ? "photo" : "document";
    return id ? { id, kind } : null;
  } catch {
    return null;
  }
}

/** Запомнить file_id: следующая отправка — без трафика хранилища и загрузки. */
export async function rememberFile(ctx: TenantContext, path: string, file: CachedFile) {
  await trySetSetting(ctx, fileKey(path), JSON.stringify(file));
}

/** Забыть file_id (Telegram его не принял: бот сменили, файл удалён). */
export async function forgetFile(ctx: TenantContext, path: string): Promise<void> {
  const { error } = await ctx.db.from("app_settings").delete().eq("key", fileKey(path));
  if (error) console.warn(`[grade-subs] file_id не забыт: ${error.message}`);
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
