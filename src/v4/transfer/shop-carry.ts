import { setPointsRates } from "../core/points";
import { setProductBundle } from "../core/bundle-product";
import { setRenewDays } from "../core/renewals";
import { setReviewAskDays } from "../core/reviews";
import { setClubWarnDays, type ClubWarnDays } from "../core/club-warn";
import { setAllLangsOffer } from "../core/all-langs";
import { setContactLink } from "../core/contact-link";
import { setDeliveryNote } from "../core/delivery-note";
import { setLessonsByBot } from "../core/lessons-by-bot";
import { setPdfWatermark } from "../core/pdf-watermark";
import { setProofEta } from "../core/proof-eta";
import { setWinback, type WinbackConfig } from "../core/winback";
import { setBirthdayGreeting, type BirthdayGreeting } from "../core/birthday";
import { setSimilarMaterials, type SimilarMaterials } from "../core/similar";
import { setQuiz } from "../core/quiz";
import { setOverdueHours } from "../core/tickets";
import { setCrmHook } from "../core/crm";
import { saveLimitedOffer } from "../core/limited-offers";
import { setPaymentMode, type PaymentMode } from "../core/deposit";
import type { Quiz } from "@/core/quiz/pure";
import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "../core/db";
import { completeLesson, noteVipCount, stocktake } from "../core/platform";
import { createPromo, PROMO_CODE_RE } from "../core/promo";
import type { CourseCarry } from "./course-carry";

/** Бот в группе клуба: админ с правом приглашать и банить, нет, не удалось спросить. */
export type ClubBotAdmin = "admin" | "not_admin" | "unknown";
/**
 * Вторая опись переноса. Склад, VIP и живые промокоды пишутся в v4. Открытые заказы, скидки,
 * история рассылок и файлы кабинета не копируются: повтор отправил бы
 * оплату и письма второй раз. Пустая область тоже оставляет строку
 * «проверить», чтобы ни одна не пропала молча. public не пишется.
 */

export const CARRY_AREAS = [
  "orders",
  "stock",
  "discounts",
  "promos",
  "students",
  "courses",
  "vip",
  "broadcasts",
  "cabinet",
  "delivery",
  "bundles",
  "renewals",
  "marketing_off",
  "reviews",
  "winback",
  "birthdays",
  "similar",
  "quiz",
  "tickets",
  "crm",
  "leads",
  "offers",
  "payment_mode",
] as const;

export type CarryArea = (typeof CARRY_AREAS)[number];

export type CarryLine = {
  area: CarryArea;
  action: "carry" | "check";
  item: string;
  reason: string;
};

export type ShopSnapshot = {
  openOrders: { id: string }[];
  stock: { productId: string; onHand: number }[];
  discounts: { id: string }[];
  /** promo_codes v3; fixed — в целых единицах валюты магазина, как в v3. */
  promos: V3Promo[];
  students: { buyerId: string; lessonId: string }[];
  /** Курсы v3 с уроками (course-carry.ts): уроки, потоки, пройденные уроки. */
  courses: CourseCarry[];
  /**
   * Группа VIP v3 и число живых подписок. notInMainBot — сколько участников писали
   * только VIP-боту: основной бот v4 не сможет им написать, пока они не напишут ему.
   */
  vip: {
    chatId: string;
    count: number;
    notInMainBot?: number;
    /**
     * Кто из ботов админ группы с правом приглашать и банить (переезд спрашивает
     * Telegram, getChatMember). vip "none" — VIP-бот не подключён; "unknown" — не
     * удалось спросить. Нет поля — не проверяли.
     */
    admins?: { main: ClubBotAdmin; vip: ClubBotAdmin | "none" };
  }[];
  broadcasts: { id: string }[];
  /** delivery_zones v3 (включённые): v4 читает их из общих настроек (119, 141) — в отчёт для сверки цен. */
  deliveryZones: { name: string; price: number }[];
  cabinetFiles: { id: string }[];
  /**
   * Проценты баллов v3 (loyalty_earn_percent, loyalty_max_redeem_percent) — только
   * у магазина с модулем лояльности; нет поля — проценты v4 не трогаются (121).
   */
  points?: { earnPct: number; redeemPct: number };
  /**
   * Составы наборов v3 (app_settings bundle:<товар>): составляющая — вариант, если
   * он выбран, иначе товар (id в v4 те же, 107). Нет поля — наборы не трогаются (122).
   */
  bundles?: { productId: string; parts: { productId: string; qty: number }[] }[];
  /** Товары-подписки v3 (product_subscription:<товар>): срок в днях (123). */
  renewals?: { productId: string; days: number }[];
  /** Оценки v3 (product_reviews): покупатель по Telegram id, без перезаписи новых (124). */
  reviews?: {
    telegramId: number;
    productId: string;
    rating: number;
    comment: string | null;
    createdAt: string;
  }[];
  /** Через сколько дней после выдачи просить оценку (v3 settings.review_ask_days). */
  reviewAskDays?: number;
  /** Дни напоминаний о продлении VIP v3 (vip_warn_days, vip_warn_days_2) → клубы v4 (164). */
  clubWarn?: ClubWarnDays;
  /** v3 multi_language с delivery_lang_timing = "before" → кнопка «Все языки ×N» (165). */
  allLangsOffer?: boolean;
  /** v3 admin_contact_link → ссылка «связаться с продавцом» после «Позвать человека» (167). */
  contactLink?: string;
  /** v3 delivery_email_note → приписка к выдаче в Instagram и WhatsApp (168). */
  deliveryNote?: string;
  /** v3 bots.settings.delivery.pdf_watermark → знак на PDF в кабинете (169). */
  pdfWatermark?: boolean;
  /** v3 bots.settings.delivery.proof_eta / proof_checker → «чек получен — кто проверит» (171). */
  proofEta?: { checker: string | null };
  /** v3 bots.settings.delivery.lessons_by_bot → урок сообщением боту (172). */
  lessonsByBot?: boolean;
  /** Правило оплаты физического товара (v3 payment_mode / deposit_percent, 135). */
  paymentMode?: { mode: PaymentMode; percent: number };
  /** Возвратные продажи v3 (app_settings winback), как есть, со включением (125). */
  winback?: WinbackConfig;
  /** «Похожие материалы» v3 (app_settings similar_materials), со включением (145). */
  similar?: SimilarMaterials;
  /** Поздравление с днём рождения v3 (app_settings birthday_greeting), со включением (143). */
  birthdayGreeting?: BirthdayGreeting;
  /** Дни рождения покупателей v3 (bot_users.state.birthday, «MM-DD») по каналу и id (143). */
  birthdays?: { channel: "telegram" | "instagram" | "whatsapp"; externalId: string; day: string }[];
  /** Отказы v3 от напоминаний о подписке (bot_users.state.sub_off) по каналу и id (147). */
  renewOff?: {
    channel: "telegram" | "instagram" | "whatsapp";
    externalId: string;
    productId: string;
  }[];
  /** Отписавшиеся от рекламы в v3 (bot_users.opt_out) по каналу и id (149). */
  marketingOff?: { channel: "telegram" | "instagram" | "whatsapp"; externalId: string }[];
  /** Квиз-подбор v3 (app_settings quiz), уже разобранный (126). */
  quiz?: Quiz;
  /**
   * Обращения v3 (127): счётчик номеров (helpdesk_seq), срок напоминания и открытые
   * обращения. Номера сохраняются; IG/WhatsApp-обращения (нет Telegram id) — в проверку.
   */
  /** Вебхук CRM v3 (app_settings crm_webhook): адрес, секрет, события (128). */
  crm?: { url: string; secret: string; events: readonly string[] };
  /** Ограниченные предложения v3 (app_settings limited_offers, 132): действующие и будущие. */
  offers?: {
    id: string;
    productId: string;
    categoryId: string | null;
    percent: number;
    startsAt: string;
    endsAt: string;
    limit: number | null;
    title: string | null;
  }[];
  /** Заявки воронки v3 (app_settings crm:lead:<id>, 131): покупатель по каналу, если он уже в v4. */
  leads?: {
    channel: "telegram" | "instagram" | "whatsapp" | "web" | null;
    externalId: string | null;
    stage: string;
    name: string;
    contact: string;
    amountMinor: number | null;
    currency: string | null;
    note: string | null;
    owner: string | null;
    createdAt: string;
    closedAt: string | null;
  }[];
  tickets?: {
    seq: number;
    overdueHours: number;
    open: {
      no: number;
      telegramId: number | null;
      subject: string;
      status: "open" | "waiting";
      assignee: string | null;
      createdAt: string;
    }[];
  };
};

export type V3Promo = {
  id: string;
  code: string;
  type: string;
  value: number;
  maxUses: number | null;
  usedCount: number;
  validUntil: string | null;
  isActive: boolean;
  /** id в списке app_settings.promo_once_per_buyer v3. */
  oncePerBuyer: boolean;
};

/** Почему код v3 не переносится; null — переносится. */
export function promoSkip(p: V3Promo, now: Date): string | null {
  const code = p.code.trim().toUpperCase();
  if (!p.isActive) return "выключен в v3";
  if (p.validUntil && Date.parse(p.validUntil) <= now.getTime()) return "срок истёк";
  if (p.maxUses !== null && p.usedCount >= p.maxUses) return "использования исчерпаны";
  if (!PROMO_CODE_RE.test(code))
    return "код не подходит v4: буквы, цифры, _ и -, 3–32 знака, без пробелов";
  if (p.type !== "percent" && p.type !== "fixed") return `неизвестный вид скидки ${p.type}`;
  if (!Number.isFinite(p.value) || p.value <= 0) return "скидка не больше нуля";
  if (p.type === "percent" && p.value > 100) return "скидка больше 100 %";
  return null;
}

const REASON = {
  orders: "открытый заказ не копируется, чтобы не задвоить оплату",
  discounts: "скидка не стала ценой v4",
  broadcasts: "история не ставится в очередь повторно",
  cabinet: "файл остаётся в хранилище v3",
  delivery:
    "зона и порог бесплатной доставки остаются в настройках магазина: v4 берёт их оттуда и прибавляет цену к заказу — проверить цену",
} as const;

function linesOf(
  area: CarryArea,
  items: string[],
  action: CarryLine["action"],
  reason: string,
): CarryLine[] {
  if (items.length === 0)
    return [{ area, action: "check", item: area, reason: `пусто: ${reason}` }];
  return items.map((item) => ({ area, action, item, reason }));
}

/** План без записи: что перенести и что только проверить. */
export function planShopCarry(s: ShopSnapshot, now = new Date()): CarryLine[] {
  const live = s.promos.filter((p) => promoSkip(p, now) === null);
  const dead = s.promos.filter((p) => promoSkip(p, now) !== null);
  const vipReason =
    s.vip.length > 1 ? "в v4 одна группа на магазин, лишние только в отчёте" : "снимок числа людей";
  return [
    ...linesOf(
      "orders",
      s.openOrders.map((o) => o.id),
      "check",
      REASON.orders,
    ),
    ...linesOf(
      "stock",
      s.stock.map((x) => x.productId),
      "carry",
      "остаток инвентаризацией, повтор с тем же ключом не двигает склад",
    ),
    ...linesOf(
      "discounts",
      s.discounts.map((d) => d.id),
      "check",
      REASON.discounts,
    ),
    ...(s.promos.length === 0
      ? linesOf("promos", [], "carry", "промокодов в v3 нет")
      : [
          ...live.map((p) => ({
            area: "promos" as const,
            action: "carry" as const,
            item: p.code.trim().toUpperCase(),
            reason: "остаток использований и срок как в v3, повтор не задваивает",
          })),
          ...dead.map((p) => ({
            area: "promos" as const,
            action: "check" as const,
            item: p.code,
            reason: promoSkip(p, now)!,
          })),
        ]),
    ...linesOf(
      "students",
      s.students.map((x) => `${x.buyerId}:${x.lessonId}`),
      "carry",
      "урок отмечается пройденным, если доступ уже есть",
    ),
    ...(s.courses.length === 0
      ? linesOf("courses", [], "carry", "курсов с уроками в v3 нет")
      : s.courses.flatMap((c) => [
          {
            area: "courses" as const,
            action: "carry" as const,
            item: c.title,
            reason: `уроков ${c.lessons.length}, потоков ${c.streams.length}, эфиров ${c.lives.length}, учеников с пройденными уроками ${c.done.length}; доступ бессрочный`,
          },
          ...c.left.map((reason) => ({
            area: "courses" as const,
            action: "check" as const,
            item: c.title,
            reason,
          })),
        ])),
    ...linesOf(
      "vip",
      s.vip.map((v) => v.chatId),
      s.vip.length > 1 ? "check" : "carry",
      vipReason,
    ),
    ...s.vip
      .filter((v) => (v.notInMainBot ?? 0) > 0)
      .map((v) => ({
        area: "vip" as const,
        action: "check" as const,
        item: v.chatId,
        reason:
          v.admins && v.admins.vip !== "none"
            ? `${v.notInMainBot} из ${v.count} участников VIP писали только VIP-боту: ссылку в группу и напоминание о продлении им пришлёт VIP-бот (продлевают в основном боте). Не отключайте модуль VIP и не отзывайте токен VIP-бота`
            : `${v.notInMainBot} из ${v.count} участников VIP писали только VIP-боту: основной бот v4 не сможет прислать им напоминание о продлении и ссылку в группу, пока они не напишут ему`,
      })),
    ...s.vip.flatMap((v) => {
      const a = v.admins;
      if (!a || a.main === "admin" || a.vip === "admin") return [];
      const unknown = a.main === "unknown" || a.vip === "unknown";
      return [
        {
          area: "vip" as const,
          action: "check" as const,
          item: v.chatId,
          reason: unknown
            ? "Не удалось спросить Telegram, админ ли бот в группе клуба. Проверьте вручную: основной или VIP-бот должен быть админом с правом приглашать и банить, иначе ссылки в группу не создадутся и исключение не сработает"
            : `${a.vip === "none" ? "Основной бот" : "Ни основной, ни VIP-бот"} не админ группы клуба с правом приглашать и банить: ссылки в группу не создадутся и исключение не сработает. Сделайте бота админом до переезда`,
        },
      ];
    }),
    ...linesOf(
      "broadcasts",
      s.broadcasts.map((b) => b.id),
      "check",
      REASON.broadcasts,
    ),
    ...linesOf(
      "cabinet",
      s.cabinetFiles.map((f) => f.id),
      "check",
      REASON.cabinet,
    ),
    ...linesOf(
      "delivery",
      s.deliveryZones.map((z) => `${z.name}: ${z.price}`),
      "check",
      REASON.delivery,
    ),
  ];
}

export type CarryReport = { carried: number; checks: CarryLine[] };

/**
 * Применить опись. Повтор безопасен: инвентаризация с тем же ключом при
 * том же остатке пишет ноль, урок второй раз не вставляется, занятый код
 * не перезаписывается (строка «проверить»).
 */
export async function applyShopCarry(
  db: V4Db,
  botId: string,
  s: ShopSnapshot,
  now = new Date(),
): Promise<CarryReport> {
  const checks: CarryLine[] = [];
  let carried = 0;
  for (const line of planShopCarry(s, now)) if (line.action === "check") checks.push(line);

  for (const b of s.bundles ?? []) {
    const r = await setProductBundle(db, {
      botId,
      productId: b.productId,
      parts: b.parts,
      by: "transfer",
    });
    if (r.ok) carried += 1;
    else
      checks.push({
        area: "bundles",
        action: "check",
        item: b.productId,
        reason:
          r.code === "not_found"
            ? "набор или составляющая не перенесены в каталог v4 — состав не задан"
            : r.code === "nested"
              ? "в составе другой набор — в v4 так нельзя, состав не задан"
              : "состав не принят v4",
      });
  }

  for (const r of s.renewals ?? []) {
    const done = await setRenewDays(db, { botId, productId: r.productId, days: r.days });
    if (done.ok) carried += 1;
    else
      checks.push({
        area: "renewals",
        action: "check",
        item: r.productId,
        reason: "товар-подписка не перенесена в каталог v4 — срок не задан",
      });
  }

  // «Не напоминать» v3 (147): покупатель и товар уже перенесены; кого нет — одной строкой.
  if (s.renewOff?.length) {
    let missed = 0;
    for (const o of s.renewOff) {
      const r = await db.call("carry_renew_off", {
        p_bot_id: botId,
        p_channel: o.channel,
        p_external_id: o.externalId,
        p_product_id: o.productId,
      });
      if (r[0]?.carry_renew_off === true) carried += 1;
      else missed += 1;
    }
    if (missed > 0)
      checks.push({
        area: "renewals",
        action: "check",
        item: String(missed),
        reason: "отказы «не напоминать» без перенесённого покупателя или товара — не перенесены",
      });
  }

  // Отписка от рекламы v3 (149): кого нет в v4 — одной строкой.
  if (s.marketingOff?.length) {
    let missed = 0;
    for (const o of s.marketingOff) {
      const r = await db.call("carry_marketing_off", {
        p_bot_id: botId,
        p_channel: o.channel,
        p_external_id: o.externalId,
      });
      if (r[0]?.carry_marketing_off === true) carried += 1;
      else missed += 1;
    }
    if (missed > 0)
      checks.push({
        area: "marketing_off",
        action: "check",
        item: String(missed),
        reason: "отписавшиеся от рассылок без перенесённого покупателя — отписка не перенесена",
      });
  }

  // Оценки v3 (124): покупатель уже перенесён (107) по Telegram id; кого нет — одной строкой.
  let reviewsMissed = 0;
  for (const r of s.reviews ?? []) {
    const done = await db.call("carry_review", {
      p_bot_id: botId,
      p_telegram_id: r.telegramId,
      p_product_id: r.productId,
      p_rating: r.rating,
      p_comment: r.comment,
      p_created_at: r.createdAt,
    });
    if (done[0]?.carry_review === true) carried += 1;
    else reviewsMissed += 1;
  }
  if (reviewsMissed > 0)
    checks.push({
      area: "reviews",
      action: "check",
      item: String(reviewsMissed),
      reason:
        "оценки без перенесённого покупателя или товара, либо уже оценённые в v4 — не перенесены",
    });
  if (s.reviewAskDays !== undefined) {
    const d = await setReviewAskDays(db, { botId, days: s.reviewAskDays });
    if (d.ok) carried += 1;
  }
  if (s.clubWarn) {
    const cw = await setClubWarnDays(db, { botId, ...s.clubWarn });
    if (cw.ok) carried += 1;
    else
      checks.push({
        area: "vip",
        action: "check",
        item: `${s.clubWarn.first}/${s.clubWarn.second ?? "-"}`,
        reason: "дни напоминаний о продлении клуба не записаны — проверьте настройку",
      });
  }
  if (s.allLangsOffer) {
    if (await setAllLangsOffer(db, { botId, on: true })) carried += 1;
    else
      checks.push({
        area: "cabinet",
        action: "check",
        item: "all_langs",
        reason: "предложение «Все языки ×N» не включено — проверьте настройку товаров",
      });
  }
  if (s.proofEta) {
    if (await setProofEta(db, { botId, on: true, checker: s.proofEta.checker })) carried += 1;
    else if (await setProofEta(db, { botId, on: true, checker: null })) {
      carried += 1;
      checks.push({
        area: "cabinet",
        action: "check",
        item: "proof_eta",
        reason:
          "имя проверяющего чек не перенесено (длиннее 40 знаков) — покупатель видит «Продавец»; впишите имя в панели",
      });
    }
  }
  if (s.lessonsByBot === true) {
    await setLessonsByBot(db, { botId, on: true });
    carried += 1;
    checks.push({
      area: "courses",
      action: "check",
      item: "lessons_by_bot",
      reason:
        "уроки сообщением боту включены: в v4 бот принимает только ссылку, видео файлом — нет; скажите продавцу",
    });
  }
  if (s.pdfWatermark === true) {
    await setPdfWatermark(db, { botId, on: true });
    carried += 1;
  }
  if (s.deliveryNote) {
    if (await setDeliveryNote(db, { botId, note: s.deliveryNote })) carried += 1;
    else
      checks.push({
        area: "cabinet",
        action: "check",
        item: "delivery_note",
        reason: "приписка к выдаче длиннее 1000 знаков — задайте её в панели",
      });
  }
  if (s.contactLink) {
    if (await setContactLink(db, { botId, link: s.contactLink })) carried += 1;
    else
      checks.push({
        area: "tickets",
        action: "check",
        item: "contact_link",
        reason:
          "ссылка «связаться с продавцом» длиннее 200 знаков или в несколько строк — задайте её в панели",
      });
  }
  if (s.paymentMode) {
    const pm = await setPaymentMode(db, { botId, ...s.paymentMode });
    if (pm.ok) carried += 1;
    else
      checks.push({
        area: "payment_mode",
        action: "check",
        item: s.paymentMode.mode,
        reason: "правило оплаты (задаток или при получении) не записано — проверьте настройку",
      });
  }

  if (s.winback) {
    const w = await setWinback(db, botId, s.winback);
    if (w.ok) carried += 1;
    else
      checks.push({
        area: "winback",
        action: "check",
        item: "winback",
        reason: "настройка возвратных продаж v3 не принята v4 — задайте на странице «Покупатели»",
      });
  }

  if (s.similar?.text.trim()) {
    const g = await setSimilarMaterials(db, botId, s.similar);
    if (g.ok) carried += 1;
    else
      checks.push({
        area: "similar",
        action: "check",
        item: "similar_materials",
        reason: "«Похожие материалы» v3 не приняты v4 — задайте на странице «Покупатели»",
      });
  }

  if (s.birthdayGreeting?.text.trim()) {
    const g = await setBirthdayGreeting(db, botId, s.birthdayGreeting);
    if (g.ok) carried += 1;
    else
      checks.push({
        area: "birthdays",
        action: "check",
        item: "birthday_greeting",
        reason: "поздравление v3 не принято v4 — задайте на странице «Покупатели»",
      });
  }
  if (s.birthdays?.length) {
    let missed = 0;
    for (const b of s.birthdays) {
      const r = await db.call("carry_birthday", {
        p_bot_id: botId,
        p_channel: b.channel,
        p_external_id: b.externalId,
        p_day: b.day,
      });
      if (r[0]?.carry_birthday === true) carried += 1;
      else missed += 1;
    }
    if (missed > 0)
      checks.push({
        area: "birthdays",
        action: "check",
        item: String(missed),
        reason: "дни рождения без перенесённого покупателя или уже заданные в v4 — не перенесены",
      });
  }

  if (s.crm) {
    const h = await setCrmHook(db, botId, {
      url: s.crm.url,
      secret: s.crm.secret,
      events: s.crm.events,
    });
    if (h.ok) carried += 1;
    else
      checks.push({
        area: "crm",
        action: "check",
        item: "crm",
        reason: "адрес вебхука v3 не принят v4 — задайте в «Настройках»",
      });
  }

  if (s.offers) {
    let offersMissed = 0;
    for (const o of s.offers) {
      // На категорию в v4 акций нет; «новая цена» v3 переходит своим процентом (он хранится рядом).
      const r = o.categoryId
        ? null
        : await saveLimitedOffer(db, {
            botId,
            productId: o.productId,
            percent: o.percent,
            startsAt: o.startsAt,
            endsAt: o.endsAt,
            limit: o.limit,
            title: o.title,
            by: "migration",
          });
      if (r?.ok) carried += 1;
      else offersMissed += 1;
    }
    if (offersMissed > 0)
      checks.push({
        area: "offers",
        action: "check",
        item: String(offersMissed),
        reason:
          "акции v3 на категорию, на товар не из v4 или уже закончившиеся — не перенесены; заведите в «Промокодах»",
      });
  }

  if (s.leads) {
    let leadsMissed = 0;
    for (const l of s.leads) {
      const done = await db.call("carry_lead", {
        p_bot_id: botId,
        p_channel: l.channel,
        p_external_id: l.externalId,
        p_stage: l.stage,
        p_name: l.name,
        p_contact: l.contact,
        p_source: "migration",
        p_amount_minor: l.amountMinor,
        p_currency: l.currency,
        p_note: l.note,
        p_owner: l.owner,
        p_created_at: l.createdAt,
        p_closed_at: l.closedAt,
      });
      if (done[0]?.carry_lead === true) carried += 1;
      else leadsMissed += 1;
    }
    if (leadsMissed > 0)
      checks.push({
        area: "leads",
        action: "check",
        item: String(leadsMissed),
        reason:
          "заявки воронки v3 без имени и контакта, с открытой заявкой того же покупателя или уже перенесённые — не перенесены",
      });
  }

  if (s.tickets) {
    await db.call("carry_ticket_seq", { p_bot_id: botId, p_seq: s.tickets.seq });
    const h = await setOverdueHours(db, botId, s.tickets.overdueHours);
    if (h.ok) carried += 1;
    let ticketsMissed = 0;
    for (const t of s.tickets.open) {
      const done =
        t.telegramId == null
          ? []
          : await db.call("carry_ticket", {
              p_bot_id: botId,
              p_telegram_id: t.telegramId,
              p_no: t.no,
              p_subject: t.subject,
              p_status: t.status,
              p_assignee: t.assignee,
              p_created_at: t.createdAt,
            });
      if (done[0]?.carry_ticket === true) carried += 1;
      else ticketsMissed += 1;
    }
    if (ticketsMissed > 0)
      checks.push({
        area: "tickets",
        action: "check",
        item: String(ticketsMissed),
        reason:
          "открытые обращения не из Telegram или без перенесённого покупателя — не перенесены, номера не повторятся",
      });
  }

  if (s.quiz && s.quiz.questions.length > 0) {
    await setQuiz(db, botId, s.quiz);
    carried += 1;
  }

  if (s.points) {
    await setPointsRates(db, { botId, ...s.points });
    carried += 1;
  }

  for (const p of s.promos) {
    if (promoSkip(p, now) !== null) continue;
    const code = p.code.trim().toUpperCase();
    const r = await createPromo(db, {
      botId,
      code,
      kind: p.type as "percent" | "fixed",
      // v3 хранит фиксированную скидку в целых единицах, v4 — в минорных.
      value: p.type === "fixed" ? Math.round(p.value * 100) : Math.round(p.value),
      currency: null,
      maxUses: p.maxUses === null ? null : p.maxUses - p.usedCount,
      oncePerBuyer: p.oncePerBuyer,
      expiresAt: p.validUntil,
      by: "transfer",
    });
    if (r.ok) carried += 1;
    else
      checks.push({
        area: "promos",
        action: "check",
        item: code,
        reason:
          r.reason === "taken"
            ? "код уже есть в v4 (перенесён раньше или создан там), оставлен как был"
            : "v4 не принял код",
      });
  }

  for (const row of s.stock) {
    const r = await stocktake(db, {
      botId,
      productId: row.productId,
      target: row.onHand,
      externalRef: `v3-stock:${row.productId}`,
      by: "transfer",
    });
    if (!r.ok) checks.push({ area: "stock", action: "check", item: row.productId, reason: r.code });
    else carried += 1;
  }

  for (const row of s.students) {
    const r = await completeLesson(db, { botId, buyerId: row.buyerId, lessonId: row.lessonId });
    if (!r.ok) {
      checks.push({
        area: "students",
        action: "check",
        item: row.lessonId,
        reason: r.code === "no_access" ? "доступа к курсу нет, урок не отмечен" : r.code,
      });
    } else if (r.value) carried += 1;
  }

  for (const c of s.courses) {
    const r = (
      await db.call("carry_course", {
        p_bot_id: botId,
        p_course: {
          product_id: c.productId,
          lessons: c.lessons,
          streams: c.streams,
          done: c.done,
        },
      })
    )[0]?.carry_course as { targets?: number; no_access?: number } | undefined;
    if (!r || typeof r !== "object") throw serverFailure("v4.carry_course: пустой ответ");
    if (!r.targets)
      checks.push({
        area: "courses",
        action: "check",
        item: c.title,
        reason: "товара курса нет в v4: уроки не перенесены",
      });
    else carried += 1;
    if (r.no_access)
      checks.push({
        area: "courses",
        action: "check",
        item: c.title,
        reason: `учеников без доступа в v4: ${r.no_access}, их пройденные уроки не отмечены`,
      });
    // Эфиры потоков (157): к перенесённым потокам; правка в v4 не затирается.
    if (r.targets && c.lives.length > 0)
      await db.call("carry_lives", {
        p_bot_id: botId,
        p_product_id: c.productId,
        p_lives: c.lives,
      });
    // Тесты уроков (156): только на уроки, которые есть; заданный в v4 тест не затирается.
    if (r.targets && c.quizzes.length > 0)
      await db.call("carry_lesson_quizzes", {
        p_bot_id: botId,
        p_product_id: c.productId,
        p_quizzes: c.quizzes,
      });
  }

  const vip = s.vip[0];
  if (vip && s.vip.length === 1) {
    const r = await noteVipCount(db, { botId, chatId: vip.chatId, count: vip.count });
    if (!r.ok) checks.push({ area: "vip", action: "check", item: vip.chatId, reason: r.code });
    else carried += 1;
  }
  return { carried, checks };
}
