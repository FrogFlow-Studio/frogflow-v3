import { serverFailure } from "@/lib/server-failure";
import { attempt, type V4Db, type V4Result } from "./db";
import { recordPayment, type Order, type PaymentOutcome } from "./money/money";
import { today, type SellerLang, type TodayScreen } from "../screens/screens";

/**
 * Покупка, склад, школа, VIP, площадка, рассылка и предполёт (migrations/v4/024).
 * Логика в SQL. Этот модуль только вызывает функции.
 * Переключение живого клиента здесь не делается: предполёт говорит, готов ли
 * магазин, флаг served_by ставит оператор отдельным решением.
 */

export type Gateway = "robokassa" | "stripe" | "kaspi" | "prodamus" | "nowpayments" | "apipay";

type Row = Record<string, unknown>;
const num = (v: unknown): number => Number(v);
const one = (rows: Row[], fn: string): Row => {
  const r = rows[0];
  if (!r) throw serverFailure(`v4.${fn}: пустой ответ`);
  return r;
};
const cell = (row: Row, fn: string) => row[fn];

function toOrder(r: Row): Order {
  return {
    id: String(r.id),
    no: num(r.no),
    buyerId: String(r.buyer_id),
    country: (r.country as string | null) ?? null,
    currency: String(r.currency),
    subtotalMinor: num(r.subtotal_minor),
    pointsUsed: num(r.points_used),
    pointsDiscountMinor: num(r.points_discount_minor),
    totalMinor: num(r.total_minor),
    status: r.status as Order["status"],
    isTest: Boolean(r.is_test),
    expiresAt: new Date(r.expires_at as string | Date),
  };
}

export function touchBuyer(
  db: V4Db,
  input: {
    botId: string;
    channel: "telegram" | "instagram" | "whatsapp" | "web";
    externalId: string;
    now?: Date;
    country?: string | null;
    language?: string | null;
    name?: string | null;
  },
): Promise<string> {
  const args: Record<string, unknown> = {
    p_bot_id: input.botId,
    p_channel: input.channel,
    p_external_id: input.externalId,
    p_country: input.country ?? null,
    p_language: input.language ?? null,
    p_name: input.name ?? null,
  };
  if (input.now) args.p_now = input.now.toISOString();
  return db
    .call("touch_buyer", args)
    .then((rows) => String(cell(one(rows, "touch_buyer"), "touch_buyer")));
}

export async function replyWindowOpen(
  db: V4Db,
  input: { botId: string; channel: string; externalId: string; now?: Date },
): Promise<boolean> {
  const args: Record<string, unknown> = {
    p_bot_id: input.botId,
    p_channel: input.channel,
    p_external_id: input.externalId,
  };
  if (input.now) args.p_now = input.now.toISOString();
  const row = one(await db.call("reply_window_open", args), "reply_window_open");
  return Boolean(cell(row, "reply_window_open"));
}

/** Шлюз пишет в книгу. Повтор того же номера платежа — та же запись. */
export function recordGatewayPayment(
  db: V4Db,
  input: {
    botId: string;
    orderId: string;
    gateway: Gateway;
    amountMinor: number;
    currency: string;
    externalRef: string;
    note?: string;
    by: string;
  },
): Promise<V4Result<PaymentOutcome>> {
  return recordPayment(db, {
    botId: input.botId,
    orderId: input.orderId,
    amountMinor: input.amountMinor,
    currency: input.currency,
    method: input.gateway,
    externalRef: input.externalRef,
    ...(input.note ? { note: input.note } : {}),
    by: input.by,
  });
}

export function saveProduct(
  db: V4Db,
  input: {
    botId: string;
    title: string;
    kind: "file" | "club";
    priceMinor: number;
    description?: string | null;
    productId?: string | null;
    trackStock?: boolean;
    /** Вещь (доставка или самовывоз). Не задано — при создании нет, при правке как было. */
    physical?: boolean | null;
  },
): Promise<V4Result<string>> {
  return attempt(async () =>
    String(
      cell(
        one(
          await db.call("save_product", {
            p_bot_id: input.botId,
            p_title: input.title,
            p_kind: input.kind,
            p_price_minor: input.priceMinor,
            p_description: input.description ?? null,
            p_product_id: input.productId ?? null,
            p_track_stock: input.trackStock ?? false,
            p_physical: input.physical ?? null,
          }),
          "save_product",
        ),
        "save_product",
      ),
    ),
  );
}

export function moveStock(
  db: V4Db,
  input: {
    botId: string;
    productId: string;
    delta: number;
    reason: "receipt" | "sale" | "writeoff" | "stocktake";
    externalRef: string;
    by: string;
  },
): Promise<V4Result<number>> {
  return attempt(async () =>
    num(
      cell(
        one(
          await db.call("move_stock", {
            p_bot_id: input.botId,
            p_product_id: input.productId,
            p_delta: input.delta,
            p_reason: input.reason,
            p_external_ref: input.externalRef,
            p_created_by: input.by,
          }),
          "move_stock",
        ),
        "move_stock",
      ),
    ),
  );
}

export function stocktake(
  db: V4Db,
  input: { botId: string; productId: string; target: number; externalRef: string; by: string },
): Promise<V4Result<number>> {
  return attempt(async () =>
    num(
      cell(
        one(
          await db.call("stocktake", {
            p_bot_id: input.botId,
            p_product_id: input.productId,
            p_target: input.target,
            p_external_ref: input.externalRef,
            p_created_by: input.by,
          }),
          "stocktake",
        ),
        "stocktake",
      ),
    ),
  );
}

export function placeOrder(
  db: V4Db,
  input: {
    botId: string;
    buyerId: string;
    country: string | null;
    productIds: string[];
    points?: number;
    isTest?: boolean;
    by: string;
  },
): Promise<V4Result<Order>> {
  return attempt(async () =>
    toOrder(
      one(
        await db.call("place_order", {
          p_bot_id: input.botId,
          p_buyer_id: input.buyerId,
          p_country: input.country,
          p_product_ids: input.productIds,
          p_points: input.points ?? 0,
          p_is_test: input.isTest ?? false,
          p_created_by: input.by,
        }),
        "place_order",
      ),
    ),
  );
}

export const FULFILLMENT_STEPS = ["accepted", "working", "ready", "handed"] as const;
export type FulfillmentStep = (typeof FULFILLMENT_STEPS)[number];

export function advanceFulfillment(
  db: V4Db,
  input: { botId: string; orderId: string; step: FulfillmentStep; by: string },
): Promise<V4Result<FulfillmentStep>> {
  return attempt(async () => {
    const step = String(
      cell(
        one(
          await db.call("advance_fulfillment", {
            p_bot_id: input.botId,
            p_order_id: input.orderId,
            p_step: input.step,
            p_created_by: input.by,
          }),
          "advance_fulfillment",
        ),
        "advance_fulfillment",
      ),
    );
    return step as FulfillmentStep;
  });
}

export function addLesson(
  db: V4Db,
  input: { botId: string; productId: string; title: string; position: number },
): Promise<V4Result<string>> {
  return attempt(async () =>
    String(
      cell(
        one(
          await db.call("add_lesson", {
            p_bot_id: input.botId,
            p_product_id: input.productId,
            p_title: input.title,
            p_position: input.position,
          }),
          "add_lesson",
        ),
        "add_lesson",
      ),
    ),
  );
}

export function completeLesson(
  db: V4Db,
  input: { botId: string; buyerId: string; lessonId: string; now?: Date },
): Promise<V4Result<boolean>> {
  const args: Record<string, unknown> = {
    p_bot_id: input.botId,
    p_buyer_id: input.buyerId,
    p_lesson_id: input.lessonId,
  };
  if (input.now) args.p_now = input.now.toISOString();
  return attempt(async () =>
    Boolean(
      cell(one(await db.call("complete_lesson", args), "complete_lesson"), "complete_lesson"),
    ),
  );
}

export function noteVipCount(
  db: V4Db,
  input: { botId: string; chatId: string; count: number; now?: Date },
): Promise<V4Result<number>> {
  const args: Record<string, unknown> = {
    p_bot_id: input.botId,
    p_chat_id: input.chatId,
    p_count: input.count,
  };
  if (input.now) args.p_now = input.now.toISOString();
  return attempt(async () =>
    num(cell(one(await db.call("note_vip_count", args), "note_vip_count"), "note_vip_count")),
  );
}

export type VipSummary = {
  chatId: string;
  /** Людей в группе по последнему подсчёту (с админами и ботами); null — ещё не считали. */
  members: number | null;
  countedAt: string | null;
  active: number;
};

/** Сводка VIP-группы для панели (#230 из v3); null — у магазина нет VIP-группы. */
export async function vipSummary(db: V4Db, botId: string): Promise<VipSummary | null> {
  const raw = (await db.call("vip_summary", { p_bot_id: botId }))[0]?.vip_summary as
    | {
        chat_id?: string;
        member_count?: number | null;
        counted_at?: string | null;
        active?: number;
      }
    | null
    | undefined;
  if (!raw?.chat_id) return null;
  return {
    chatId: String(raw.chat_id),
    members: raw.member_count == null ? null : Number(raw.member_count),
    countedAt: raw.counted_at ?? null,
    active: Number(raw.active ?? 0),
  };
}

export async function vipActiveAccess(db: V4Db, botId: string, now?: Date): Promise<number> {
  const args: Record<string, unknown> = { p_bot_id: botId };
  if (now) args.p_now = now.toISOString();
  return num(
    cell(one(await db.call("vip_active_access", args), "vip_active_access"), "vip_active_access"),
  );
}

export function setMarketListing(
  db: V4Db,
  botId: string,
  listed: boolean,
): Promise<V4Result<boolean>> {
  return attempt(async () =>
    Boolean(
      cell(
        one(
          await db.call("set_market_listing", { p_bot_id: botId, p_listed: listed }),
          "set_market_listing",
        ),
        "set_market_listing",
      ),
    ),
  );
}

export type MarketProduct = {
  botId: string;
  productId: string;
  title: string;
  priceMinor: number;
  currency: string;
};

export async function marketProducts(db: V4Db, query = ""): Promise<MarketProduct[]> {
  const rows = await db.call("market_products", { p_query: query });
  return rows.map((r) => ({
    botId: String(r.bot_id),
    productId: String(r.product_id),
    title: String(r.title),
    priceMinor: num(r.base_price_minor),
    currency: String(r.currency),
  }));
}

export function joinWaitlist(
  db: V4Db,
  input: { botId: string; productId: string; buyerId: string },
): Promise<V4Result<boolean>> {
  return attempt(async () =>
    Boolean(
      cell(
        one(
          await db.call("join_waitlist", {
            p_bot_id: input.botId,
            p_product_id: input.productId,
            p_buyer_id: input.buyerId,
          }),
          "join_waitlist",
        ),
        "join_waitlist",
      ),
    ),
  );
}

export type ListedOrder = {
  orderId: string;
  no: number;
  status: string;
  currency: string;
  totalMinor: number;
  paidMinor: number;
  dueMinor: number;
  moneyState: string;
};

export async function listOrders(db: V4Db, botId: string): Promise<ListedOrder[]> {
  const rows = await db.call("list_orders", { p_bot_id: botId, p_limit: 50 });
  return rows.map((r) => ({
    orderId: String(r.order_id),
    no: num(r.no),
    status: String(r.status),
    currency: String(r.currency),
    totalMinor: num(r.total_minor),
    paidMinor: num(r.paid_minor),
    dueMinor: num(r.due_minor),
    moneyState: String(r.money_state),
  }));
}

export const ORDER_FILTERS = ["all", "unpaid", "ship", "done", "closed"] as const;
export type OrderFilter = (typeof ORDER_FILTERS)[number];
export type OrderCursor = { at: string; id: string };
export type PagedOrder = ListedOrder & {
  createdAt: string;
  step: string | null;
  /** Есть товар со складом: шаги выдачи и трек-номер. */
  physical: boolean;
  buyerName: string | null;
  items: string[];
  tracking: string | null;
  /** Куда и когда везти (103): у заказа с доставкой или датой выдачи, иначе null. */
  delivery: OrderDelivery | null;
};
export type OrderDelivery = {
  on: string | null;
  zone: string | null;
  address: string | null;
  phone: string | null;
  slot: string | null;
  note: string | null;
};
export type OrdersPage = { total: number; rows: PagedOrder[]; next: OrderCursor | null };

function deliveryOf(raw: unknown): OrderDelivery | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  return {
    on: str(r.on),
    zone: str(r.zone),
    address: str(r.address),
    phone: str(r.phone),
    slot: str(r.slot),
    note: str(r.note),
  };
}

/** Экран «Заказы»: все заказы постранично (045), курсор (created_at, id), без обрезки. */
export async function ordersPage(
  db: V4Db,
  botId: string,
  q: {
    filter?: OrderFilter;
    no?: number | null;
    after?: OrderCursor | null;
    limit?: number;
    /** Только заказы старше N часов (060), 1..720. */
    olderHours?: number | null;
  } = {},
): Promise<OrdersPage> {
  const rows = await db.call("orders_page", {
    p_bot_id: botId,
    p_filter: q.filter ?? "all",
    p_no: q.no ?? null,
    p_after_at: q.after?.at ?? null,
    p_after_id: q.after?.id ?? null,
    p_limit: q.limit ?? 30,
    ...(q.olderHours ? { p_older_hours: q.olderHours } : {}),
  });
  const raw = (rows[0]?.orders_page ?? {}) as {
    total?: number | string;
    rows?: Record<string, unknown>[];
    next?: { at: string; id: string } | null;
  };
  return {
    total: num(raw.total ?? 0),
    next: raw.next ? { at: String(raw.next.at), id: String(raw.next.id) } : null,
    rows: (raw.rows ?? []).map((r) => ({
      orderId: String(r.order_id),
      no: num(r.no),
      status: String(r.status),
      currency: String(r.currency),
      totalMinor: num(r.total_minor),
      paidMinor: num(r.paid_minor),
      dueMinor: num(r.due_minor),
      moneyState: String(r.money_state),
      createdAt: String(r.created_at),
      step: typeof r.step === "string" ? r.step : null,
      physical: r.physical === true,
      buyerName: typeof r.buyer_name === "string" ? r.buyer_name : null,
      items: Array.isArray(r.items) ? r.items.map(String) : [],
      tracking: typeof r.tracking === "string" ? r.tracking : null,
      delivery: deliveryOf(r.delivery),
    })),
  };
}

export type ListedProduct = {
  id: string;
  title: string;
  kind: string;
  status: string;
  priceMinor: number;
  description: string | null;
  trackStock: boolean;
  onHand: number;
  /** Вещь: доставка или самовывоз, не смешивается в корзине с цифровым (035, 093). */
  physical: boolean;
  /** Предзаказ (106): при нулевом остатке заказ принимается; from — дата отправки. */
  preorder: { from: string | null } | null;
};

/** Страница каталога (104): PostgREST режет ответ на max_rows, поэтому читаем до конца. */
const PRODUCTS_PAGE = 500;

export async function listProducts(db: V4Db, botId: string): Promise<ListedProduct[]> {
  const rows: Record<string, unknown>[] = [];
  for (let offset = 0; ; offset += PRODUCTS_PAGE) {
    const page = await db.call("list_products", {
      p_bot_id: botId,
      p_offset: offset,
      p_limit: PRODUCTS_PAGE,
    });
    rows.push(...page);
    if (page.length < PRODUCTS_PAGE) break;
  }
  return rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    kind: String(r.kind),
    status: String(r.status),
    priceMinor: num(r.base_price_minor),
    description: (r.description as string | null) ?? null,
    trackStock: Boolean(r.track_stock),
    onHand: num(r.on_hand),
    physical: r.physical === true,
    preorder: r.preorder === true ? { from: dayOf(r.preorder_from) } : null,
  }));
}

/** Дата из базы: PostgREST отдаёт строку, PGlite — Date. */
function dayOf(v: unknown): string | null {
  if (typeof v === "string" && v) return v.slice(0, 10);
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const p = (n: number) => String(n).padStart(2, "0");
    return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
  }
  return null;
}

/** Склад товара для карточки (106): нет остатка — предзаказ или «нет в наличии». */
export async function productStock(
  db: V4Db,
  botId: string,
  productId: string,
): Promise<{ soldOut: boolean; preorder: { from: string | null } | null } | undefined> {
  const r = (await db.call("product_stock", { p_bot_id: botId, p_product_id: productId }))[0];
  if (!r || r.track_stock !== true) return undefined;
  return {
    soldOut: num(r.on_hand) < 1,
    preorder: r.preorder === true ? { from: dayOf(r.preorder_from) } : null,
  };
}

/** Включить или выключить предзаказ товара со складом (106). Нет такого товара — false. */
export async function setPreorder(
  db: V4Db,
  input: { botId: string; productId: string; on: boolean; from: string | null },
): Promise<boolean> {
  const r = await db.call("set_preorder", {
    p_bot_id: input.botId,
    p_product_id: input.productId,
    p_on: input.on,
    p_from: input.on ? input.from : null,
  });
  return r[0]?.set_preorder === true;
}

export type SalesDay = { day: string; currency: string; amountMinor: number; entries: number };

export async function salesDays(db: V4Db, botId: string): Promise<SalesDay[]> {
  const rows = await db.call("sales_days", { p_bot_id: botId });
  return rows.map((r) => ({
    day: String(r.day).slice(0, 10),
    currency: String(r.currency),
    amountMinor: num(r.amount_minor),
    entries: num(r.entries),
  }));
}

export function recordPlatformPayment(
  db: V4Db,
  input: {
    botId: string;
    invoiceId: string;
    amountMinor: number;
    currency: string;
    externalRef: string;
    by: string;
  },
): Promise<V4Result<{ entryId: number; duplicate: boolean }>> {
  return attempt(async () => {
    const r = one(
      await db.call("record_platform_payment", {
        p_bot_id: input.botId,
        p_invoice_id: input.invoiceId,
        p_amount_minor: input.amountMinor,
        p_currency: input.currency,
        p_external_ref: input.externalRef,
        p_created_by: input.by,
      }),
      "record_platform_payment",
    );
    return { entryId: num(r.entry_id), duplicate: Boolean(r.duplicate) };
  });
}

export type Preflight = {
  blockers: string[];
  warnings: string[];
  products: number;
  methods: number;
  emptyDescriptions: number;
  openCases: number;
};

export async function shopPreflight(db: V4Db, botId: string): Promise<Preflight> {
  const raw = cell(
    one(await db.call("shop_preflight", { p_bot_id: botId }), "shop_preflight"),
    "shop_preflight",
  );
  const r = (typeof raw === "string" ? JSON.parse(raw) : raw) as Preflight;
  return {
    blockers: r.blockers ?? [],
    warnings: r.warnings ?? [],
    products: num(r.products),
    methods: num(r.methods),
    emptyDescriptions: num(
      r.emptyDescriptions ?? (r as { empty_descriptions?: number }).empty_descriptions,
    ),
    openCases: num(r.openCases ?? (r as { open_cases?: number }).open_cases),
  };
}

/** Готовность к замене v3 для одного магазина. Флаг отсюда не пишется. */
export function cutoverDecision(report: Preflight): { ready: boolean } {
  return { ready: report.blockers.length === 0 };
}

export type PaymentMethodRow = {
  id: string;
  kind: string;
  country: string | null;
  currency: string;
  details: string;
};

export async function listPaymentMethods(db: V4Db, botId: string): Promise<PaymentMethodRow[]> {
  const rows = await db.call("list_payment_methods", { p_bot_id: botId });
  return rows.map((r) => ({
    id: String(r.id),
    kind: String(r.kind),
    country: (r.country as string | null) ?? null,
    currency: String(r.currency),
    details: String(r.details ?? ""),
  }));
}

export function savePaymentMethod(
  db: V4Db,
  input: {
    botId: string;
    kind: string;
    country: string | null;
    currency: string;
    details: string;
    methodId?: string | null;
  },
): Promise<V4Result<string>> {
  return attempt(async () =>
    String(
      cell(
        one(
          await db.call("save_payment_method", {
            p_bot_id: input.botId,
            p_kind: input.kind,
            p_country: input.country,
            p_currency: input.currency,
            p_details: input.details,
            p_method_id: input.methodId ?? null,
          }),
          "save_payment_method",
        ),
        "save_payment_method",
      ),
    ),
  );
}

export type LessonRow = {
  id: string;
  productId: string;
  title: string;
  position: number;
  /** День открытия от старта потока или начала доступа (066); null — сразу. */
  openDay: number | null;
  /** Текст и ссылка урока (067). */
  body: string | null;
  link: string | null;
};

export async function listLessons(db: V4Db, botId: string): Promise<LessonRow[]> {
  const rows = await db.call("list_lessons", { p_bot_id: botId });
  return rows.map((r) => ({
    id: String(r.id),
    productId: String(r.product_id),
    title: String(r.title),
    position: num(r.position),
    openDay: r.open_day == null ? null : num(r.open_day),
    body: typeof r.body === "string" ? r.body : null,
    link: typeof r.link === "string" ? r.link : null,
  }));
}

export type SellerDesk = {
  day: TodayScreen;
  orders: ListedOrder[];
  products: ListedProduct[];
  methods: PaymentMethodRow[];
  lessons: LessonRow[];
  sales: SalesDay[];
};

/** День продавца: дела, заказы, каталог, уроки, способы оплаты и выручка из книги. */
export async function sellerDesk(
  db: V4Db,
  botId: string,
  lang: SellerLang = "ru",
): Promise<SellerDesk> {
  const [day, orders, products, sales, methods, lessons] = await Promise.all([
    today(db, botId, lang),
    listOrders(db, botId),
    listProducts(db, botId),
    salesDays(db, botId),
    listPaymentMethods(db, botId),
    listLessons(db, botId),
  ]);
  return { day, orders, products, sales, methods, lessons };
}
