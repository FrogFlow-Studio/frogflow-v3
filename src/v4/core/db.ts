import { serverFailure } from "@/lib/server-failure";

/**
 * Доступ ядра v4 к базе. Вся логика денег — в SQL-функциях схемы v4
 * (migrations/v4/002-money.sql): блокировки, уникальные ключи и условные
 * записи работают в базе, а не в коде. Код только вызывает функцию.
 *
 * Две реализации: PostgREST (`postgrestV4Db`, прод, роль арендатора или
 * сервисная) и PGlite в тестах (`src/v4/test/pg.ts`), поэтому тесты гоняют
 * ту же логику, что и прод.
 */
/**
 * Схема v4 не готова для этого запроса: не открыта в API (PGRST106) или в ней нет
 * вызываемой функции — миграция не накатана (PGRST202). Оба случая — «v4 не
 * подключён»: вебхук отвечает 503 (площадка повторит позже), оператор видит сбой.
 * Пустотой («допродаж нет», «уроков нет») это не маскируется.
 */
export const V4_NOT_READY =
  /schema must be one of|PGRST106|PGRST202|Could not find the function|v4:shop_not_ready/i;

/** Магазина нет в схеме v4 (не перенесён), а флаг уже стоит (097, разбор 4.9): как «не подключена». */
export const V4_SHOP_NOT_READY = "v4:shop_not_ready";

export const v4NotReady = (e: unknown): boolean =>
  e instanceof Error && V4_NOT_READY.test(e.message);

export type V4Db = {
  /** Вызвать функцию v4.<fn> с именованными аргументами; всегда массив строк. */
  call(fn: string, args: Record<string, unknown>): Promise<Record<string, unknown>[]>;
};

/** Отказы, которые SQL-функции v4 поднимают как `v4:<код>`. Ожидаемые, не сбой. */
export const V4_REFUSALS = [
  "shop_not_found",
  "empty_order",
  "product_unavailable",
  "points_negative",
  "points_no_rate",
  "points_exceed_balance",
  "points_exceed_limit",
  "order_not_found",
  "amount_not_positive",
  "reason_required",
  "refund_exceeds_paid",
  "receipt_not_found",
  "bad_close_status",
  "append_only",
  "unknown_case_kind",
  "no_work_hours",
  "bad_status",
  "ticket_not_found",
  "ticket_other_open",
  "crm_url",
  "crm_no_hook",
  "lead_empty",
  "legal_empty",
  "catalog_not_empty",
  "lead_not_found",
  "lead_other_open",
  "choose_variant",
  "access_not_found",
  "foreign_bot",
  "stock_negative",
  "bad_step",
  "no_access",
  "product_not_found",
  "invoice_not_found",
  "reply_closed",
  "mixed_cart",
  "sold_out",
  "date_early",
  "quiz_paused",
  "not_seller",
  "access_revoked",
  "lesson_locked",
  "too_many",
  "buyer_has_open_orders",
  "bundle_currency",
  "giveaway_open",
  "birthday_bad",
  "offer_announced",
  "similar_bad",
] as const;
export type V4Refusal = (typeof V4_REFUSALS)[number];

export class V4RefusalError extends Error {
  override name = "V4RefusalError";
  constructor(readonly code: V4Refusal) {
    super(`v4:${code}`);
  }
}

export type V4Result<T> = { ok: true; value: T } | { ok: false; code: V4Refusal };

/** Разбор ошибки базы: `v4:<код>` → отказ, остальное → сбой (serverFailure). */
export function v4Error(fn: string, message: string): Error {
  const m = /v4:([a-z_]+)/.exec(message);
  const code = m?.[1] as V4Refusal | undefined;
  if (code && (V4_REFUSALS as readonly string[]).includes(code)) return new V4RefusalError(code);
  return serverFailure(`v4.${fn} не выполнилась: ${message}`);
}

/** Вызов с отказом в результате, а не исключением. Сбой базы по-прежнему бросается. */
export async function attempt<T>(run: () => Promise<T>): Promise<V4Result<T>> {
  try {
    return { ok: true, value: await run() };
  } catch (e) {
    if (e instanceof V4RefusalError) return { ok: false, code: e.code };
    throw e;
  }
}

export type RpcClient = {
  schema(name: "v4"): {
    rpc(
      fn: string,
      args: Record<string, unknown>,
    ): PromiseLike<{ data: unknown; error: { message: string } | null }>;
  };
};

/**
 * Функции v4, которые возвращают jsonb. PostgREST отдаёт их значение как есть
 * (объект или массив), а ядро читает строку `{ <fn>: значение }`, как PGlite.
 * Без этого списка объект jsonb принимался за строку таблицы, а массив — за
 * строки, и чтение молча давало пусто. Список сверяет тест с миграциями.
 */
export const V4_JSON_FUNCTIONS: ReadonlySet<string> = new Set([
  "accept_exam_candidate",
  "agent_buyer_state",
  "ai_hold",
  "ai_transfer_from_v3",
  "ai_value_report",
  "api_buyers",
  "api_product",
  "apply_points",
  "apply_promo",
  "assistant_claim_undo",
  "assistant_decide",
  "attention",
  "birthday_greeting_settings",
  "buyer_address",
  "buyer_card",
  "buyer_lesson_quiz",
  "buyer_page",
  "buyer_recent_orders",
  "carry_course",
  "carry_variant_files_from_public",
  "catalog_index",
  "certificate_by_code",
  "claim_cart_handoff",
  "claim_day_summary",
  "claim_morning",
  "claim_offer",
  "club_chat_plan",
  "club_join_check",
  "proof_eta",
  "add_bot_lesson",
  "copy_categories_from_public",
  "copy_from_public",
  "copy_other_currency",
  "copy_to_public",
  "create_offer",
  "create_promo",
  "crm_body",
  "crm_hook_of",
  "day_check",
  "delivery_plan",
  "expire_access",
  "first_week",
  "giveaway_draw",
  "giveaway_list",
  "giveaway_public",
  "giveaway_save",
  "growth_pulse",
  "last_paid_products",
  "lesson_quiz_state",
  "limited_offer_badge",
  "limited_offer_params",
  "limited_offers_list",
  "list_categories",
  "list_deals",
  "list_funnels",
  "lost_report_last",
  "lost_talks",
  "money_by_currency",
  "move_report",
  "offer_products",
  "operator_desk",
  "order_all_langs",
  "order_document",
  "order_pay",
  "order_points",
  "order_promo",
  "order_sheet",
  "order_tracking",
  "orders_page",
  "owned_order",
  "panel_search",
  "pay_page",
  "peek_offer",
  "pipeline_board",
  "points_settings",
  "product_bundle",
  "product_details",
  "product_photos",
  "products_by_tag",
  "profit_by_currency",
  "prune_queues",
  "quiz_of",
  "record_incoming",
  "remind_unpaid",
  "reply_speed",
  "save_funnel",
  "save_lead",
  "seller_context",
  "seller_context_v2",
  "seller_order_state",
  "seller_quiet_settings",
  "seller_readiness",
  "seller_settings",
  "set_birthday_greeting",
  "set_crm_hook",
  "set_points_rates",
  "set_product_bundle",
  "set_quiz",
  "set_similar_materials",
  "set_winback",
  "shop_brief",
  "shop_checkout",
  "shop_preflight",
  "similar_materials_settings",
  "stock_forecast",
  "store_extras",
  "store_reviews",
  "student_card",
  "submit_lesson_quiz",
  "tick",
  "today",
  "transfer_from_v3",
  "vip_summary",
  "watch_record",
  "watch_signals",
  "watch_summary",
  "web_order_view",
  "web_unpaid_mails",
  "winback_settings",
]);

/**
 * Номер последней миграции v4, которую ждёт этот код (разбор 06.12, 3.8). База старее —
 * «v4 не подключена» (503 у вебхука, сбой у оператора), а не 500 посреди хода покупателя.
 * Новая миграция: номер здесь и `select v4.bump_schema(<номер>);` в её конце.
 */
export const V4_SCHEMA = 172;

const SCHEMA_TTL_MS = 5 * 60_000;
let schemaOkUntil = 0;

/** Для тестов: забыть, что версия схемы уже сверена. */
export function resetV4SchemaCheck(): void {
  schemaOkUntil = 0;
}

type Rpc = RpcClient["schema"] extends (name: "v4") => infer R ? R : never;

async function ensureSchema(rpc: Rpc, now = Date.now()): Promise<void> {
  if (now < schemaOkUntil) return;
  const { data, error } = await rpc.rpc("schema_version", {});
  const have = error ? null : Number(data);
  if (have == null || !Number.isFinite(have) || have < V4_SCHEMA)
    throw serverFailure(
      `PGRST202: схема v4 ${have ?? "без версии"} старее кода (нужна ${V4_SCHEMA})${error ? `: ${error.message}` : ""}`,
    );
  schemaOkUntil = now + SCHEMA_TTL_MS;
}

/** База v4 магазина из контекста арендатора (роль магазина). Каналы и панель — одна функция (2.10). */
export function v4DbOf(ctx: { db: unknown }): V4Db {
  return postgrestV4Db(ctx.db as object);
}

/**
 * PostgREST: нужна схема v4 в Supabase → Settings → API → Exposed schemas. Перед первым
 * вызовом (и раз в 5 минут) сверяет версию схемы с кодом. Клиент — любой клиент Supabase:
 * схема `v4` не описана в типах базы, приведение одно, здесь (3.11).
 */
export function postgrestV4Db(client: object): V4Db {
  const raw = rawPostgrestV4Db(client as RpcClient);
  return {
    async call(fn, args) {
      await ensureSchema((client as RpcClient).schema("v4"));
      return raw.call(fn, args);
    },
  };
}

/** Без сверки версии: только для проверки формы ответа PostgREST в тестах. */
export function rawPostgrestV4Db(client: RpcClient): V4Db {
  return {
    async call(fn, args) {
      const { data, error } = await client.schema("v4").rpc(fn, args);
      if (error) throw v4Error(fn, error.message);
      if (V4_JSON_FUNCTIONS.has(fn)) return [{ [fn]: data ?? null }];
      if (data == null) return [];
      if (Array.isArray(data)) return data as Record<string, unknown>[];
      if (typeof data === "object") return [data as Record<string, unknown>];
      return [{ [fn]: data }];
    },
  };
}
