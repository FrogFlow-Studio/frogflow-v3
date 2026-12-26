import { serverFailure } from "@/lib/server-failure";
import { awardPointsForOrder } from "@/core/discounts/discounts";
import type { TenantContext } from "@/core/tenant/resolve.server";
import type { OrderWithItems } from "./orders";
import { serviceDb } from "@/core/db/client.server";
import { eachPage, pageAll } from "@/core/db/page";
import { chunksOf } from "@/lib/in-chunks";
import { isDeliverableStorageKey } from "@/core/storage/keys";
import { isAuditableProofPath, proofPathCandidates } from "@/core/receipts/audit";
import {
  addDaysToIso,
  OPEN_PHYSICAL_STATUSES,
  todayInTz,
  type PickupFilter,
} from "@/core/fulfillment/pure";

export type OrderFilter = {
  status?: string;
  q?: string;
  limit?: number;
  /** «К выдаче»: открытые физические заказы по дню получения (matchesPickupFilter). */
  pickup?: PickupFilter;
  /** «Не доплачено»: задаток внесён, остаток нет (underpaidOrderIds). */
  unpaid?: boolean;
  /**
   * «К сборке сегодня»: физические заказы, принятые или в работе, с днём
   * получения «сегодня» по часовому поясу магазина (А16).
   */
  assembly?: "today";
};

/** Статусы, где внесённое уже учтено и остаток ждут: в работе и выданные. */
const UNDERPAID_STATUSES = ["accepted", "in_production", "ready", "delivered"] as const;

/**
 * Заказы «не доплачено»: физические, задаток внесён (paid_amount > 0), но
 * меньше итога; отклонённые и отменённые не считаются. PostgREST не сравнивает
 * две колонки, поэтому кандидатов читаем постранично (порядок заканчивается
 * уникальным id) и сравниваем здесь; копейка округления — не долг. Новые сверху.
 */
export async function underpaidOrderIds(ctx: TenantContext): Promise<number[]> {
  const ids: number[] = [];
  await eachPage<{ id: number; total: number | string; paid_amount: number | string | null }>(
    (from, to) =>
      ctx.db
        .from("orders")
        .select("id, total, paid_amount")
        .eq("fulfillment_kind", "physical")
        .in("status", [...UNDERPAID_STATUSES])
        .gt("paid_amount", 0)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to),
    "underpaid",
    (rows) => {
      for (const o of rows)
        if (Number(o.total) - (Number(o.paid_amount) || 0) > 0.01) ids.push(o.id);
    },
  );
  return ids;
}

/** Сколько id за раз передаём в «id in (…)»: длина адреса запроса ограничена. */
const UNDERPAID_LIST_MAX = 300;

type OrderQuery = ReturnType<ReturnType<TenantContext["db"]["from"]>["select"]>;

/** Статусы, которые «собрать» ещё можно: принят или в работе. */
export const ASSEMBLABLE_STATUSES = ["accepted", "in_production"] as const;

/**
 * Запрос заказов по фильтру админки — общий для списка и для «все по фильтру»
 * (выбор пачки, А16). `null` — «не доплачено» без подходящих заказов.
 */
async function filteredOrders(
  ctx: TenantContext,
  f: OrderFilter,
  select: string,
  now: Date,
  /** Заказы «не доплачено» уже прочитаны куском — искать среди них, без своего среза. */
  chunk?: number[],
): Promise<{ q: OrderQuery } | null> {
  let q = ctx.db.from("orders").select(select) as unknown as OrderQuery;
  if (chunk) q = q.in("id", chunk);
  else if (f.unpaid) {
    const ids = (await underpaidOrderIds(ctx)).slice(0, UNDERPAID_LIST_MAX);
    if (!ids.length) return null;
    q = q.in("id", ids);
  }
  if (f.status) q = q.eq("status", f.status);
  if (f.assembly === "today") {
    // fulfillment_at хранится полночью UTC календарного дня получения.
    const today = todayInTz(ctx.timezone, now);
    q = q
      .eq("fulfillment_kind", "physical")
      .in("status", [...ASSEMBLABLE_STATUSES])
      .gte("fulfillment_at", `${today}T00:00:00Z`)
      .lt("fulfillment_at", `${addDaysToIso(today, 1)}T00:00:00Z`);
  }
  if (f.pickup) {
    // fulfillment_at хранится полночью UTC календарного дня получения.
    const today = todayInTz(ctx.timezone, now);
    const day = (iso: string) => `${iso}T00:00:00Z`;
    q = q.eq("fulfillment_kind", "physical").in("status", [...OPEN_PHYSICAL_STATUSES]);
    if (f.pickup === "nodate") q = q.is("fulfillment_at", null);
    else if (f.pickup === "overdue") q = q.lt("fulfillment_at", day(today));
    else {
      const from = f.pickup === "today" ? today : addDaysToIso(today, 1);
      q = q.gte("fulfillment_at", day(from)).lt("fulfillment_at", day(addDaysToIso(from, 1)));
    }
    q = q.order("fulfillment_at", { ascending: true });
  }
  q = q.order("created_at", { ascending: false }).order("id", { ascending: false });
  if (f.q?.trim()) {
    const s = likeTerm(f.q);
    const asNo = Number(s);
    q =
      // До 6 цифр — номер заказа; длиннее — телефон покупателя (номер заказа так не бывает).
      Number.isInteger(asNo) && asNo > 0 && s.length <= 6
        ? q.or(`display_no.eq.${asNo},order_no.eq.${asNo},id.eq.${asNo}`)
        : q.or(
            `display_name.ilike.%${s}%,username.ilike.%${s}%,contact.ilike.%${s}%,customer_email.ilike.%${s}%`,
          );
  }
  // Запрос — «thenable»: из async-функции его возвращаем в обёртке, иначе он выполнится сам.
  return { q };
}

export async function listOrdersForAdmin(
  ctx: TenantContext,
  f: OrderFilter = {},
  now = new Date(),
): Promise<OrderWithItems[]> {
  const built = await filteredOrders(ctx, f, "*, order_items(*)", now);
  if (!built) return [];
  const { data, error } = await built.q.limit(f.limit ?? 100);
  if (error) throw serverFailure(error.message);
  return (data ?? []) as unknown as OrderWithItems[];
}

/**
 * Номера всех заказов по фильтру, постранично (без лимита списка): для «выбрать
 * все N по фильтру». Порядок тот же, что в списке, и заканчивается id.
 */
export async function orderIdsForFilter(
  ctx: TenantContext,
  f: OrderFilter,
  now = new Date(),
): Promise<number[]> {
  const ids: number[] = [];
  // «Не доплачено»: все такие заказы известны заранее; фильтр применяем кусками по 200.
  const parts: Array<number[] | undefined> = f.unpaid
    ? chunksOf(await underpaidOrderIds(ctx))
    : [undefined];
  for (const only of parts)
    await eachPage<{ id: number }>(
      async (from, to) => {
        const built = await filteredOrders(ctx, f, "id", now, only);
        if (!built) return { data: [], error: null };
        return built.q.range(from, to);
      },
      "orderIds",
      (rows) => {
        for (const r of rows) ids.push(r.id);
      },
    );
  return ids;
}

export type OrderCounts = Record<string, number>;

export async function orderCounts(ctx: TenantContext): Promise<OrderCounts> {
  const statuses = [
    "awaiting_payment",
    "awaiting_confirmation",
    "delivering",
    "delivered",
    "accepted",
    "in_production",
    "ready",
    "rejected",
    "refunded",
  ];
  const out: OrderCounts = {};
  await Promise.all([
    underpaidOrderIds(ctx).then((ids) => {
      out.unpaid = ids.length;
    }),
    ...statuses.map(async (s) => {
      const { count, error: countError } = await ctx.db
        .from("orders")
        .select("id", { count: "exact", head: true })
        .eq("status", s);
      if (countError) throw serverFailure(`Заказы: ${countError.message}`);
      out[s] = count ?? 0;
    }),
  ]);
  return out;
}

/**
 * Выручка за `days` дней для главной админки — по тем же правилам, что
 * аналитика (core/analytics/pure): выданные заказы и физические в работе с
 * внесённым задатком. Заказы в других валютах пересчитываются в основную
 * валюту магазина по курсу на сегодня (core/money/shop-fx); валюта без курса
 * в общую сумму не входит.
 */
export async function revenue(
  ctx: TenantContext,
  days: number,
): Promise<{ total: number; currency: string; orders: number }> {
  const { analyticsRevenue, dominantCurrency, includeOrderInAnalytics } =
    await import("@/core/analytics/pure");
  const { loadShopFx, rowsInBase } = await import("@/core/money/shop-fx");
  const since = new Date(Date.now() - days * 86400_000).toISOString();
  const { netOfRefunds, refundsSince } = await import("./refund");
  const [rawRefunds, data, fx] = await Promise.all([
    refundsSince(ctx, since),
    pageAll<{
      id: number;
      total: number | string | null;
      paid_amount: number | string | null;
      currency: string | null;
      status: string;
      fulfillment_kind: string | null;
    }>(
      (from, to) =>
        ctx.db
          .from("orders")
          .select("id, total, paid_amount, currency, status, fulfillment_kind")
          .in("status", ["delivered", "accepted", "in_production", "ready"])
          .gte("created_at", since)
          .order("id")
          .range(from, to),
      "Заказы",
    ),
    loadShopFx(ctx),
  ]);
  const { rows, refunds } = rowsInBase(fx, data, rawRefunds);
  const counted = rows.filter((o) => includeOrderInAnalytics(o));
  const currency = dominantCurrency(counted) ?? fx.base;
  let total = 0;
  let orders = 0;
  for (const o of counted)
    if ((o.currency || fx.base) === currency) {
      total += netOfRefunds(analyticsRevenue(o), refunds.get(o.id));
      orders += 1;
    }
  return { total: Math.round(total), currency, orders };
}

export async function setOrderNote(
  ctx: TenantContext,
  id: number,
  note: string | null,
): Promise<void> {
  const { error } = await ctx.db.from("orders").update({ admin_note: note }).eq("id", id);
  if (error) throw serverFailure(error.message);
}

/** Статусы физического заказа: accepted → in_production → ready → delivered, шаг назад кроме delivered. */
export const PHYSICAL_NEXT: Record<string, string> = {
  accepted: "in_production",
  in_production: "ready",
  ready: "delivered",
};
export const PHYSICAL_PREV: Record<string, string> = {
  in_production: "accepted",
  ready: "in_production",
};

export async function setPhysicalStatus(
  ctx: TenantContext,
  id: number,
  from: string,
  to: string,
): Promise<boolean> {
  const { data, error: dataError } = await ctx.db
    .from("orders")
    .update({ status: to })
    .eq("id", id)
    .eq("status", from)
    .select("id, telegram_id, total, currency")
    .maybeSingle();
  if (dataError) throw serverFailure(`Заказы: ${dataError.message}`);
  // Физический заказ выдан — баллы, как за выданный цифровой (deliverOrder).
  // Повторно не начислится: awardPointsForOrder — CAS по points_earned.
  if (data && to === "delivered")
    await awardPointsForOrder(
      ctx,
      id,
      Number(data.telegram_id),
      Number(data.total),
      data.currency,
    ).catch((e) => console.error(`[orders] баллы за заказ #${id}: ${String(e)}`));
  return Boolean(data);
}

/**
 * Какие ключи бакета payment-proofs пробовать для чека заказа. Путь берётся
 * из строки заказа этого клиента, поэтому правило то же, что у выдачи
 * покупателю: свой префикс или старый чек v1 без префикса (как записан, потом
 * в папке клиента — куда его мог перенести v1), но не чужой префикс.
 */
export function proofKeysToTry(tenantId: string, path: string): string[] {
  if (!isAuditableProofPath(path) || !isDeliverableStorageKey(tenantId, path)) return [];
  return proofPathCandidates(path, tenantId).filter((k) => isDeliverableStorageKey(tenantId, k));
}

export async function proofSignedUrl(ctx: TenantContext, path: string): Promise<string | null> {
  for (const key of proofKeysToTry(ctx.tenant.id, path)) {
    const { data } = await serviceDb().storage.from("payment-proofs").createSignedUrl(key, 600);
    if (data?.signedUrl) return data.signedUrl;
  }
  return null;
}

/**
 * Строка поиска для ilike внутри or(...). Запятая, скобки, кавычки и «\\» ломают
 * фильтр PostgREST, «%» и «*» — подстановки; их меняем на «_» (один любой
 * символ), а сам «_» оставляем: он совпадает и с собой. Пробелом их не
 * заменять: ник «Frog1f_1» превращался в «Frog1f 1» и не находился.
 */
export function likeTerm(q: string): string {
  return q.trim().replace(/[%*,()"\\]/g, "_");
}

export type CustomerRow = {
  user_key: string;
  platform: string;
  telegram_id: number;
  username: string | null;
  first_name: string | null;
  last_name: string | null;
  contact_phone: string | null;
  email: string | null;
  loyalty_points: number;
  created_at: string;
  blocked: boolean;
};

const CUSTOMER_COLS =
  "user_key, platform, telegram_id, username, first_name, last_name, contact_phone, email, loyalty_points, created_at";

/**
 * Условия поиска покупателя: каждое — одна строка для .or(...), все вместе
 * через «и». Строка из одних цифр и знаков телефона — телефон в любой записи
 * (+7 777 123-45-67, 8777…, хвост номера) или номер Telegram; «tg:…»/«ig:…» —
 * ключ покупателя; иначе каждое слово ищется в нике, имени, фамилии, почте и
 * телефоне, поэтому «Анна Иванова» и «Иванова Анна» находят одного человека.
 */
export function customerSearchFilters(raw: string): string[] {
  const q = raw.trim();
  if (!q) return [];
  if (/^[a-z]{2,3}:\S+$/i.test(q)) {
    return [`user_key.eq.${likeTerm(q)}`];
  }
  if (/^[+\d\s()-]+$/.test(q)) {
    const digits = q.replace(/\D/g, "");
    if (digits.length >= 3) {
      // Последние 10 цифр: «8 777…» и «+7 777…» — один номер. Между цифрами
      // «%»: в базе номер записан с пробелами, скобками или дефисами.
      const tail = digits.length > 10 ? digits.slice(-10) : digits;
      const terms = [
        `contact_phone.ilike.%${tail.split("").join("%")}%`,
        `username.ilike.%${digits}%`,
      ];
      if (digits.length <= 15) terms.push(`telegram_id.eq.${digits}`);
      return [terms.join(",")];
    }
  }
  return q
    .split(/\s+/)
    .map((w) => likeTerm(w.replace(/^@+/, "")))
    .filter(Boolean)
    .map((w) =>
      ["username", "first_name", "last_name", "email", "contact_phone"]
        .map((c) => `${c}.ilike.%${w}%`)
        .join(","),
    );
}

/**
 * Покупатели: самые новые сначала, не больше `limit`, и сколько подошло всего —
 * чтобы страница честно писала «показано 200 из 1 534», а не молча обрезала.
 */
export async function searchCustomers(
  ctx: TenantContext,
  q?: string,
  limit = 200,
): Promise<{ rows: CustomerRow[]; total: number }> {
  let query = ctx.db
    .from("bot_users")
    .select(CUSTOMER_COLS, { count: "exact" })
    .order("created_at", { ascending: false })
    .order("user_key")
    .limit(limit);
  for (const f of customerSearchFilters(q ?? "")) query = query.or(f);
  const [{ data, error, count }, blocked] = await Promise.all([query, listBlocked(ctx)]);
  if (error) throw serverFailure(error.message);
  const b = new Set(blocked.map((r) => r.telegram_id));
  const rows = (data ?? []).map((r) => ({
    ...r,
    telegram_id: Number(r.telegram_id),
    blocked: b.has(Number(r.telegram_id)),
  }));
  return { rows, total: Math.max(count ?? rows.length, rows.length) };
}

export async function listCustomers(
  ctx: TenantContext,
  q?: string,
  limit = 200,
): Promise<CustomerRow[]> {
  return (await searchCustomers(ctx, q, limit)).rows;
}

export type BlockedRow = {
  telegram_id: number;
  username: string | null;
  first_name: string | null;
  reason: string | null;
};

/**
 * Весь чёрный список клиента, постранично. Отдельно от «Покупателей»: бот
 * проверяет блок раньше, чем заводит покупателя (telegram/update/message.ts),
 * поэтому у заблокированного часто нет строки в bot_users и иначе его не снять. Не прочиталось — `serverFailure`, а не «никого нет».
 */
export async function listBlocked(ctx: TenantContext): Promise<BlockedRow[]> {
  const rows = await pageAll(
    (from, to) =>
      ctx.db
        .from("blocked_users")
        .select("telegram_id, username, first_name, reason")
        .eq("bot_id", ctx.tenant.id)
        .order("telegram_id")
        .range(from, to),
    "Покупатели: чёрный список",
  );
  return rows.map((r) => ({
    telegram_id: Number(r.telegram_id),
    username: r.username ?? null,
    first_name: r.first_name ?? null,
    reason: r.reason ?? null,
  }));
}

export async function setBlocked(
  ctx: TenantContext,
  telegramId: number,
  blocked: boolean,
  meta?: { username?: string | null; firstName?: string | null; reason?: string },
): Promise<void> {
  if (blocked) {
    const { error } = await ctx.db.from("blocked_users").upsert({
      bot_id: ctx.tenant.id,
      telegram_id: telegramId,
      username: meta?.username ?? null,
      first_name: meta?.firstName ?? null,
      reason: meta?.reason ?? null,
    });
    if (error) throw serverFailure(error.message);
  } else {
    const { error } = await ctx.db
      .from("blocked_users")
      .delete()
      .eq("bot_id", ctx.tenant.id)
      .eq("telegram_id", telegramId);
    if (error) throw serverFailure(`Заказы: разблокировка: ${error.message}`);
  }
}
