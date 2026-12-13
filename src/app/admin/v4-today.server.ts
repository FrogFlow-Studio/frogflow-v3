import { storefrontBase } from "@/core/tenant/custom-domain";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { attempt, v4DbOf, type V4Db, type V4Refusal, type V4Result } from "@/v4/core/db";
import { receiptFile } from "@/v4/core/money/money";
import { isTenantStorageKey } from "@/core/storage/keys";
import {
  sendOrderPhoto,
  setCourier,
  setTracking,
  trackingOf,
  type CourierProvider,
  type TrackOutcome,
} from "@/v4/core/tracking";
import { lastFulfillmentStep, nextFulfillmentStep, sellerReply } from "@/v4/core/depth";
import {
  advanceFulfillment,
  moveStock,
  savePaymentMethod,
  saveProduct,
  sellerDesk,
  stocktake,
  type FulfillmentStep,
  type LessonRow,
  type ListedProduct,
  type PaymentMethodRow,
  type SalesDay,
  vipSummary,
  type VipSummary,
  setPreorder,
} from "@/v4/core/platform";
import { caseAction, shopReady, type ActionOutcome, type PanelAction } from "@/v4/screens/actions";
import { sellerOrderLine } from "@/v4/screens/order-line";
import { stockLowText, warehouseLine } from "@/v4/screens/school-stock";
import { noteCase, orderSheetText } from "@/v4/screens/seller-day";
import { type SellerLang, type TodayScreen } from "@/v4/screens/screens";

/**
 * Связка панели v3 со схемой v4 под ролью арендатора (ctx.db): RLS схемы v4
 * отдаёт только строки этого магазина. Схема v4 должна быть в Supabase →
 * Settings → API → Exposed schemas; пока её там нет, PostgREST отвечает
 * PGRST106 — это «v4 не подключена», а не сбой. Любая другая ошибка — сбой.
 */

export type DeskOrder = {
  orderId: string;
  no: number;
  status: string;
  currency: string;
  totalMinor: number;
  paidMinor: number;
  dueMinor: number;
  moneyState: "unpaid" | "partial" | "paid" | "overpaid";
  nextStep: "accepted" | "working" | "ready" | "handed" | null;
  /** Лист заказа: книга, чек словами, шаг, логин. Хеша чека здесь нет. */
  sheet: string;
};

export type V4TodayView =
  | { state: "not_connected" }
  | { state: "no_shop" }
  | {
      state: "ready";
      screen: TodayScreen;
      orders: DeskOrder[];
      products: ListedProduct[];
      methods: PaymentMethodRow[];
      lessons: LessonRow[];
      sales: SalesDay[];
      photos: Record<string, boolean>;
      balances: { currency: string; dueMinor: number; overMinor: number }[];
      /** Полный адрес магазина для ссылок на товар (свой домен или общий). */
      shopUrl?: string;
      /** VIP-группа: людей в ней и действующих подписок; null — группы нет. */
      vip: VipSummary | null;
    };

const MONEY = ["unpaid", "partial", "paid", "overpaid"] as const;

async function orderSheetOf(
  db: V4Db,
  botId: string,
  order: Omit<DeskOrder, "sheet">,
  lang: SellerLang,
): Promise<string> {
  const rows = await db.call("order_sheet", { p_bot_id: botId, p_order_id: order.orderId });
  const raw = rows[0]?.order_sheet;
  const sheet =
    raw && typeof raw === "object"
      ? (raw as {
          events?: { kind: string; by: string }[];
          receipt?: { fingerprint: string; status: string } | null;
          step?: string | null;
          tracking?: unknown;
        })
      : {};
  return orderSheetText({
    money: sellerOrderLine(order, lang),
    receipt: sheet.receipt ?? null,
    step: sheet.step ?? null,
    events: sheet.events ?? [],
    tracking: trackingOf(sheet.tracking),
    lang,
  });
}

function moneyState(s: string): DeskOrder["moneyState"] {
  return (MONEY as readonly string[]).includes(s) ? (s as DeskOrder["moneyState"]) : "unpaid";
}

const SCHEMA_NOT_EXPOSED = /schema must be one of|PGRST106/i;

export async function loadV4Today(
  ctx: Pick<TenantContext, "db" | "tenant"> & { appUrl?: string },
  lang: SellerLang,
  db: V4Db = v4DbOf(ctx),
): Promise<V4TodayView> {
  let ready: boolean;
  try {
    ready = await shopReady(db, ctx.tenant.id);
  } catch (e) {
    if (e instanceof Error && SCHEMA_NOT_EXPOSED.test(e.message)) return { state: "not_connected" };
    throw e;
  }
  if (!ready) return { state: "no_shop" };
  const desk = await sellerDesk(db, ctx.tenant.id, lang);
  const orders = await Promise.all(
    desk.orders.map(async (o) => {
      const row = {
        orderId: o.orderId,
        no: o.no,
        status: o.status,
        currency: o.currency,
        totalMinor: o.totalMinor,
        paidMinor: o.paidMinor,
        dueMinor: o.dueMinor,
        moneyState: moneyState(o.moneyState),
        nextStep: nextFulfillmentStep(
          await lastFulfillmentStep(db, { botId: ctx.tenant.id, orderId: o.orderId }),
        ),
      };
      return { ...row, sheet: await orderSheetOf(db, ctx.tenant.id, row, lang) };
    }),
  );
  const photoRow = await db.call("product_photos", { p_bot_id: ctx.tenant.id });
  const photoMap = (photoRow[0]?.product_photos ?? {}) as Record<string, unknown>;
  const photos: Record<string, boolean> = {};
  for (const product of desk.products) photos[product.id] = photoMap[product.id] === true;
  const moneyRow = await db.call("money_by_currency", { p_bot_id: ctx.tenant.id });
  const bag = (moneyRow[0]?.money_by_currency ?? {}) as {
    due?: { currency: string; minor: number }[];
    over?: { currency: string; minor: number }[];
  };
  const byCurrency = new Map<string, { currency: string; dueMinor: number; overMinor: number }>();
  for (const row of bag.due ?? []) {
    const item = byCurrency.get(row.currency) ?? {
      currency: row.currency,
      dueMinor: 0,
      overMinor: 0,
    };
    item.dueMinor = Number(row.minor);
    byCurrency.set(row.currency, item);
  }
  for (const row of bag.over ?? []) {
    const item = byCurrency.get(row.currency) ?? {
      currency: row.currency,
      dueMinor: 0,
      overMinor: 0,
    };
    item.overMinor = Number(row.minor);
    byCurrency.set(row.currency, item);
  }
  return {
    state: "ready",
    screen: desk.day,
    orders,
    products: desk.products,
    methods: desk.methods,
    lessons: desk.lessons,
    sales: desk.sales,
    photos,
    balances: [...byCurrency.values()],
    vip: await vipSummary(db, ctx.tenant.id),
    ...(ctx.tenant.settings?.slug && ctx.appUrl
      ? { shopUrl: storefrontBase(ctx.tenant, ctx.appUrl) }
      : {}),
  };
}

export async function runV4CaseAction(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { caseId: string; action: PanelAction; reason?: string; by: string },
  db: V4Db = v4DbOf(ctx),
): Promise<ActionOutcome> {
  if (!(await shopReady(db, ctx.tenant.id))) return { ok: false, code: "case_not_found" };
  return caseAction(db, { botId: ctx.tenant.id, ...input });
}

/** Ссылка на файл чека в бакете payment-proofs на 10 минут; null — подписать не вышло. */
async function signProof(path: string): Promise<string | null> {
  const { serviceDb } = await import("@/core/db/client.server");
  const { data, error } = await serviceDb()
    .storage.from("payment-proofs")
    .createSignedUrl(path, 600);
  if (error) {
    console.error(`[v4] чек ${path}: ${error.message}`);
    return null;
  }
  return data?.signedUrl ?? null;
}

/**
 * Чек дела продавца — файлом, а не только отпечатком (14.7). Путь берётся из
 * строки чека этого магазина (RLS) и должен лежать в папке магазина: чужой
 * путь не подписываем. null — магазина нет, чека нет или файл не открылся.
 */
export async function v4ReceiptLink(
  ctx: Pick<TenantContext, "db" | "tenant">,
  receiptId: string,
  db: V4Db = v4DbOf(ctx),
  sign: (path: string) => Promise<string | null> = signProof,
): Promise<string | null> {
  if (!(await shopReady(db, ctx.tenant.id))) return null;
  const path = await receiptFile(db, { botId: ctx.tenant.id, receiptId });
  if (!path || !path.startsWith(`${ctx.tenant.id}/`) || path.includes("..")) return null;
  return sign(path);
}

/** Следующий шаг физического заказа. После «передан» шага нет. */
/**
 * Следующий шаг выдачи. step — шаг, который видел продавец на кнопке: двойной клик
 * или две вкладки не проскочат через шаг (второй получит bad_step в базе, 024).
 */
export async function advanceV4Order(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { orderId: string; by: string; step?: FulfillmentStep },
  db: V4Db = v4DbOf(ctx),
): Promise<V4Result<string>> {
  if (!(await shopReady(db, ctx.tenant.id))) return { ok: false, code: "order_not_found" };
  const next =
    input.step ??
    nextFulfillmentStep(
      await lastFulfillmentStep(db, { botId: ctx.tenant.id, orderId: input.orderId }),
    );
  if (!next) return { ok: false, code: "bad_step" };
  return advanceFulfillment(db, {
    botId: ctx.tenant.id,
    orderId: input.orderId,
    step: next,
    by: input.by,
  });
}

export type BulkAdvanceResult = { done: number; skipped: number };

/**
 * Массовое «следующий шаг» (план, идея 5): каждому заказу — шаг, который продавец
 * видел в строке. Уже сделанный шаг (повтор, вторая вкладка) — skipped, не дальше.
 */
export async function bulkAdvanceV4(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { items: { orderId: string; step: FulfillmentStep }[]; by: string },
  db: V4Db = v4DbOf(ctx),
): Promise<BulkAdvanceResult> {
  const r: BulkAdvanceResult = { done: 0, skipped: 0 };
  if (!(await shopReady(db, ctx.tenant.id))) return { done: 0, skipped: input.items.length };
  for (const it of input.items) {
    const one = await advanceFulfillment(db, {
      botId: ctx.tenant.id,
      orderId: it.orderId,
      step: it.step,
      by: input.by,
    });
    if (one.ok) r.done++;
    else r.skipped++;
  }
  return r;
}

/** Трек-номер с экрана: записать и поставить уведомление покупателю (044, «один раз» в базе). */
export async function setV4Tracking(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { orderId: string; text: string; by: string },
  db: V4Db = v4DbOf(ctx),
): Promise<V4Result<TrackOutcome>> {
  if (!(await shopReady(db, ctx.tenant.id))) return { ok: false, code: "order_not_found" };
  const r = await setTracking(db, { botId: ctx.tenant.id, ...input });
  return r.ok ? { ok: true, value: r.value.outcome } : r;
}

/** Фото упаковки (138): ключ только из своего хранилища, покупателю — уведомление с фото. */
export async function sendV4OrderPhoto(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { orderId: string; key: string },
  db: V4Db = v4DbOf(ctx),
): Promise<V4Result<"sent" | "already"> | { ok: false; code: "bad_key" }> {
  if (!isTenantStorageKey(ctx.tenant.id, input.key)) return { ok: false, code: "bad_key" };
  if (!(await shopReady(db, ctx.tenant.id))) return { ok: false, code: "order_not_found" };
  return sendOrderPhoto(db, { botId: ctx.tenant.id, orderId: input.orderId, path: input.key });
}

/** Курьер с экрана (130): записать передачу и поставить уведомление покупателю. */
export async function setV4Courier(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { orderId: string; provider: CourierProvider; url?: string; phone?: string; by: string },
  db: V4Db = v4DbOf(ctx),
): Promise<V4Result<TrackOutcome>> {
  if (!(await shopReady(db, ctx.tenant.id))) return { ok: false, code: "order_not_found" };
  const r = await setCourier(db, { botId: ctx.tenant.id, ...input });
  return r.ok ? { ok: true, value: r.value.outcome } : r;
}

export async function saveV4Product(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: {
    title: string;
    kind: "file" | "club" | "gift";
    priceMinor: number;
    description?: string | null;
    productId?: string | null;
    trackStock?: boolean;
    physical?: boolean;
  },
  db: V4Db = v4DbOf(ctx),
): Promise<V4Result<string>> {
  if (!(await shopReady(db, ctx.tenant.id))) return { ok: false, code: "shop_not_found" };
  // Сертификат продаётся только с модулем сертификатов, как у v3 (111, 19.6).
  if (input.kind === "gift" && ctx.tenant.modules?.gift_certificates !== true)
    return { ok: false, code: "bad_status" };
  if (input.kind === "gift")
    return saveProduct(db, {
      botId: ctx.tenant.id,
      ...input,
      trackStock: false,
      physical: false,
    });
  // Новый товар магазина цветов — вещь, пока продавец не снял галочку (разбор 3.5:
  // признак вещи один — у товара, ниша его только подставляет).
  const physical =
    input.physical ?? (!input.productId && ctx.tenant.vertical === "flowers" ? true : undefined);
  return saveProduct(db, { botId: ctx.tenant.id, ...input, physical });
}

/** Инвентаризация. Повтор с тем же ключом склад второй раз не двигает. */
export async function stocktakeV4(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { productId: string; target: number; externalRef: string; by: string },
  db: V4Db = v4DbOf(ctx),
): Promise<V4Result<number>> {
  if (!(await shopReady(db, ctx.tenant.id))) return { ok: false, code: "shop_not_found" };
  return stocktake(db, { botId: ctx.tenant.id, ...input });
}

/** Предзаказ товара (106). Товар без склада предзаказа не держит — «stock_off». */
export async function setPreorderV4(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { productId: string; on: boolean; from: string | null },
  db: V4Db = v4DbOf(ctx),
): Promise<{ ok: true } | { ok: false; code: "shop_not_found" | "stock_off" }> {
  if (!(await shopReady(db, ctx.tenant.id))) return { ok: false, code: "shop_not_found" };
  const done = await setPreorder(db, { botId: ctx.tenant.id, ...input });
  return done ? { ok: true } : { ok: false, code: "stock_off" };
}

/** Дело одной строкой. Та же строка, пока дело открыто, второе не создаёт. */
export async function noteV4Case(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { line: string; by: string },
  db: V4Db = v4DbOf(ctx),
): Promise<V4Result<string>> {
  if (!(await shopReady(db, ctx.tenant.id))) return { ok: false, code: "shop_not_found" };
  const opened = await noteCase(db, { botId: ctx.tenant.id, line: input.line, by: input.by });
  if (!opened.ok) {
    const code: V4Refusal = opened.code === "empty" ? "bad_status" : (opened.code as V4Refusal);
    return { ok: false, code };
  }
  return { ok: true, value: opened.caseId };
}

/** Следующий урок клуба. Позиция — следующая свободная, покупатель отмечает прохождение сам. */
export async function addV4Lesson(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { productId: string; title: string },
  db: V4Db = v4DbOf(ctx),
): Promise<V4Result<string>> {
  if (!(await shopReady(db, ctx.tenant.id))) return { ok: false, code: "shop_not_found" };
  return attempt(async () => {
    const id = (
      await db.call("append_lesson", {
        p_bot_id: ctx.tenant.id,
        p_product_id: input.productId,
        p_title: input.title,
      })
    )[0]?.append_lesson;
    if (typeof id !== "string" || !id) throw new Error("v4:bad_status");
    return id;
  });
}

export async function saveV4Method(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: {
    kind: string;
    country: string | null;
    currency: string;
    details: string;
    methodId?: string | null;
  },
  db: V4Db = v4DbOf(ctx),
): Promise<V4Result<string>> {
  if (!(await shopReady(db, ctx.tenant.id))) return { ok: false, code: "shop_not_found" };
  return savePaymentMethod(db, { botId: ctx.tenant.id, ...input });
}

/** Ответ продавца своим текстом. Модель не вызывается. */
export async function replyV4Case(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { caseId: string; text: string; by: string },
  db: V4Db = v4DbOf(ctx),
): Promise<V4Result<boolean> | { ok: false; code: "case_not_found" }> {
  if (!(await shopReady(db, ctx.tenant.id))) return { ok: false, code: "case_not_found" };
  return sellerReply(db, { botId: ctx.tenant.id, ...input });
}

/** «Отправить товар в чат»: задача offer_card для крона v4 (058). */
export async function offerV4Case(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: { caseId: string; productId: string; ref: string },
  db: V4Db = v4DbOf(ctx),
): Promise<
  { ok: true; repeat: boolean } | { ok: false; code: "closed" | "no_buyer" | "no_product" }
> {
  if (!(await shopReady(db, ctx.tenant.id))) return { ok: false, code: "closed" };
  const { offerToCase } = await import("@/v4/channels/offer-card");
  const r = await offerToCase(db, { botId: ctx.tenant.id, ...input });
  return r === "queued" || r === "repeat"
    ? { ok: true, repeat: r === "repeat" }
    : { ok: false, code: r };
}

/** Склад с «Сегодня». Себестоимость в книгу не пишется. Повтор того же ref — ноль. */
export async function moveV4Stock(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: {
    productId: string;
    reason: "receipt" | "writeoff" | "stocktake";
    qty: number;
    ref: string;
    by: string;
    lang: SellerLang;
  },
  db: V4Db = v4DbOf(ctx),
): Promise<V4Result<string>> {
  if (!(await shopReady(db, ctx.tenant.id))) return { ok: false, code: "shop_not_found" };
  const moved =
    input.reason === "stocktake"
      ? await stocktake(db, {
          botId: ctx.tenant.id,
          productId: input.productId,
          target: input.qty,
          externalRef: input.ref,
          by: input.by,
        })
      : await moveStock(db, {
          botId: ctx.tenant.id,
          productId: input.productId,
          delta: input.reason === "writeoff" ? -input.qty : input.qty,
          reason: input.reason,
          externalRef: input.ref,
          by: input.by,
        });
  if (!moved.ok) return moved;
  const on = await db.call("stock_on_hand", {
    p_bot_id: ctx.tenant.id,
    p_product_id: input.productId,
  });
  const left = Number(on[0]?.stock_on_hand ?? 0);
  const line = warehouseLine([{ reason: input.reason }], input.lang);
  return { ok: true, value: left <= 1 ? `${line}\n${stockLowText(left, input.lang)}` : line };
}
