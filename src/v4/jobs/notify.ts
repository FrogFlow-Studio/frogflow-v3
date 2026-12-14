import { NOTIFY_JOB_TEXTS } from "../channels/buyer-texts";
import type { CaseKind, QueuedNotification, SendOutcome } from "../core/cases/cases";
import { MARKETING_KINDS } from "../core/marketing-off";
import { claimNotifications, finishNotification, openCase } from "../core/cases/cases";
import type { V4Db } from "../core/db";
import { trackingMessage, trackingOf } from "../core/tracking";
import { backInStockCard, fulfillmentStepCard, remindCard } from "../screens/school-stock";
import type { SendButton } from "./deliver";
import { CASE_CARDS, type SellerLang } from "../screens/screens";

const { T, LOCALE } = NOTIFY_JOB_TEXTS;

/**
 * Отправка уведомлений v4 (v4.notifications, migrations/v4/003): срочные —
 * сразу, сводные — одним сообщением на магазин и адресата (решение 66).
 *
 * «Один раз» держит база: claim_notifications ставит «sending» с арендой, и
 * второй исполнитель ту же строку не возьмёт; итог (sent/failed/unknown)
 * окончательный — «могло дойти» не повторяем (CLAUDE.md). Куда и на каком
 * языке слать, решает адаптер канала (resolve): продавцу — в его чат
 * уведомлений, оператору — в чат платформы, покупателю — в его канал.
 */

export type NotifyTarget = {
  lang: SellerLang;
  send: (
    text: string,
    signal: AbortSignal,
    buttons?: readonly SendButton[],
    /** Фото к сообщению (138, фото упаковки): текст уходит подписью. */
    photoUrl?: string,
  ) => Promise<SendOutcome>;
};
export type NotifyDeps = {
  db: V4Db;
  /** null — слать некуда (чат не подключён): уведомление «failed», без повтора. */
  resolve: (n: QueuedNotification) => Promise<NotifyTarget | null>;
  /** Ссылка на «Сегодня (v4)» магазина. */
  panelUrl: (botId: string) => string;
  /** Адрес картинки из хранилища магазина (фото упаковки); не задан — фото не шлём. */
  imageUrl?: (botId: string, path: string) => string;
  /** Адрес витрины магазина (storefrontBase); нет — ссылки на страницы витрины не добавляются. */
  shopBase?: (botId: string) => string | null;
  budgetMs?: number;
  perSendMs?: number;
  now?: () => number;
  /** Только эти магазины (обслуживаемые v4); остальные остаются в очереди. */
  botIds?: readonly string[];
};

export const NOTIFY_TEXTS = T;

/**
 * Кнопки одиночного уведомления покупателю: «снова в наличии» — «Купить»
 * (открывает товар в чате), напоминание о выдаче — «Заказ». Текст и кнопки берутся
 * из одной карточки (school-stock), раньше кнопка терялась: уходил только текст.
 */
export function notificationButtons(n: QueuedNotification, lang: SellerLang): SendButton[] {
  if (n.audience !== "buyer") return [];
  const own = kindButtons(n, lang);
  // Реклама (149): последней — «Отписаться», кроме оценки 1–5 (там и так пять кнопок).
  if (MARKETING_KINDS.has(n.kind) && n.kind !== "review_ask")
    return [...own, { label: T.unsubBtn[lang], data: "unsub" }];
  return own;
}

function kindButtons(n: QueuedNotification, lang: SellerLang): SendButton[] {
  if (n.kind === "waitlist_back") {
    const productId = typeof n.params.product_id === "string" ? n.params.product_id : "";
    if (!productId) return [];
    const title = typeof n.params.title === "string" ? n.params.title : "";
    return backInStockCard({ title, productId, lang }).buttons.filter((b) =>
      b.data.startsWith("open:"),
    );
  }
  // Оценка закрытого обращения (127): кнопки 1–5.
  if (n.kind === "ticket_rate") {
    const id = typeof n.params.ticket_id === "string" ? n.params.ticket_id : "";
    if (!id) return [];
    return [1, 2, 3, 4, 5].map((r) => ({ label: `${r} ⭐`, data: `trate:${id}:${r}` }));
  }
  // Эфиры курса (157): кнопка на расписание.
  if (n.kind === "live_day" || n.kind === "live_hour" || n.kind === "live_rec")
    return [{ label: T.livesBtn[lang], data: "lives" }];
  // Возвратная продажа (125): текст продавца и кнопка в каталог.
  if (n.kind === "winback") return [{ label: T.winbackBtn[lang], data: "catalog" }];
  // День рождения (143): текст продавца и та же кнопка в каталог.
  if (n.kind === "birthday") return [{ label: T.winbackBtn[lang], data: "catalog" }];
  // Похожие материалы (145): до трёх товаров кнопками в карточку.
  if (n.kind === "similar") {
    const list = Array.isArray(n.params.products) ? n.params.products : [];
    return list
      .map((x) => x as { id?: unknown; title?: unknown })
      .filter((x) => typeof x.id === "string" && typeof x.title === "string")
      .slice(0, 3)
      .map((x) => ({ label: String(x.title).slice(0, 60), data: `open:${String(x.id)}` }));
  }
  // Акция (144): товар и каталог.
  if (n.kind === "offer_announce" || n.kind === "offer_remind") {
    const productId = typeof n.params.product_id === "string" ? n.params.product_id : "";
    const catalog = { label: T.winbackBtn[lang], data: "catalog" };
    return productId
      ? [{ label: T.offerOpen[lang], data: `open:${productId}` }, catalog]
      : [catalog];
  }
  // Просьба оценить (124): кнопки 1–5 на первый не оценённый товар заказа.
  if (n.kind === "review_ask") {
    const productId = typeof n.params.product_id === "string" ? n.params.product_id : "";
    if (!productId) return [];
    return [1, 2, 3, 4, 5].map((r) => ({ label: `${r} ⭐`, data: `rate:${productId}:${r}` }));
  }
  // Товар-подписка (123): «Продлить» открывает товар в чате, «Не напоминать» — отказ.
  if (n.kind === "renew_remind") {
    const productId = typeof n.params.product_id === "string" ? n.params.product_id : "";
    if (!productId) return [];
    return [
      { label: T.renewBtn[lang], data: `open:${productId}` },
      { label: T.renewOffBtn[lang], data: `renewoff:${productId}` },
    ];
  }
  // Напоминание о выдаче — с кнопкой «Заказ» на свой заказ (16.4).
  if (n.kind === "fulfill_remind") {
    if (!n.orderId) return [];
    return remindCard({ on: "", orderId: n.orderId, lang }).buttons;
  }
  // Шаг выдачи (35.3) — та же кнопка «Заказ».
  if (n.kind === "fulfill_step") {
    if (!n.orderId) return [];
    return fulfillmentStepCard({ no: 0, step: "", orderId: n.orderId, lang }).buttons;
  }
  return [];
}

/** Одна строка уведомления на языке адресата; null — вид неизвестен. */
export function notificationLine(
  n: QueuedNotification,
  lang: SellerLang,
  /** Адрес витрины магазина (/s/<магазин>): к сертификату — ссылка проверки. */
  shopBase?: string | null,
): string | null {
  const [what, kind] = n.kind.split(":") as [string, CaseKind | undefined];
  const orderNo =
    n.params.order_no != null ? ` · ${T.order[lang]} №${String(n.params.order_no)}` : "";
  if (n.kind === "fulfill_remind") {
    const on = typeof n.params.on === "string" ? n.params.on.slice(0, 10) : "";
    return remindCard({ on, orderId: n.orderId ?? "", lang }).text;
  }
  if (n.kind === "fulfill_step") {
    const step = typeof n.params.step === "string" ? n.params.step : "";
    const no = Number(n.params.order_no);
    if (!step || !Number.isFinite(no) || !n.orderId) return null;
    const text = fulfillmentStepCard({ no, step, orderId: n.orderId, lang }).text;
    const due = Number(n.params.due_minor ?? 0);
    if (!(due > 0)) return text;
    const sum = `${(due / 100).toFixed(2)} ${String(n.params.currency ?? "")}`.trim();
    return `${text}\n\n${T.stepDue[lang].replace("{sum}", sum)}`;
  }
  if (n.kind === "waitlist_back") {
    const title = typeof n.params.title === "string" ? n.params.title : "";
    const productId = typeof n.params.product_id === "string" ? n.params.product_id : "";
    return backInStockCard({ title, productId, lang }).text;
  }
  if (n.kind === "cart_nudge") {
    const titles = Array.isArray(n.params.titles)
      ? n.params.titles.filter((x): x is string => typeof x === "string")
      : [];
    if (!titles.length) return null;
    const shown =
      titles.slice(0, 3).join(", ") + (titles.length > 3 ? ` +${titles.length - 3}` : "");
    const total =
      `${(Number(n.params.total_minor ?? 0) / 100).toFixed(2)} ${String(n.params.currency ?? "")}`.trim();
    return T.cartNudge[lang].replace("{items}", shown).replace("{total}", total);
  }
  if (n.kind === "student_idle") {
    const course = typeof n.params.course === "string" ? n.params.course : "";
    if (!course) return null;
    if (n.audience === "buyer") {
      const lesson = typeof n.params.lesson === "string" ? n.params.lesson : "";
      return lesson
        ? T.studentIdle[lang].replace("{course}", course).replace("{lesson}", lesson)
        : null;
    }
    const name = typeof n.params.name === "string" && n.params.name ? n.params.name : "—";
    return T.studentIdleSeller[lang]
      .replace("{days}", String(n.params.days ?? 5))
      .replace("{name}", name)
      .replace("{course}", course);
  }
  // Эфиры курса (157): за сутки, за час, «запись готова». Без ссылки у эфира за час
  // не обещаем «ссылка откроется» — тогда текст как за сутки.
  if (n.kind === "live_day" || n.kind === "live_hour" || n.kind === "live_rec") {
    const course = typeof n.params.course === "string" ? n.params.course : "";
    const live = typeof n.params.live === "string" ? n.params.live : "";
    const at = typeof n.params.at === "string" ? n.params.at : "";
    if (!course || !live || !at) return null;
    const t =
      n.kind === "live_rec"
        ? T.liveRec
        : n.kind === "live_hour" && n.params.has_link === true
          ? T.liveHour
          : T.liveDay;
    return t[lang].replace("{live}", live).replace("{course}", course).replace("{at}", at);
  }
  if (n.kind === "lesson_open") {
    const course = typeof n.params.course === "string" ? n.params.course : "";
    const lesson = typeof n.params.lesson === "string" ? n.params.lesson : "";
    return course && lesson
      ? T.lessonOpen[lang].replace("{lesson}", lesson).replace("{course}", course)
      : null;
  }
  if (n.kind === "ticket_rate" || n.kind === "ticket_overdue" || n.kind === "ticket_low_rating") {
    const no = n.params.no != null ? String(n.params.no) : "";
    if (!no) return null;
    if (n.kind === "ticket_rate") return T.ticketRate[lang].replace("{no}", no);
    if (n.kind === "ticket_overdue")
      return T.ticketOverdue[lang]
        .replace("{no}", no)
        .replace("{hours}", String(n.params.hours ?? ""));
    return T.ticketLowRating[lang]
      .replace("{no}", no)
      .replace("{rating}", String(n.params.rating ?? ""));
  }
  if (n.kind === "offer_announce" || n.kind === "offer_remind") return offerLine(n.params, lang);
  if (n.kind === "similar") {
    // Без имени {name} в базе стал {hello} — приветствие на языке покупателя (в v3 «Здравствуйте»).
    const text = typeof n.params.text === "string" ? n.params.text.trim() : "";
    return text ? text.replaceAll("{hello}", T.similarHello[lang]) : null;
  }
  if (n.kind === "winback" || n.kind === "birthday") {
    const text = typeof n.params.text === "string" ? n.params.text.trim() : "";
    return text || null;
  }
  if (n.kind === "review_ask") {
    const title = typeof n.params.title === "string" ? n.params.title : "";
    return title ? T.reviewAsk[lang].replace("{title}", title) : null;
  }
  if (n.kind === "renew_remind") {
    const title = typeof n.params.title === "string" ? n.params.title : "";
    if (!title) return null;
    return T.renewRemind[lang]
      .replace("{title}", title)
      .replace("{days}", String(n.params.days ?? ""));
  }
  if (n.kind === "pay_remind") {
    const no = n.params.order_no != null ? String(n.params.order_no) : "";
    const due =
      `${(Number(n.params.due_minor ?? 0) / 100).toFixed(2)} ${String(n.params.currency ?? "")}`.trim();
    return no ? T.payRemind[lang].replace("{no}", no).replace("{due}", due) : null;
  }
  if (n.kind === "giveaway_won") {
    const title = typeof n.params.title === "string" ? n.params.title : "";
    if (!title) return null;
    const prize = typeof n.params.prize === "string" ? n.params.prize : "";
    const won = T.giveawayWon[lang].replace("{title}", title).replace("{prize}", prize);
    const code = typeof n.params.code === "string" ? n.params.code : "";
    if (!code) return won;
    const until =
      typeof n.params.until === "string"
        ? new Date(n.params.until).toLocaleDateString(LOCALE[lang])
        : "";
    return `${won}\n${T.giveawayCode[lang]
      .replace("{code}", code)
      .replace("{percent}", String(n.params.percent ?? ""))
      .replace("{until}", until)}`;
  }
  if (n.kind === "referral_reward") {
    const code = typeof n.params.code === "string" ? n.params.code : "";
    if (!code) return null;
    return T.referralReward[lang]
      .replace("{code}", code)
      .replace("{percent}", String(n.params.percent ?? ""));
  }
  if (n.kind === "gift_sold") {
    // Проданный сертификат (111, 19.6): покупателю — код и номинал.
    const code = typeof n.params.code === "string" ? n.params.code : "";
    const face = Number(n.params.face_minor);
    const currency = typeof n.params.currency === "string" ? n.params.currency : "";
    if (!code || !(face > 0) || !currency) return null;
    const title = typeof n.params.title === "string" ? n.params.title : "";
    return T.giftSold[lang]
      .replace("{title}", title)
      .replace("{code}", code)
      .replace("{face}", `${(face / 100).toFixed(2)} ${currency}`);
  }
  if (n.kind === "certificate") {
    // Выдан сертификат об окончании курса (101, 18.1): покупателю — имя и курс.
    const holder = typeof n.params.holder === "string" ? n.params.holder.trim() : "";
    const title = typeof n.params.title === "string" ? n.params.title.trim() : "";
    if (!holder || !title) return null;
    const line = T.certificate[lang].replace("{title}", title).replace("{holder}", holder);
    // Код проверки (154): страница /cert/<код> с PDF, как в v3.
    const code = typeof n.params.code === "string" ? n.params.code : "";
    return code && shopBase ? `${line}\n${shopBase}/cert/${code}` : line;
  }
  if (n.kind === "seller_reply") {
    const text = typeof n.params.text === "string" ? n.params.text.trim() : "";
    // Номер заказа в начале (099, 16.3): с двумя заказами покупатель видит, о каком речь.
    return text ? `${T.sellerSays[lang]}${orderNo}: ${text}` : null;
  }
  if (n.kind === "order_photo") {
    // Фото упаковки (138): текст — подпись к фото, само фото добавляет runNotifications.
    const no = n.params.order_no != null ? String(n.params.order_no) : "";
    return no ? T.orderPhoto[lang].replace("{no}", no) : null;
  }
  if (n.kind === "tracking") {
    const t = trackingOf(n.params);
    return t ? trackingMessage(lang, String(n.params.order_no ?? ""), t) : null;
  }
  if (n.kind === "receipt_decided") {
    const no = n.params.order_no != null ? String(n.params.order_no) : "";
    if (n.params.accepted === true) return T.receiptAccepted[lang].replace("{no}", no);
    const reason = typeof n.params.reason === "string" ? n.params.reason : "—";
    return T.receiptRejected[lang].replace("{no}", no).replace("{reason}", reason);
  }
  if (n.kind === "club_join_kicked") {
    const title = typeof n.params.title === "string" ? n.params.title : "";
    const owner = typeof n.params.owner === "string" ? n.params.owner : "";
    const who = typeof n.params.who === "string" ? n.params.who : "";
    if (!title) return null;
    return T[n.params.kicked === true ? "clubJoinKicked" : "clubJoinNotKicked"][lang]
      .replace("{title}", title)
      .replace("{owner}", owner || "—")
      .replace("{who}", who || "—");
  }
  if (what === "handoff_returned") return T.returned[lang];
  if (what === "club_renew_reminder") {
    const ends = typeof n.params.ends_at === "string" ? new Date(n.params.ends_at) : null;
    return ends ? T.clubEnds[lang].replace("{date}", ends.toLocaleDateString(LOCALE[lang])) : null;
  }
  const card = kind ? CASE_CARDS[kind] : undefined;
  if (!card) return null;
  if (what === "case_opened" && n.params.reason === "window_closed") return T.windowClosed[lang];
  if (what === "case_opened" && n.params.reason === "notify_undelivered")
    return T.undelivered[lang];
  if (what === "case_opened" && n.params.reason === "offer_not_sent") return T.offerNotSent[lang];
  if (what === "case_opened" && n.params.reason === "funnel_broken")
    return T.funnelBroken[lang].replace("{funnel}", String(n.params.funnel ?? ""));
  if (what === "case_opened") return `${card.title[lang]}${orderNo}`;
  if (what === "case_reminder") return `${T.reminder[lang]}: ${card.title[lang]}${orderNo}`;
  if (what === "case_escalated") return `${T.escalated[lang]}: ${card.title[lang]}${orderNo}`;
  return null;
}

function message(lines: string[], lang: SellerLang, n: QueuedNotification, url: string | null) {
  const body = lines.length > 1 ? [`${T.digest[lang]}:`, ...lines.map((l) => `• ${l}`)] : lines;
  // Срочное дело: продавец может ответить покупателю прямо из чата уведомлений.
  if (
    lines.length === 1 &&
    n.audience === "seller" &&
    n.caseId &&
    /^case_(opened|reminder):/.test(n.kind)
  )
    body.push(T.replyHint[lang].replace("{case}", n.caseId));
  return n.audience === "buyer" || !url
    ? body.join("\n")
    : [...body, `${T.open[lang]}: ${url}`].join("\n");
}

export type NotifyReport = {
  sent: number;
  failed: number;
  unknown: number;
  skipped: number;
  released: number;
};

/**
 * Разослать уведомления срочности `urgency`. Сводные группируются по
 * магазину и адресату (покупателю — по каждому отдельно) в одно сообщение.
 */
/** Какая галочка закрывает это уведомление продавцу. null — галочки нет, шлём. */
export function sellerNotifyKind(
  kind: string,
): "receipts" | "questions" | "orders" | "stock" | null {
  if (kind.includes("receipt")) return "receipts";
  if (kind.includes("stock")) return "stock";
  if (kind.includes("question") || kind.includes("handoff")) return "questions";
  if (kind.includes("order")) return "orders";
  return null;
}

export async function runNotifications(
  deps: NotifyDeps,
  urgency: "now" | "digest",
): Promise<NotifyReport> {
  const now = deps.now ?? Date.now;
  const started = now();
  const budget = deps.budgetMs ?? 100_000;
  const perSend = deps.perSendMs ?? 10_000;
  const report: NotifyReport = { sent: 0, failed: 0, unknown: 0, skipped: 0, released: 0 };
  const claimed = await claimNotifications(deps.db, urgency, 200, deps.botIds);
  const groups = new Map<string, QueuedNotification[]>();
  for (const n of claimed) {
    const who = n.audience === "buyer" ? `buyer:${String(n.params.buyer_id ?? n.id)}` : n.audience;
    const key = urgency === "digest" ? `${n.botId}|${who}` : `${n.id}`;
    groups.set(key, [...(groups.get(key) ?? []), n]);
  }
  const finishAll = async (group: QueuedNotification[], outcome: SendOutcome, error?: string) => {
    for (const n of group) await finishNotification(deps.db, n.id, outcome, error);
    report[outcome === "sent" ? "sent" : outcome === "failed" ? "failed" : "unknown"] +=
      group.length;
  };
  for (const group of groups.values()) {
    const first = group[0]!;
    if (now() - started > budget - perSend) {
      // Не успели: не отправляли — возвращаем в очередь (иначе аренда истечёт
      // и tick запишет «неизвестно», хотя отправки не было).
      for (const n of group) await deps.db.call("release_notification", { p_id: n.id });
      report.released += group.length;
      continue;
    }
    if (first.audience === "seller") {
      const pref = sellerNotifyKind(first.kind);
      if (pref) {
        const allowed = (
          await deps.db.call("notify_allowed", { p_bot_id: first.botId, p_kind: pref })
        )[0]?.notify_allowed;
        if (allowed === false) {
          await finishAll(group, "failed", "notify_off");
          continue;
        }
      }
    }
    const target = await deps.resolve(first);
    if (!target) {
      await finishAll(group, "failed", "некуда отправить");
      await undelivered(deps.db, group, "no_address");
      continue;
    }
    const lines = group
      .map((n) => notificationLine(n, target.lang, deps.shopBase?.(n.botId)))
      .filter((l): l is string => l !== null);
    if (!lines.length) {
      await finishAll(group, "failed", `неизвестный вид: ${first.kind}`);
      await undelivered(deps.db, group, "no_text");
      report.skipped += group.length;
      continue;
    }
    const url = first.audience === "seller" ? deps.panelUrl(first.botId) : null;
    let outcome: SendOutcome;
    try {
      const buttons = group.length === 1 ? notificationButtons(first, target.lang) : [];
      const photoPath =
        group.length === 1 && typeof first.params.photo_path === "string"
          ? first.params.photo_path
          : "";
      const photo = photoPath && deps.imageUrl ? deps.imageUrl(first.botId, photoPath) : "";
      outcome = await target.send(
        message(lines, target.lang, first, url),
        AbortSignal.timeout(perSend),
        ...(buttons.length || photo ? [buttons] : []),
        ...(photo ? [photo] : []),
      );
    } catch {
      outcome = "unknown";
    }
    await finishAll(group, outcome, outcome === "sent" ? undefined : `отправка: ${outcome}`);
  }
  return report;
}

/**
 * Покупателю уведомление не ушло (нет канала связи или текст не собрался):
 * раньше это была тишина и для покупателя, и для продавца (разбор 16.2). Теперь
 * продавцу дело «напишите сами», одно на уведомление. Закрытое окно Instagram
 * дело уже открыло само (resolve) с тем же ключом — второго дела нет. Сбой дела —
 * в журнал, не повод ронять очередь.
 */
async function undelivered(db: V4Db, group: QueuedNotification[], why: "no_address" | "no_text") {
  for (const n of group) {
    if (n.audience !== "buyer") continue;
    const buyerId = typeof n.params.buyer_id === "string" ? n.params.buyer_id : null;
    if (!buyerId) continue;
    const opened = await openCase(db, {
      botId: n.botId,
      kind: "seller_request",
      dedupeKey: `undelivered:n${n.id}`,
      by: "notify",
      buyerId,
      ...(n.orderId ? { orderId: n.orderId } : {}),
      detail: { reason: "notify_undelivered", why, notification: n.kind },
    }).catch((e: unknown) => ({ ok: false as const, code: String(e) }));
    if (!opened.ok) console.error(`[v4:notify] дело «не ушло» не открылось: ${opened.code}`);
  }
}

/** Текст акции (144): «−20 %» или «теперь 9 900 KZT», конец по часам магазина. */
function offerLine(p: Record<string, unknown>, lang: SellerLang): string | null {
  const what = typeof p.title === "string" ? p.title.trim() : "";
  const ends = typeof p.ends_at === "string" ? new Date(p.ends_at) : null;
  if (!what || !ends || Number.isNaN(ends.getTime())) return null;
  const tz = typeof p.tz === "string" && p.tz ? p.tz : undefined;
  let until: string;
  try {
    until = ends.toLocaleString(LOCALE[lang], {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      ...(tz ? { timeZone: tz } : {}),
    });
  } catch {
    until = ends.toLocaleString(LOCALE[lang]);
  }
  const price = p.new_price_minor == null ? null : Number(p.new_price_minor);
  const currency = typeof p.currency === "string" ? p.currency : "";
  const discount =
    price != null && Number.isFinite(price)
      ? T.offerNewPrice[lang].replace(
          "{price}",
          `${price % 100 === 0 ? String(price / 100) : (price / 100).toFixed(2)} ${currency}`.trim(),
        )
      : `−${String(p.percent ?? "")} %`;
  const base = p.day === undefined ? T.offerAnnounce[lang] : T.offerRemind[lang];
  const day = p.day === "today" ? T.offerToday[lang] : T.offerTomorrow[lang];
  return base
    .replace("{what}", what)
    .replace("{discount}", discount)
    .replace("{until}", until)
    .replace("{day}", day);
}
