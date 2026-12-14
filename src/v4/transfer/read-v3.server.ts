import { QUIZ_KEY, parseQuiz } from "@/core/quiz/pure";
import { OPEN_TICKET_DB_STATUSES, TICKET_PREFIX, TICKET_SEQ_KEY } from "@/core/helpdesk/tickets";
import { OVERDUE_KEY, parseOverdueHours } from "@/core/helpdesk/overdue";
import { CRM_KEY, parseCrm } from "@/core/crm/webhook";
import { LEAD_PREFIX, leadKey, parseLead } from "@/core/pipeline/stages";
import { OFFERS_KEY, parseOffers } from "@/core/offers/offers";
import { WINBACK_KEY, parseWinback } from "@/core/winback/winback";
import { BIRTHDAY_KEY, parseBirthday, parseBirthdayConfig } from "@/core/funnel/birthday";
import { SIMILAR_KEY, parseSimilar } from "@/core/similar/similar";
import { paymentModeOf } from "../core/deposit";
import { SUBSCRIPTION_PREFIX, parseSubscriptionDays } from "@/core/catalog/subscription";
import { BUNDLE_PREFIX, parseBundle } from "@/core/bundles/bundle";
import { LOYALTY_MAX_REDEEM_KEY, parseMaxRedeemPercent } from "@/core/discounts/discounts";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { parseKnowledge } from "@/core/consultant/knowledge";
import { parseProfile } from "@/core/consultant/profile";
import { pageAll } from "@/core/db/page";
import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "../core/db";
import type { HistoryChannel, V3Snapshot } from "./plan";
import { clubWarnFromV3 } from "../core/club-warn";
import type { ShopSnapshot, V3Promo } from "./shop-carry";

/** Заказы v3 в работе после оплаты: переезд ждёт их выдачи. */
const V3_IN_WORK = ["accepted", "in_production", "ready"] as const;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
import { PROMO_ONCE_KEY, parsePromoOnce } from "@/core/discounts/promo-once";
import { DELIVERABLE_STATUSES } from "@/core/orders/order-model";
import { COURSE_KEY_PREFIX, parseCourse } from "@/core/courses/course";
import { RUN_KEY_PREFIX, parseRun } from "@/core/courses/run.server";
import { selectIn } from "@/core/courses/db.server";
import { planCourseCarry, type CourseCarry, type V3CourseRun } from "./course-carry";

/**
 * Снимок v3 для переноса (Спецификация, раздел 3): анкета и знания
 * консультанта, флажки фонового ИИ, остаток ИИ, история консультанта, блоки,
 * карточки товаров (описание, ключевые слова, фото).
 * Только чтение v3; каталог берётся из v4 (уже перенесён copy_from_public).
 * Каждая ошибка чтения — сбой, а не «пусто»: перенос по упавшему чтению
 * молча потерял бы данные.
 */

/** Ключи app_settings, которые читает перенос (флажки — как есть). */
export const V3_TRANSFER_KEYS = [
  "consultant_profile",
  "consultant_knowledge",
  "consultant_enabled",
  "inbox_triage_daily_usd",
  "country_ai",
  "country_ai_daily_usd",
  "postpay_ai",
  "postpay_ai_daily_usd",
  "ai_balance",
  "shop_name",
] as const;

export async function readV3Snapshot(
  ctx: Pick<TenantContext, "db" | "tenant">,
  v4: V4Db,
): Promise<V3Snapshot> {
  const settings: Record<string, string | null> = {};
  const rows = await pageAll<{ key: string; value: string | null }>(
    (from, to) => ctx.db.from("app_settings").select("key, value").order("key").range(from, to),
    "перенос v3: app_settings",
  );
  for (const r of rows) {
    if ((V3_TRANSFER_KEYS as readonly string[]).includes(r.key) || r.key.startsWith("chat_"))
      settings[r.key] = r.value;
  }

  const shopName = settings.shop_name ?? ctx.tenant.id;
  const profile = settings.consultant_profile
    ? parseProfile(settings.consultant_profile, shopName)
    : null;
  const knowledge = parseKnowledge(settings.consultant_knowledge);
  let balanceUsd: number | null = null;
  if (settings.ai_balance) {
    const usd = Number((JSON.parse(settings.ai_balance) as { usd?: unknown }).usd);
    if (!Number.isFinite(usd)) throw serverFailure("перенос v3: испорчен ai_balance");
    balanceUsd = usd;
  }

  const users = await pageAll<{ user_key: string; telegram_id: number; state: unknown }>(
    (from, to) =>
      ctx.db
        .from("bot_users")
        .select("user_key, telegram_id, state")
        .order("user_key")
        .range(from, to),
    "перенос v3: bot_users",
  );
  const histories: V3Snapshot["histories"] = [];
  for (const u of users) {
    const c = (u.state as { consultant?: { recent?: unknown } } | null)?.consultant;
    const recent = Array.isArray(c?.recent) ? (c.recent as Array<Record<string, unknown>>) : [];
    const msgs = recent
      .filter(
        (m) => (m.role === "customer" || m.role === "assistant") && typeof m.text === "string",
      )
      .map((m) => ({ role: m.role as "customer" | "assistant", text: String(m.text) }));
    const who = historyChannelOf(u.user_key, u.telegram_id);
    if (msgs.length && who) histories.push({ ...who, recent: msgs });
  }

  const blocked = await pageAll<{ telegram_id: number }>(
    (from, to) =>
      ctx.db
        .from("blocked_users")
        .select("telegram_id")
        .order("bot_id")
        .order("telegram_id")
        .range(from, to),
    "перенос v3: blocked_users",
  );

  // keywords в типах базы — строка, в базе — text[]: разбираем как unknown.
  const v3Rows = await pageAll<{ id: string; description: string; keywords: string }>(
    (from, to) =>
      ctx.db.from("products").select("id, description, keywords").order("id").range(from, to),
    "перенос v3: products",
  );
  const images = await pageAll<{
    product_id: string;
    image_path: string;
    sort_order: number | null;
  }>(
    (from, to) =>
      ctx.db
        .from("product_images")
        .select("id, product_id, image_path, sort_order")
        .order("id")
        .range(from, to),
    "перенос v3: product_images",
  );
  const photos = new Map<string, Array<{ path: string; order: number }>>();
  for (const i of images) {
    if (!i.image_path) continue;
    const list = photos.get(i.product_id) ?? [];
    list.push({ path: i.image_path, order: i.sort_order ?? 0 });
    photos.set(i.product_id, list);
  }

  const catalog = await v4.call("transfer_catalog", { p_bot_id: ctx.tenant.id });
  return {
    profile,
    knowledge,
    settings,
    balanceUsd,
    products: catalog.map((r) => ({
      id: String(r.product_id),
      title: String(r.title),
      variantLabel: (r.variant_label as string | null) ?? null,
      description: (r.description as string | null) ?? null,
      keywords: (r.keywords as string[] | null) ?? [],
    })),
    v3Products: v3Rows.map((p) => ({
      id: String(p.id),
      description: p.description ?? null,
      keywords: Array.isArray(p.keywords as unknown)
        ? (p.keywords as unknown as unknown[]).map(String)
        : [],
      photos: (photos.get(p.id) ?? []).sort((a, b) => a.order - b.order).map((x) => x.path),
    })),
    histories,
    blockedTelegramIds: blocked.map((b) => String(b.telegram_id)),
  };
}

/**
 * Промокоды v3 для второй описи. Все строки магазина (и выключенные, и
 * истёкшие: опись называет их в «проверить»). Сбой чтения — сбой, не «пусто».
 */
export async function readV3Promos(ctx: Pick<TenantContext, "db">): Promise<V3Promo[]> {
  const rows = await pageAll<{
    id: string;
    code: string;
    discount_type: string;
    discount_value: number;
    max_uses: number | null;
    used_count: number;
    valid_until: string | null;
    is_active: boolean;
  }>(
    (from, to) =>
      ctx.db
        .from("promo_codes")
        .select(
          "id, code, discount_type, discount_value, max_uses, used_count, valid_until, is_active",
        )
        .order("id")
        .range(from, to),
    "перенос v3: promo_codes",
  );
  const { data, error } = await ctx.db
    .from("app_settings")
    .select("value")
    .eq("key", PROMO_ONCE_KEY)
    .maybeSingle();
  if (error) throw serverFailure("перенос v3: promo_once_per_buyer");
  const once = new Set(parsePromoOnce(data?.value));
  return rows.map((r) => ({
    id: String(r.id),
    code: r.code,
    type: r.discount_type,
    value: Number(r.discount_value),
    maxUses: r.max_uses,
    usedCount: Number(r.used_count ?? 0),
    validUntil: r.valid_until,
    isActive: r.is_active,
    oncePerBuyer: once.has(String(r.id)),
  }));
}

/**
 * Вторая опись переноса (разбор 24.11): что из v3 копирует `applyShopCarry` и что
 * только называет. Открытые заказы — все, что v3 ещё должен довести (ждут оплаты,
 * проверки чека или оплачены, но не выданы): после флага v3 их больше не увидит.
 * Склад — товары с учётом остатка. VIP — группа и число активных подписок. Рассылки —
 * те, что ещё стоят в очереди. Скидок, уроков и файлов кабинета отдельными строками
 * v3 не хранит: области остаются пустыми, отчёт их всё равно называет. Зоны доставки —
 * в отчёт для сверки цен: v4 читает их из общих настроек (119, 141).
 * Каждая ошибка чтения — сбой, а не «пусто».
 */
export async function readV3Shop(
  ctx: Pick<TenantContext, "db"> & { timezone?: string },
): Promise<ShopSnapshot> {
  const open = await pageAll<{ id: number | string }>(
    (from, to) =>
      ctx.db
        .from("orders")
        .select("id")
        // Ждут оплаты и уже в работе (принят, готовится, готов): v4 о них не узнает —
        // ни шагов выдачи, ни курьера, ни трека (вопрос 8). Довести в v3 до переключения.
        .in("status", [...DELIVERABLE_STATUSES, ...V3_IN_WORK])
        .order("id")
        .range(from, to),
    "перенос v3: открытые заказы",
  );
  const stock = await pageAll<{ id: string; stock_quantity: number | null }>(
    (from, to) =>
      ctx.db
        .from("products")
        .select("id, stock_quantity")
        .not("stock_quantity", "is", null)
        .order("id")
        .range(from, to),
    "перенос v3: склад",
  );
  const promos = await readV3Promos(ctx);
  const { data: group, error: groupError } = await ctx.db
    .from("app_settings")
    .select("value")
    .eq("key", "vip_group_id")
    .maybeSingle();
  if (groupError) throw serverFailure("перенос v3: vip_group_id");
  const chatId = (group?.value ?? "").trim();
  let vip: ShopSnapshot["vip"] = [];
  if (chatId) {
    const { count, error } = await ctx.db
      .from("vip_subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("status", "active")
      .gt("expires_at", new Date().toISOString());
    if (error || count == null) throw serverFailure("перенос v3: vip_subscriptions");
    // Участники VIP пишут отдельному VIP-боту; основной бот v4 не может написать тем,
    // кто ему ни разу не писал (Telegram), — их число идёт в проверку переезда.
    const subs = await pageAll<{ id: string; telegram_id: number }>(
      (from, to) =>
        ctx.db
          .from("vip_subscriptions")
          .select("id, telegram_id")
          .eq("status", "active")
          .gt("expires_at", new Date().toISOString())
          .order("id")
          .range(from, to),
      "перенос v3: участники VIP",
    );
    const keys = [...new Set(subs.map((s) => `tg_${s.telegram_id}`))];
    const known = new Set<string>();
    for (let i = 0; i < keys.length; i += 200) {
      const { data, error: usersError } = await ctx.db
        .from("bot_users")
        .select("user_key")
        .in("user_key", keys.slice(i, i + 200));
      if (usersError || !data) throw serverFailure("перенос v3: покупатели основного бота");
      for (const u of data) known.add(u.user_key);
    }
    vip = [{ chatId, count, notInMainBot: keys.filter((k) => !known.has(k)).length }];
  }
  const queued = await pageAll<{ id: string }>(
    (from, to) =>
      ctx.db.from("broadcasts").select("id").eq("status", "pending").order("id").range(from, to),
    "перенос v3: рассылки в очереди",
  );
  const zones = await pageAll<{ id: string; name: string; price: number }>(
    (from, to) =>
      ctx.db
        .from("delivery_zones")
        .select("id, name, price")
        .eq("is_active", true)
        .order("sort_order")
        .order("id")
        .range(from, to),
    "перенос v3: зоны доставки",
  );
  const courses = await readV3Courses(ctx, ctx.timezone ?? "UTC");
  const { data: rates, error: ratesError } = await ctx.db
    .from("app_settings")
    .select("key, value")
    .in("key", [
      "loyalty_earn_percent",
      LOYALTY_MAX_REDEEM_KEY,
      "vip_warn_days",
      "vip_warn_days_2",
      "delivery_lang_timing",
      "admin_contact_link",
      "delivery_email_note",
    ]);
  if (ratesError) throw serverFailure("перенос v3: проценты баллов");
  const rate = (k: string) => rates?.find((r) => r.key === k)?.value ?? null;
  const earn = Number(rate("loyalty_earn_percent"));
  const bundleRows = await pageAll<{ key: string; value: string | null }>(
    (from, to) =>
      ctx.db
        .from("app_settings")
        .select("key, value")
        .like("key", `${BUNDLE_PREFIX}%`)
        .order("key")
        .range(from, to),
    "перенос v3: наборы",
  );
  const renewRows = await pageAll<{ key: string; value: string | null }>(
    (from, to) =>
      ctx.db
        .from("app_settings")
        .select("key, value")
        .like("key", `${SUBSCRIPTION_PREFIX}%`)
        .order("key")
        .range(from, to),
    "перенос v3: товары-подписки",
  );
  const renewals: NonNullable<ShopSnapshot["renewals"]> = [];
  for (const r of renewRows) {
    const days = parseSubscriptionDays(r.value);
    if (days) renewals.push({ productId: r.key.slice(SUBSCRIPTION_PREFIX.length), days });
  }
  const reviewRows = await pageAll<{
    product_id: string;
    telegram_id: number;
    rating: number;
    comment: string | null;
    created_at: string;
    id: string;
  }>(
    (from, to) =>
      ctx.db
        .from("product_reviews")
        .select("id, product_id, telegram_id, rating, comment, created_at")
        .order("id")
        .range(from, to),
    "перенос v3: оценки товаров",
  );
  const { data: wb, error: wbError } = await ctx.db
    .from("app_settings")
    .select("value")
    .eq("key", WINBACK_KEY)
    .maybeSingle();
  if (wbError) throw serverFailure("перенос v3: возвратные продажи");
  // Похожие материалы (145): настройка целиком.
  const { data: sm, error: smError } = await ctx.db
    .from("app_settings")
    .select("value")
    .eq("key", SIMILAR_KEY)
    .maybeSingle();
  if (smError) throw serverFailure("перенос v3: похожие материалы");
  // День рождения (143): настройка поздравления и дни покупателей из state.birthday.
  const { data: bd, error: bdError } = await ctx.db
    .from("app_settings")
    .select("value")
    .eq("key", BIRTHDAY_KEY)
    .maybeSingle();
  if (bdError) throw serverFailure("перенос v3: поздравление с днём рождения");
  const bdUsers = await pageAll<{
    user_key: string;
    telegram_id: number;
    state: unknown;
    opt_out: boolean | null;
  }>(
    (from, to) =>
      ctx.db
        .from("bot_users")
        .select("user_key, telegram_id, state, opt_out")
        .order("user_key")
        .range(from, to),
    "перенос v3: дни рождения",
  );
  const birthdays: NonNullable<ShopSnapshot["birthdays"]> = [];
  for (const u of bdUsers) {
    const raw = (u.state as { birthday?: unknown } | null)?.birthday;
    const day = typeof raw === "string" ? parseBirthday(raw) : null;
    const who = day ? historyChannelOf(u.user_key, Number(u.telegram_id)) : null;
    if (day && who) birthdays.push({ ...who, day });
  }
  // Отписка от рекламы (149): bot_users.opt_out.
  const marketingOff: NonNullable<ShopSnapshot["marketingOff"]> = [];
  for (const u of bdUsers) {
    if (u.opt_out !== true) continue;
    const who = historyChannelOf(u.user_key, Number(u.telegram_id));
    if (who) marketingOff.push(who);
  }
  // «Не напоминать» о подписке (147): state.sub_off — id товаров.
  const renewOff: NonNullable<ShopSnapshot["renewOff"]> = [];
  for (const u of bdUsers) {
    const off = (u.state as { sub_off?: unknown } | null)?.sub_off;
    if (!Array.isArray(off)) continue;
    const who = historyChannelOf(u.user_key, Number(u.telegram_id));
    if (!who) continue;
    for (const id of off)
      if (typeof id === "string" && UUID_RE.test(id)) renewOff.push({ ...who, productId: id });
  }
  const { data: qz, error: qzError } = await ctx.db
    .from("app_settings")
    .select("value")
    .eq("key", QUIZ_KEY)
    .maybeSingle();
  if (qzError) throw serverFailure("перенос v3: квиз-подбор");
  // Обращения (127): счётчик номеров, срок напоминания и открытые обращения Telegram.
  const { data: hd, error: hdError } = await ctx.db
    .from("app_settings")
    .select("key, value")
    .in("key", [TICKET_SEQ_KEY, OVERDUE_KEY, CRM_KEY])
    .order("key");
  if (hdError) throw serverFailure("перенос v3: настройки обращений и вебхука");
  // Правило оплаты физического товара (135): задаток или при получении.
  const { data: pm, error: pmError } = await ctx.db
    .from("app_settings")
    .select("key, value")
    .in("key", ["payment_mode", "deposit_percent"])
    .order("key");
  if (pmError) throw serverFailure("перенос v3: правило оплаты");
  const pmValue = (k: string) => pm?.find((r) => r.key === k)?.value ?? null;
  const hdValue = (k: string) => hd?.find((r) => r.key === k)?.value ?? null;
  // Вебхук CRM (128): адрес, секрет и события v3, как есть.
  const crm = parseCrm(hdValue(CRM_KEY));
  // Ограниченные предложения (132): действующие и будущие акции v3, как есть.
  const { data: lo, error: loError } = await ctx.db
    .from("app_settings")
    .select("value")
    .eq("key", OFFERS_KEY)
    .maybeSingle();
  if (loError) throw serverFailure("перенос v3: ограниченные предложения");
  const nowMs = Date.now();
  const offers = parseOffers(lo?.value ?? null)
    .filter((o) => Date.parse(o.ends_at) > nowMs)
    .map((o) => ({
      id: o.id,
      productId: o.product_id,
      categoryId: o.category_id ?? null,
      percent: Math.round(Number(o.percent)),
      startsAt: o.starts_at,
      endsAt: o.ends_at,
      limit: o.limit,
      title: o.title ?? null,
    }));
  // Заявки воронки (131): app_settings crm:lead:<id>, все страницы.
  const leadRows = await pageAll<{ key: string; value: string | null }>(
    (from, to) =>
      ctx.db
        .from("app_settings")
        .select("key, value")
        .like("key", `${LEAD_PREFIX}%`)
        .order("key")
        .range(from, to),
    "перенос v3: заявки воронки",
  );
  const leads = leadRows.flatMap((r) => {
    const l = parseLead(r.value);
    if (!l || leadKey(l.id) !== r.key) return [];
    const m = l.user_key ? /^(tg|ig|wa|web)_(.+)$/.exec(l.user_key) : null;
    const channel = m
      ? ({ tg: "telegram", ig: "instagram", wa: "whatsapp", web: "web" } as const)[
          m[1] as "tg" | "ig" | "wa" | "web"
        ]
      : null;
    return [
      {
        channel,
        externalId: m ? m[2]! : null,
        stage: l.stage,
        name: l.name,
        contact: l.contact,
        amountMinor: l.amount == null ? null : Math.round(l.amount * 100),
        currency: l.currency,
        note: l.note,
        owner: l.owner,
        createdAt: l.created_at,
        closedAt: l.closed_at,
      },
    ];
  });
  const ticketRows = await pageAll<{
    id: string;
    status: string;
    payload: unknown;
    created_at: string;
  }>(
    (from, to) =>
      ctx.db
        .from("zernio_logs")
        .select("id, status, payload, created_at")
        .like("event_id", `${TICKET_PREFIX}%`)
        .in("status", [...OPEN_TICKET_DB_STATUSES])
        .order("id")
        .range(from, to),
    "перенос v3: открытые обращения",
  );
  const openTickets: NonNullable<ShopSnapshot["tickets"]>["open"] = [];
  for (const r of ticketRows) {
    const p = (r.payload ?? {}) as Record<string, unknown>;
    const no = Number(p.number);
    const tg = Number(p.telegram_id);
    if (!Number.isInteger(no) || no < 1) continue;
    openTickets.push({
      no,
      telegramId: (p.platform ?? "telegram") === "telegram" && tg > 0 ? tg : null,
      subject: typeof p.subject === "string" ? p.subject : "",
      status: r.status === "open" ? "open" : "waiting",
      assignee: typeof p.assignee === "string" ? p.assignee : null,
      createdAt: r.created_at,
    });
  }
  const bundles: NonNullable<ShopSnapshot["bundles"]> = [];
  for (const r of bundleRows) {
    const items = parseBundle(r.value);
    if (!items?.length) continue;
    bundles.push({
      productId: r.key.slice(BUNDLE_PREFIX.length),
      parts: items.map((i) => ({ productId: i.variantId ?? i.productId, qty: i.qty })),
    });
  }
  return {
    // Как в v3 (core/discounts): начисление не задано — 5 %, потолок списания — 100 %.
    bundles,
    renewals,
    ...(wb?.value ? { winback: parseWinback(wb.value) } : {}),
    ...(sm?.value ? { similar: parseSimilar(sm.value) } : {}),
    ...(bd?.value ? { birthdayGreeting: parseBirthdayConfig(bd.value) } : {}),
    ...(birthdays.length ? { birthdays } : {}),
    ...(renewOff.length ? { renewOff } : {}),
    ...(marketingOff.length ? { marketingOff } : {}),
    ...(qz?.value ? { quiz: parseQuiz(qz.value) } : {}),
    // Дни напоминаний VIP v3 → клубы v4 (164); не заданы — в v4 те же 3 и 1.
    ...(rate("vip_warn_days") !== null || rate("vip_warn_days_2") !== null
      ? { clubWarn: clubWarnFromV3(rate("vip_warn_days"), rate("vip_warn_days_2")) }
      : {}),
    // «Все языки ×N» до оформления (165); без модуля multi_language перенос его снимает.
    ...(rate("delivery_lang_timing") === "before" ? { allLangsOffer: true } : {}),
    // Приписка к выдаче v3 (delivery_email_note) → приписка в Instagram и WhatsApp (168).
    ...(rate("delivery_email_note")?.trim()
      ? { deliveryNote: rate("delivery_email_note")!.trim() }
      : {}),
    // «Связаться» v3 (admin_contact_link) → ссылка в ответе «Позвать человека» (167).
    ...(rate("admin_contact_link")?.trim()
      ? { contactLink: rate("admin_contact_link")!.trim() }
      : {}),
    ...(crm ? { crm } : {}),
    ...(leads.length ? { leads } : {}),
    ...(offers.length ? { offers } : {}),
    // «Всё сразу» — как по умолчанию в v4, переносить нечего.
    ...(pmValue("payment_mode") === "deposit" || pmValue("payment_mode") === "on_receipt"
      ? { paymentMode: paymentModeOf(pmValue("payment_mode"), pmValue("deposit_percent")) }
      : {}),
    tickets: {
      seq: Math.max(Number(hdValue(TICKET_SEQ_KEY)) || 0, ...openTickets.map((t) => t.no)),
      overdueHours: parseOverdueHours(hdValue(OVERDUE_KEY)),
      open: openTickets,
    },
    reviews: reviewRows.map((r) => ({
      telegramId: Number(r.telegram_id),
      productId: r.product_id,
      rating: Number(r.rating),
      comment: r.comment,
      createdAt: r.created_at,
    })),
    points: {
      earnPct: Number.isFinite(earn) && earn > 0 && earn <= 100 ? earn : 5,
      redeemPct: parseMaxRedeemPercent(rate(LOYALTY_MAX_REDEEM_KEY)),
    },
    openOrders: open.map((o) => ({ id: String(o.id) })),
    stock: stock.map((p) => ({ productId: p.id, onHand: Math.max(0, p.stock_quantity ?? 0) })),
    discounts: [],
    promos,
    students: [],
    courses,
    vip,
    broadcasts: queued.map((b) => ({ id: b.id })),
    cabinetFiles: [],
    deliveryZones: zones.map((z) => ({ name: z.name, price: Number(z.price) })),
  };
}

/**
 * Канал и id покупателя v3 по user_key — так же, как copy_from_public (v4/107)
 * заводит buyer_channels: `ig_…` — Instagram, `wa_…` — WhatsApp, `tg_…` — Telegram;
 * старые строки без приставки — Telegram по telegram_id.
 */
export function historyChannelOf(
  userKey: string,
  telegramId: number,
): { channel: HistoryChannel; externalId: string } | null {
  const m = /^(ig|tg|wa)_(.+)$/.exec(userKey);
  if (m) {
    const channel = m[1] === "ig" ? "instagram" : m[1] === "wa" ? "whatsapp" : "telegram";
    return { channel, externalId: m[2]! };
  }
  return telegramId > 0 ? { channel: "telegram", externalId: String(telegramId) } : null;
}

const COURSE_KEY = new RegExp(`^${COURSE_KEY_PREFIX}([0-9a-f-]{36})$`, "i");
const RUN_KEY = new RegExp(`^${RUN_KEY_PREFIX}(.+)$`);

/**
 * Курсы v3 с уроками (разбор 17.10): курс — `app_settings.course_<товар>`, прохождение
 * покупки — `course_run_<позиция заказа>`. Позиция связывает прохождение с курсом
 * (order_items.product_id). Курс без уроков не переносится. Ошибка чтения — сбой.
 */
export async function readV3Courses(
  ctx: Pick<TenantContext, "db">,
  tz: string,
): Promise<CourseCarry[]> {
  const rows = await pageAll<{ key: string; value: string | null }>(
    (from, to) =>
      ctx.db
        .from("app_settings")
        .select("key, value")
        .like("key", `${COURSE_KEY_PREFIX}%`)
        .order("key")
        .range(from, to),
    "перенос v3: курсы",
  );
  const courses = new Map<string, ReturnType<typeof parseCourse>>();
  const runs = new Map<string, string[]>();
  for (const r of rows) {
    const run = RUN_KEY.exec(r.key);
    if (run) {
      const parsed = parseRun(r.value);
      if (parsed && parsed.done.length > 0) runs.set(run[1]!, parsed.done);
      continue;
    }
    const c = COURSE_KEY.exec(r.key);
    if (!c) continue;
    const course = parseCourse(r.value);
    if (course.lessons.length > 0) courses.set(c[1]!.toLowerCase(), course);
  }
  if (courses.size === 0) return [];
  const items = await selectIn<{ id: number | string; product_id: string | null }>(
    "перенос v3: позиции курсов",
    [...runs.keys()],
    (chunk) => ctx.db.from("order_items").select("id, product_id").in("id", chunk.map(String)),
  );
  const byCourse = new Map<string, V3CourseRun[]>();
  for (const it of items) {
    const pid = it.product_id?.toLowerCase();
    const done = runs.get(String(it.id));
    if (!pid || !done || !courses.has(pid)) continue;
    byCourse.set(pid, [...(byCourse.get(pid) ?? []), { item: String(it.id), done }]);
  }
  const names = await selectIn<{ id: string; name: string | null }>(
    "перенос v3: названия курсов",
    [...courses.keys()],
    (chunk) => ctx.db.from("products").select("id, name").in("id", chunk.map(String)),
  );
  const nameOf = new Map(names.map((n) => [n.id.toLowerCase(), n.name?.trim() || n.id]));
  return [...courses.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, course]) =>
      planCourseCarry(id, nameOf.get(id) ?? id, course, byCourse.get(id) ?? [], tz),
    );
}
