import {
  FILES_PER_WEEK_MAX,
  LINKS_PER_WEEK_MAX,
  MATERIALS_PREFIX,
  claimMark,
  distinctWeekDaysCount,
  filterMaterialsByDay,
  gradeProductIds,
  hasSampleMaterials,
  markBlocked,
  readAllAdjustments,
  readBlocked,
  updateAdjustments,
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
  ADJUSTMENTS_MAX,
  GRANT_WEEKS_MAX,
  PERIODS,
  REASON_MAX,
  accessByClass,
  accessEndsAt,
  calendar,
  parseConfig,
  weekIndexAt,
  type GradeConfig,
  type Period,
} from "@/core/grade-subs/model";
import { gradeStartClass, gradeStartLink } from "@/channels/telegram/grade-subs/link";
import { selectIn } from "@/core/courses/db.server";
import { recordOrderEvent } from "@/core/orders/events";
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

export type GradeProduct = {
  id: string;
  name: string;
  price: number;
  currency: string;
  /** Ссылка, которую выдаёт оплаченный заказ (для подписки — вход в бота). */
  fileUrl: string | null;
};
/** Одна строка истории подписчика: покупка, ручная выдача или перенос. */
export type GradeEntry =
  | {
      kind: "order";
      itemId: string;
      orderId: number;
      period: Period;
      at: number;
      /** Сколько учебных недель дала (с учётом правил и продлений). */
      weeks: number;
      /** Перенесена из другого класса (id прежнего класса). */
      movedFrom: string | null;
      reason: string;
    }
  | { kind: "grant"; grantId: string; at: number; weeks: number; reason: string; by: string };

export type GradeSubscriber = {
  telegramId: number;
  name: string;
  username: string | null;
  classId: string;
  /** До какого момента открыт доступ (мс), null — оплаченных недель нет. */
  until: number | null;
  /** Сколько учебных недель оплачено всего. */
  paidWeeks: number;
  /** Заблокировал бота (когда узнали, ISO). */
  blocked: string | null;
  history: GradeEntry[];
};

/** Цифры класса для продавца. */
export type GradeStats = {
  classId: string;
  active: number;
  /** Доступ кончается в ближайшие 7 дней. */
  ending: number;
  /** Был доступ, кончился и не продлён. */
  ended: number;
  blocked: number;
};

/** Шаги запуска: что ещё сделать, чтобы бот продавал. */
export type GradeSetup = {
  bot: string | null;
  tokenOk: boolean;
  /** Есть чем заплатить: способ оплаты с реквизитами, Kaspi Pay или Robokassa. */
  payOk: boolean;
  quarters: boolean;
  classOpen: boolean;
  /** Открытые классы без единого товара. */
  noProducts: string[];
  /** Товары подписки без ссылки на бота: после оплаты подписка не откроется. */
  badLinks: string[];
};

const DAY_MS = 86_400_000;

export async function gradeSubsPage(ctx: TenantContext, now = Date.now()) {
  ensureOn(ctx);
  const cfg = await readConfig(ctx);
  const weeks = calendar(cfg, ctx.timezone);
  const { data: rows, error } = await ctx.db
    .from("products")
    .select("id, name, price, currency, fulfillment_kind, file_url")
    .eq("fulfillment_kind", "digital")
    .order("name")
    .order("id");
  if (error) throw serverFailure(`Товары подписок: ${error.message}`);
  const products: GradeProduct[] = (rows ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    price: Number(r.price),
    currency: r.currency ?? "KZT",
    fileUrl: r.file_url ?? null,
  }));

  // Сколько материалов, дней недели (Пн–Пт) и есть ли бесплатные примеры в каждой клетке.
  const counts: Record<string, number> = {};
  const dayCounts: Record<string, number> = {};
  const hasSample: Record<string, boolean> = {};
  for (const cls of cfg.classes) {
    const all = await readClassMaterials(ctx, cls.id);
    for (const [key, m] of all) {
      const cellKey = key.slice(MATERIALS_PREFIX.length);
      counts[cellKey] = materialsCount(m);
      const dc = distinctWeekDaysCount(m);
      if (dc > 0) dayCounts[cellKey] = dc;
      if (hasSampleMaterials(m)) hasSample[cellKey] = true;
    }
  }

  // Подписчики: у кого по классу есть оплаченные недели.
  const purchases = await readPurchases(ctx, cfg);
  const adjustments = await readAllAdjustments(ctx);
  const blocked = await readBlocked(ctx);
  const subs: GradeSubscriber[] = [];
  for (const [telegramId, list] of purchases) {
    const adj = adjustments.get(telegramId);
    for (const [classId, acc] of accessByClass(weeks, list)) {
      const given = new Map(acc.byPurchase.map((b) => [b.itemId, b.weeks.length]));
      const history: GradeEntry[] = list
        .filter((p) => p.classId === classId)
        .sort((a, b) => a.at - b.at)
        .map((p): GradeEntry => {
          const weeksGot = given.get(p.itemId) ?? 0;
          if (p.itemId.startsWith("g:")) {
            const g = adj?.grants.find((x) => `g:${x.id}` === p.itemId);
            return {
              kind: "grant",
              grantId: p.itemId.slice(2),
              at: p.at,
              weeks: weeksGot,
              reason: g?.reason ?? "",
              by: g?.by ?? "",
            };
          }
          const move = adj?.moves.filter((m) => m.itemId === p.itemId).at(-1);
          return {
            kind: "order",
            itemId: p.itemId,
            orderId: p.orderId,
            period: p.period,
            at: p.at,
            weeks: weeksGot,
            movedFrom: move ? move.from : null,
            reason: move?.reason ?? "",
          };
        });
      subs.push({
        telegramId,
        name: "",
        username: null,
        classId,
        until: accessEndsAt(weeks, acc),
        paidWeeks: acc.weeks.length,
        blocked: blocked.get(telegramId) ?? null,
        history,
      });
    }
  }
  const people = await selectIn<{
    telegram_id: number;
    first_name: string | null;
    last_name: string | null;
    username: string | null;
  }>("подписчики", [...new Set(subs.map((x) => x.telegramId))], (chunk) =>
    ctx.db
      .from("bot_users")
      .select("telegram_id, first_name, last_name, username")
      .in("telegram_id", chunk as number[]),
  );
  const byTg = new Map(people.map((p) => [Number(p.telegram_id), p]));
  for (const x of subs) {
    const p = byTg.get(x.telegramId);
    x.name = [p?.first_name, p?.last_name].filter(Boolean).join(" ") || String(x.telegramId);
    x.username = p?.username ?? null;
  }
  subs.sort((a, b) => (b.until ?? 0) - (a.until ?? 0) || a.telegramId - b.telegramId);

  const stats: GradeStats[] = cfg.classes.map((c) => {
    const mine = subs.filter((x) => x.classId === c.id);
    return {
      classId: c.id,
      active: mine.filter((x) => x.until != null && x.until > now).length,
      ending: mine.filter((x) => x.until != null && x.until > now && x.until - now <= 7 * DAY_MS)
        .length,
      ended: mine.filter((x) => x.until != null && x.until <= now).length,
      blocked: mine.filter((x) => x.blocked).length,
    };
  });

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
      openedNow: Boolean(w.openedNow),
    })),
    now,
    timezone: ctx.timezone,
    products,
    counts,
    dayCounts,
    hasSample,
    subscribers: subs,
    stats,
    setup: gradeSetup(ctx, cfg, products, await canTakePayment(ctx)),
  };
}

/**
 * Может ли магазин принять оплату подписки: активный способ оплаты
 * (реквизиты, чек) или готовая касса Kaspi Pay / Robokassa. Без этого
 * покупатель дойдёт до «Купить» и упрётся в пустой выбор оплаты.
 */
async function canTakePayment(ctx: TenantContext): Promise<boolean> {
  const { count, error } = await ctx.db
    .from("payment_methods")
    .select("id", { count: "exact", head: true })
    .eq("is_active", true);
  if (error) throw serverFailure(`Способы оплаты: ${error.message}`);
  if ((count ?? 0) > 0) return true;
  const { kaspiApipayFor, robokassaFor } = await import("@/core/payments/payment");
  if ((await kaspiApipayFor(ctx)).ready) return true;
  return (await robokassaFor(ctx)).ready;
}

function gradeSetup(
  ctx: TenantContext,
  cfg: GradeConfig,
  products: GradeProduct[],
  payOk: boolean,
): GradeSetup {
  const byId = new Map(products.map((p) => [p.id, p]));
  const badLinks: string[] = [];
  for (const c of cfg.classes)
    for (const p of PERIODS) {
      const pid = c.products[p];
      const prod = pid ? byId.get(pid) : undefined;
      if (prod && (prod.fileUrl == null || gradeStartClass(prod.fileUrl) === null))
        badLinks.push(prod.id);
    }
  return {
    bot: ctx.tenant.settings.telegram?.username ?? null,
    tokenOk: Boolean(ctx.tenant.telegramTokenEnc),
    payOk,
    quarters: cfg.quarters.length > 0,
    classOpen: cfg.classes.some((c) => c.open),
    noProducts: cfg.classes
      .filter((c) => c.open && PERIODS.every((p) => !c.products[p]))
      .map((c) => c.id),
    badLinks,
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
    files: Array<{
      path: string;
      name: string;
      size: number | null;
      day?: 1 | 2 | 3 | 4 | 5;
      sample?: boolean;
    }>;
    links: Array<{ title: string; url: string; day?: 1 | 2 | 3 | 4 | 5; sample?: boolean }>;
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

/**
 * Тестовая отправка сохранённых материалов недели (или выбранного дня) владельцу
 * в Telegram, чтобы проверить файлы, подписи и ссылки прямо в боте до запуска.
 */
export async function testGradeWeek(
  ctx: TenantContext,
  input: { classId: string; subjectId: string; weekKey: string; day?: 0 | 1 | 2 | 3 | 4 | 5 },
  isOwner: boolean,
): Promise<{ ok: true; target: "you" | "chat" }> {
  ensureOn(ctx);
  const { adminTelegramApi } = await import("@/channels/telegram/notify");
  const { adminRecipients } = await import("@/core/notify/recipients");
  const { sendWeekMaterials } = await import("@/channels/telegram/grade-subs/send.server");
  const { COPY } = await import("@/channels/telegram/copy");
  const { GRADE_COPY, dayLabel } = await import("@/channels/telegram/grade-subs/copy");
  const api = adminTelegramApi(ctx);
  if (!api)
    throw new UserError(
      "err.gradeSubs.noBot",
      "Сначала подключите бота: «Настройки» → «Каналы» → Telegram.",
    );
  const own = isOwner && ctx.tenant.ownerTelegramId ? ctx.tenant.ownerTelegramId : null;
  let chatId: number | null = own;
  let target: "you" | "chat" = "you";
  if (!chatId) {
    const rec = await adminRecipients(ctx);
    const first = rec.map(Number).find((n) => Number.isSafeInteger(n) && n !== 0);
    if (first) {
      chatId = first;
      target = "chat";
    }
  }
  if (!chatId)
    throw new UserError(
      "err.gradeSubs.noTestChat",
      "Некуда отправить проверку: укажите Telegram ID в «Настройках» → «Магазин».",
    );
  const cfg = await readConfig(ctx);
  const cls = cfg.classes.find((c) => c.id === input.classId);
  const subject = cls?.subjects.find((s) => s.id === input.subjectId);
  const week = calendar(cfg, ctx.timezone).find((w) => w.key === input.weekKey);
  if (!cls || !subject || !week)
    throw new UserError(
      "err.gradeSubs.cell",
      "Такой недели или предмета уже нет. Обновите страницу.",
    );
  const mats = await readWeekMaterials(ctx, input.classId, input.subjectId, input.weekKey);
  const day = input.day && input.day >= 1 && input.day <= 5 ? input.day : 0;
  const chosen = day ? filterMaterialsByDay(mats, day) : mats;
  if (materialsCount(chosen) === 0)
    throw new UserError(
      "err.gradeSubs.testEmpty",
      "Сначала добавьте и сохраните хотя бы один файл или ссылку.",
    );
  const locale = ctx.tenant.settings.default_locale ?? "ru";
  const title = day
    ? GRADE_COPY[locale].weekFileDay(subject.title, week.no, dayLabel(week.day, day, locale))
    : GRADE_COPY[locale].weekFile(subject.title, week.no);
  const testWm =
    cfg.watermark || ctx.tenant.settings.delivery?.pdf_watermark === true
      ? {
          buyer: { display_name: ctx.tenant.name, telegram_id: chatId },
          orderNo: null,
        }
      : null;
  const res = await sendWeekMaterials(
    ctx,
    api,
    chatId,
    COPY[locale],
    `👁 ${title}`,
    chosen,
    cfg.protect,
    undefined,
    testWm,
  );
  if (res !== "sent")
    throw new UserError(
      "err.gradeSubs.testFailed",
      "Не удалось отправить в Telegram. Убедитесь, что вы нажали /start в этом боте.",
    );
  return { ok: true, target };
}

/** Открыть неделю досрочно (или вернуть открытие по расписанию). */
export async function toggleGradeWeekOpen(
  ctx: TenantContext,
  input: { weekKey: string; open: boolean },
): Promise<{ ok: true; openedNow: string[] }> {
  ensureOn(ctx);
  const saved = await updateConfig(ctx, (cfg) => {
    const exists = calendar(cfg, ctx.timezone).some((w) => w.key === input.weekKey && !w.holiday);
    if (!exists)
      throw new UserError(
        "err.gradeSubs.cell",
        "Такой недели или предмета уже нет. Обновите страницу.",
      );
    const set = new Set(cfg.openedNow ?? []);
    if (input.open) set.add(input.weekKey);
    else set.delete(input.weekKey);
    return { ...cfg, openedNow: [...set] };
  });
  if (!saved) throw serverFailure("Настройка подписок не сохранилась");
  return { ok: true, openedNow: saved.openedNow ?? [] };
}

/** Обновить цены привязанных товаров класса прямо из «Классов и недель». */
export async function updateGradePrices(
  ctx: TenantContext,
  input: { classId: string; prices: Partial<Record<Period, number>> },
): Promise<{ ok: true; updated: number }> {
  ensureOn(ctx);
  const cfg = await readConfig(ctx);
  const cls = cfg.classes.find((c) => c.id === input.classId);
  if (!cls)
    throw new UserError(
      "err.gradeSubs.cell",
      "Такой недели или предмета уже нет. Обновите страницу.",
    );
  const todo = PERIODS.filter((p) => cls.products[p] && input.prices[p] != null);
  if (!todo.length)
    throw new UserError("err.gradeSubs.price", "Укажите цену хотя бы одного срока.");
  for (const p of todo) {
    const val = input.prices[p]!;
    if (!Number.isInteger(val) || val < 1 || val > PRICE_MAX)
      throw new UserError("err.gradeSubs.price", "Укажите цену хотя бы одного срока.");
  }
  let updated = 0;
  try {
    for (const p of todo) {
      const pid = cls.products[p]!;
      const { data, error } = await ctx.db
        .from("products")
        .update({ price: input.prices[p]! })
        .eq("id", pid)
        .select("id");
      if (error) throw serverFailure(`Цена товара подписки: ${error.message}`);
      updated += (data ?? []).length;
    }
  } finally {
    const { noteCatalogChanged } = await import("@/core/catalog/active-cache");
    await noteCatalogChanged(ctx);
  }
  return { ok: true, updated };
}

/* ───────── Ручные правки подписчика ───────── */

function cleanReason(reason: string): string {
  const r = reason.trim().slice(0, REASON_MAX);
  if (!r) throw new UserError("err.gradeSubs.reason", "Напишите причину: она останется в истории.");
  return r;
}

const shortId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/** Последний заказ покупателя по классу: к нему пишется событие в историю заказа. */
async function lastOrderOf(
  ctx: TenantContext,
  cfg: GradeConfig,
  telegramId: number,
  classId: string,
): Promise<number | null> {
  const list = (await readPurchases(ctx, cfg, telegramId)).get(telegramId) ?? [];
  const mine = list.filter((p) => p.classId === classId && p.orderId > 0);
  return mine.length ? mine.sort((a, b) => a.at - b.at).at(-1)!.orderId : null;
}

/**
 * Выдать покупателю N учебных недель класса (подарок, компенсация,
 * продление): как покупка «N недель» сейчас — продолжает с недели после
 * последней оплаченной. В истории подписчика и заказа — с причиной.
 */
export async function grantGradeWeeks(
  ctx: TenantContext,
  input: { telegramId: number; classId: string; weeks: number; reason: string },
  actor: string,
  now = Date.now(),
): Promise<{ ok: true; grantId: string }> {
  ensureOn(ctx);
  const cfg = await readConfig(ctx);
  const cls = cfg.classes.find((c) => c.id === input.classId);
  if (!cls)
    throw new UserError(
      "err.gradeSubs.cell",
      "Такой недели или предмета уже нет. Обновите страницу.",
    );
  if (!Number.isInteger(input.weeks) || input.weeks < 1 || input.weeks > GRANT_WEEKS_MAX)
    throw new UserError("err.gradeSubs.weeks", "Выдать можно от 1 до {max} недель.", {
      max: GRANT_WEEKS_MAX,
    });
  const reason = cleanReason(input.reason);
  if (weekIndexAt(calendar(cfg, ctx.timezone), now) < 0)
    throw new UserError(
      "err.gradeSubs.noWeeks",
      "Впереди нет учебных недель. Добавьте четверть в «Настройке».",
    );
  const grantId = shortId();
  const by = actor.replace(/^admin:/, "");
  const saved = await updateAdjustments(ctx, input.telegramId, (a) => {
    if (a.grants.length + a.moves.length >= ADJUSTMENTS_MAX) return null;
    return {
      ...a,
      grants: [
        ...a.grants,
        { id: grantId, classId: cls.id, weeks: input.weeks, at: now, reason, by },
      ],
    };
  });
  if (!saved)
    throw new UserError(
      "err.gradeSubs.tooManyEdits",
      "У этого подписчика слишком много ручных правок. Напишите в поддержку.",
    );
  const orderId = await lastOrderOf(ctx, cfg, input.telegramId, cls.id);
  if (orderId)
    await recordOrderEvent(
      ctx,
      orderId,
      "grade_weeks",
      { weeks: input.weeks, cls: cls.title, reason },
      actor,
    );
  return { ok: true, grantId };
}

/** Отменить ручную выдачу (ошиблись человеком или числом). */
export async function revokeGradeGrant(
  ctx: TenantContext,
  input: { telegramId: number; grantId: string; reason: string },
  actor: string,
): Promise<{ ok: true }> {
  ensureOn(ctx);
  const reason = cleanReason(input.reason);
  let removed: { classId: string } | null = null;
  await updateAdjustments(ctx, input.telegramId, (a) => {
    const g = a.grants.find((x) => x.id === input.grantId);
    if (!g) return null;
    removed = { classId: g.classId };
    return { ...a, grants: a.grants.filter((x) => x.id !== input.grantId) };
  });
  const gone = removed as { classId: string } | null;
  if (!gone)
    throw new UserError("err.gradeSubs.gone", "Эта правка уже отменена. Обновите страницу.");
  const cfg = await readConfig(ctx);
  const orderId = await lastOrderOf(ctx, cfg, input.telegramId, gone.classId);
  const title = cfg.classes.find((c) => c.id === gone.classId)?.title ?? gone.classId;
  if (orderId)
    await recordOrderEvent(ctx, orderId, "grade_weeks", { weeks: 0, cls: title, reason }, actor);
  return { ok: true };
}

/**
 * Перенести покупку в другой класс («ошиблись классом»): недели
 * пересчитываются в новом классе по тем же правилам, по дате заказа.
 */
export async function moveGradeItem(
  ctx: TenantContext,
  input: { telegramId: number; itemId: string; to: string; reason: string },
  actor: string,
  now = Date.now(),
): Promise<{ ok: true }> {
  ensureOn(ctx);
  const cfg = await readConfig(ctx);
  const to = cfg.classes.find((c) => c.id === input.to);
  if (!to)
    throw new UserError(
      "err.gradeSubs.cell",
      "Такой недели или предмета уже нет. Обновите страницу.",
    );
  const reason = cleanReason(input.reason);
  const list = (await readPurchases(ctx, cfg, input.telegramId)).get(input.telegramId) ?? [];
  const item = list.find((p) => p.itemId === input.itemId && p.orderId > 0);
  if (!item)
    throw new UserError("err.gradeSubs.gone", "Эта правка уже отменена. Обновите страницу.");
  if (item.classId === to.id) return { ok: true };
  const by = actor.replace(/^admin:/, "");
  const saved = await updateAdjustments(ctx, input.telegramId, (a) =>
    a.grants.length + a.moves.length >= ADJUSTMENTS_MAX
      ? null
      : {
          ...a,
          moves: [
            ...a.moves,
            { itemId: item.itemId, from: item.classId, to: to.id, at: now, reason, by },
          ],
        },
  );
  if (!saved)
    throw new UserError(
      "err.gradeSubs.tooManyEdits",
      "У этого подписчика слишком много ручных правок. Напишите в поддержку.",
    );
  const fromTitle = cfg.classes.find((c) => c.id === item.classId)?.title ?? item.classId;
  await recordOrderEvent(
    ctx,
    item.orderId,
    "grade_moved",
    { from: fromTitle, to: to.title, reason },
    actor,
  );
  return { ok: true };
}

/* ───────── Товары класса ───────── */

const PERIOD_NAME: Record<Period, string> = { week: "неделя", month: "месяц", quarter: "четверть" };
const PERIOD_DESC: Record<Period, string> = {
  week: "Доступ на 1 учебную неделю. Оплаченная неделя остаётся у вас навсегда.",
  month:
    "Доступ на 4 учебные недели (каникулы срок не съедают). Оплаченные недели остаются у вас навсегда.",
  quarter:
    "Доступ на все учебные недели четверти, включая прошедшие. Оплаченное остаётся у вас навсегда.",
};
export const PRICE_MAX = 10_000_000;

/**
 * Создать товары класса (неделя, месяц, четверть) одной кнопкой: цифровые,
 * в тенге, с выдачей «вход в бота» (ссылка `?start=gs_<класс>`), и сразу
 * привязать их к классу. Срок, у которого товар уже есть, не трогаем.
 */
export async function createGradeProducts(
  ctx: TenantContext,
  input: { classId: string; prices: Partial<Record<Period, number>> },
): Promise<GradeConfig> {
  ensureOn(ctx);
  const username = ctx.tenant.settings.telegram?.username;
  if (!ctx.tenant.telegramTokenEnc || !username)
    throw new UserError(
      "err.gradeSubs.noBot",
      "Сначала подключите бота: «Настройки» → «Каналы» → Telegram.",
    );
  const cfg = await readConfig(ctx);
  const cls = cfg.classes.find((c) => c.id === input.classId);
  if (!cls)
    throw new UserError(
      "err.gradeSubs.cell",
      "Такой недели или предмета уже нет. Обновите страницу.",
    );
  const todo = PERIODS.filter((p) => !cls.products[p] && input.prices[p] != null);
  if (!todo.length)
    throw new UserError("err.gradeSubs.price", "Укажите цену хотя бы одного срока.");
  for (const p of todo) {
    const price = input.prices[p]!;
    if (!Number.isInteger(price) || price < 1 || price > PRICE_MAX)
      throw new UserError("err.gradeSubs.price", "Укажите цену хотя бы одного срока.");
  }
  const link = gradeStartLink(username, cls.id);
  const created: Partial<Record<Period, string>> = {};
  try {
    for (const p of todo) {
      const { data, error } = await ctx.db
        .from("products")
        .insert({
          bot_id: ctx.tenant.id,
          name: `${cls.title} — ${PERIOD_NAME[p]}`,
          description: `Подписка «${cls.title}» (${PERIOD_NAME[p]}). ${PERIOD_DESC[p]}`,
          price: input.prices[p]!,
          currency: "KZT",
          is_active: true,
          fulfillment_kind: "digital",
          file_url: link,
          category_ids: [],
          country_prices: {},
        })
        .select("id")
        .single();
      if (error || !data) throw serverFailure(`Товар подписки: ${error?.message ?? "не создан"}`);
      created[p] = data.id;
    }
  } finally {
    const { noteCatalogChanged } = await import("@/core/catalog/active-cache");
    await noteCatalogChanged(ctx);
  }
  const saved = await updateConfig(ctx, (c) => ({
    ...c,
    classes: c.classes.map((x) =>
      x.id === cls.id ? { ...x, products: { ...created, ...x.products } } : x,
    ),
  }));
  if (!saved) throw serverFailure("Настройка подписок не сохранилась");
  return saved;
}

/** Поставить товарам подписки ссылку «вход в бота» вместо пустой или чужой. */
export async function fixGradeLinks(ctx: TenantContext): Promise<{ fixed: number }> {
  ensureOn(ctx);
  const username = ctx.tenant.settings.telegram?.username;
  if (!ctx.tenant.telegramTokenEnc || !username)
    throw new UserError(
      "err.gradeSubs.noBot",
      "Сначала подключите бота: «Настройки» → «Каналы» → Telegram.",
    );
  const cfg = await readConfig(ctx);
  const want = new Map<string, string>();
  for (const c of cfg.classes)
    for (const p of PERIODS) {
      const pid = c.products[p];
      if (pid) want.set(pid, gradeStartLink(username, c.id));
    }
  let fixed = 0;
  if (!want.size) return { fixed };
  const { data: rows, error } = await ctx.db
    .from("products")
    .select("id, file_url")
    .in("id", [...want.keys()]);
  if (error) throw serverFailure(`Товары подписок: ${error.message}`);
  try {
    for (const r of rows ?? []) {
      if (r.file_url && gradeStartClass(r.file_url) !== null) continue;
      const res = await ctx.db
        .from("products")
        .update({ file_url: want.get(r.id)! })
        .eq("id", r.id)
        .select("id");
      if (res.error) throw serverFailure(`Товар подписки: ${res.error.message}`);
      fixed += (res.data ?? []).length;
    }
  } finally {
    const { noteCatalogChanged } = await import("@/core/catalog/active-cache");
    await noteCatalogChanged(ctx);
  }
  return { fixed };
}

/* ───────── Сообщение подписчикам класса ───────── */

export type GradeAudience = "active" | "ended" | "all";
export const BROADCAST_TEXT_MAX = 2000;
const BROADCAST_BUDGET_MS = 50_000;

/**
 * Сообщение подписчикам класса из админки. Каждый получает его один раз:
 * отметку `bc` ставит условная запись ДО отправки, повторное нажатие (или
 * «продолжить» после нехватки времени) шлёт только тем, кому ещё не ушло.
 * Обрыв не повторяем: сообщение могло дойти.
 */
export async function gradeBroadcast(
  ctx: TenantContext,
  input: { id: string; classId: string; audience: GradeAudience; text: string },
  now = Date.now(),
): Promise<{ total: number; sent: number; failed: number; blocked: number; left: number }> {
  ensureOn(ctx);
  const text = input.text.trim();
  if (!text || text.length > BROADCAST_TEXT_MAX)
    throw new UserError("err.gradeSubs.text", "Напишите текст сообщения, до {max} знаков.", {
      max: BROADCAST_TEXT_MAX,
    });
  const { adminTelegramApi } = await import("@/channels/telegram/notify");
  const { escapeHtml } = await import("@/channels/telegram/copy");
  const { telegramFailureCode } = await import("@/core/notify/deliver");
  const api = adminTelegramApi(ctx);
  if (!api)
    throw new UserError(
      "err.gradeSubs.noBot",
      "Сначала подключите бота: «Настройки» → «Каналы» → Telegram.",
    );
  const cfg = await readConfig(ctx);
  const cls = cfg.classes.find((c) => c.id === input.classId);
  if (!cls)
    throw new UserError(
      "err.gradeSubs.cell",
      "Такой недели или предмета уже нет. Обновите страницу.",
    );
  const weeks = calendar(cfg, ctx.timezone);
  const blocked = await readBlocked(ctx);
  const targets: number[] = [];
  for (const [tg, list] of await readPurchases(ctx, cfg)) {
    const acc = accessByClass(weeks, list).get(cls.id);
    const until = accessEndsAt(weeks, acc);
    if (until == null || blocked.has(tg)) continue;
    const on = until > now;
    if (input.audience === "all" || (input.audience === "active") === on) targets.push(tg);
  }
  targets.sort((a, b) => a - b);
  const out = { total: targets.length, sent: 0, failed: 0, blocked: 0, left: 0 };
  const started = Date.now();
  for (const tg of targets) {
    if (Date.now() - started > BROADCAST_BUDGET_MS) {
      out.left++;
      continue;
    }
    if (!(await claimMark(ctx, tg, cls.id, "bc", input.id))) continue;
    const r = await api.call("sendMessage", {
      chat_id: tg,
      text: `<b>${escapeHtml(cls.title)}</b>\n\n${escapeHtml(text)}`,
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [{ text: `📚 ${cls.title}`.slice(0, 60), callback_data: `gs:c:${cls.id}` }],
        ],
      },
    });
    if (r.ok) out.sent++;
    else if (telegramFailureCode(r.description) === "blocked") {
      out.blocked++;
      await markBlocked(ctx, tg, new Date(now));
    } else out.failed++;
  }
  return out;
}
