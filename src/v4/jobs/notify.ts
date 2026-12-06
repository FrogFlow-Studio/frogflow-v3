import type { CaseKind, QueuedNotification, SendOutcome } from "../core/cases/cases";
import { claimNotifications, finishNotification } from "../core/cases/cases";
import type { V4Db } from "../core/db";
import { trackingMessage, trackingOf } from "../core/tracking";
import { backInStockCard, remindCard } from "../screens/school-stock";
import type { SendButton } from "./deliver";
import { CASE_CARDS, type SellerLang } from "../screens/screens";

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
  ) => Promise<SendOutcome>;
};
export type NotifyDeps = {
  db: V4Db;
  /** null — слать некуда (чат не подключён): уведомление «failed», без повтора. */
  resolve: (n: QueuedNotification) => Promise<NotifyTarget | null>;
  /** Ссылка на «Сегодня (v4)» магазина. */
  panelUrl: (botId: string) => string;
  budgetMs?: number;
  perSendMs?: number;
  now?: () => number;
  /** Только эти магазины (обслуживаемые v4); остальные остаются в очереди. */
  botIds?: readonly string[];
};

type L = Record<SellerLang, string>;
const T = {
  reminder: { ru: "Напоминание", kk: "Еске салу", en: "Reminder", uz: "Eslatma" },
  order: { ru: "Заказ", kk: "Тапсырыс", en: "Order", uz: "Buyurtma" },
  open: {
    ru: "Открыть «Сегодня»",
    kk: "«Бүгін» ашу",
    en: "Open «Today»",
    uz: "«Bugun»ni ochish",
  },
  returned: {
    ru: "Вы не ответили покупателю вовремя — диалог снова ведёт бот",
    kk: "Сатып алушыға уақытында жауап бермедіңіз — диалогты қайтадан бот жүргізеді",
    en: "You didn't reply to the buyer in time — the bot is handling the chat again",
    uz: "Xaridorga o'z vaqtida javob bermadingiz — suhbatni yana bot olib boradi",
  },
  digest: {
    ru: "Сводка за ночь",
    kk: "Түнгі қорытынды",
    en: "Overnight summary",
    uz: "Tungi xulosa",
  },
  clubEnds: {
    ru: "Ваш доступ в клуб заканчивается {date}. Чтобы продлить, напишите нам здесь.",
    kk: "Клубқа қолжетімділігіңіз {date} аяқталады. Ұзарту үшін бізге осында жазыңыз.",
    en: "Your club access ends on {date}. To renew, message us here.",
    uz: "Klubga kirishingiz {date} da tugaydi. Uzaytirish uchun bizga shu yerda yozing.",
  },
  escalated: {
    ru: "Поднято оператору",
    kk: "Операторға жіберілді",
    en: "Escalated to the operator",
    uz: "Operatorga yuborildi",
  },
  sellerSays: { ru: "Продавец", kk: "Сатушы", en: "Seller", uz: "Sotuvchi" },
  windowClosed: {
    ru: "Окно 24 часа закрыто — покупателю не написали. Напишите ему сами.",
    kk: "24 сағаттық терезе жабық — сатып алушыға жазбадық. Өзіңіз жазыңыз.",
    en: "The 24-hour window is closed — we didn't message the buyer. Write to them yourself.",
    uz: "24 soatlik oyna yopiq — xaridorga yozmadik. O'zingiz yozing.",
  },
  replyHint: {
    ru: "Ответить покупателю одной строкой: reply:{case} ваш текст",
    kk: "Сатып алушыға бір жолмен жауап беру: reply:{case} мәтініңіз",
    en: "Reply to the buyer in one line: reply:{case} your text",
    uz: "Xaridorga bir qatorda javob berish: reply:{case} matningiz",
  },
  receiptAccepted: {
    ru: "Заказ №{no}: чек принят, оплата получена. Спасибо!",
    kk: "№{no} тапсырыс: чек қабылданды, төлем алынды. Рақмет!",
    en: "Order №{no}: receipt accepted, payment received. Thank you!",
    uz: "№{no} buyurtma: chek qabul qilindi, to'lov olindi. Rahmat!",
  },
  receiptRejected: {
    ru: "Заказ №{no}: чек не принят. Причина: {reason}. Пришлите другой чек или нажмите «Человек».",
    kk: "№{no} тапсырыс: чек қабылданбады. Себебі: {reason}. Басқа чек жіберіңіз немесе «Адам» батырмасын басыңыз.",
    en: "Order №{no}: receipt not accepted. Reason: {reason}. Send another receipt or press «Person».",
    uz: "№{no} buyurtma: chek qabul qilinmadi. Sababi: {reason}. Boshqa chek yuboring yoki «Odam» tugmasini bosing.",
  },
  cartNudge: {
    ru: "🛒 Вы выбрали: {items} — на сумму {total}. Чтобы оформить заказ, нажмите «Купить» на карточке выше или напишите «каталог».",
    kk: "🛒 Сіз таңдадыңыз: {items} — сомасы {total}. Тапсырыс беру үшін жоғарыдағы карточкадағы «Сатып алу» батырмасын басыңыз немесе «каталог» деп жазыңыз.",
    en: "🛒 You picked: {items} — {total} in total. To place the order, press «Buy» on the card above or type «catalog».",
    uz: "🛒 Siz tanladingiz: {items} — jami {total}. Buyurtma berish uchun yuqoridagi kartochkada «Sotib olish» tugmasini bosing yoki «katalog» deb yozing.",
  },
  studentIdle: {
    ru: "Давно вас не было на курсе «{course}». Следующий урок ждёт: «{lesson}». Продолжим? Если что-то мешает, напишите нам здесь.",
    kk: "«{course}» курсында сізді көптен бері көрмедік. Келесі сабақ күтіп тұр: «{lesson}». Жалғастырамыз ба? Бірдеңе кедергі болса, бізге осында жазыңыз.",
    en: "We haven't seen you in «{course}» for a while. Your next lesson is waiting: «{lesson}». Shall we continue? If something is in the way, message us here.",
    uz: "«{course}» kursida sizni ancha vaqtdan beri ko'rmadik. Keyingi dars kutmoqda: «{lesson}». Davom etamizmi? Biror narsa xalaqit bersa, bizga shu yerda yozing.",
  },
  studentIdleSeller: {
    ru: "Ученик не занимается {days} дн.: {name}, курс «{course}» (напоминание ему отправлено)",
    kk: "Оқушы {days} күн оқымай жүр: {name}, «{course}» курсы (оған еске салу жіберілді)",
    en: "Student inactive for {days} days: {name}, course «{course}» (reminder sent to them)",
    uz: "O'quvchi {days} kundan beri shug'ullanmayapti: {name}, «{course}» kursi (unga eslatma yuborildi)",
  },
  lessonOpen: {
    ru: "Открылся урок «{lesson}» курса «{course}». Напишите «уроки», и бот откроет его здесь. Если будут вопросы, напишите нам.",
    kk: "«{course}» курсының «{lesson}» сабағы ашылды. «сабақтар» деп жазыңыз, бот оны осында ашады. Сұрақ болса, бізге жазыңыз.",
    en: "Lesson «{lesson}» of «{course}» is now open. Write “lessons” and the bot will open it here. If you have questions, message us.",
    uz: "«{course}» kursining «{lesson}» darsi ochildi. «darslar» deb yozing, bot uni shu yerda ochadi. Savollar bo'lsa, bizga yozing.",
  },
  payRemind: {
    ru: "Заказ №{no} ждёт оплаты: осталось {due}. Если есть вопрос или вы передумали, напишите нам здесь.",
    kk: "№{no} тапсырыс төлемді күтуде: қалғаны {due}. Сұрағыңыз болса немесе ойыңыз өзгерсе, бізге осында жазыңыз.",
    en: "Order №{no} is awaiting payment: {due} left. If you have a question or changed your mind, message us here.",
    uz: "№{no} buyurtma to'lovni kutmoqda: qolgani {due}. Savolingiz bo'lsa yoki fikringiz o'zgargan bo'lsa, bizga shu yerda yozing.",
  },
  giveawayWon: {
    ru: "🎉 Вы выиграли розыгрыш «{title}»! Приз: {prize}. Напишите нам здесь, и мы договоримся о получении.",
    kk: "🎉 Сіз «{title}» ұтыс ойынында жеңдіңіз! Жүлде: {prize}. Бізге осында жазыңыз, алу жолын келісеміз.",
    en: "🎉 You won the giveaway “{title}”! Prize: {prize}. Message us here and we'll arrange how you get it.",
    uz: "🎉 Siz «{title}» o'yinida g'olib bo'ldingiz! Sovg'a: {prize}. Bizga shu yerda yozing, olish tartibini kelishamiz.",
  },
  giveawayCode: {
    ru: "Ваш промокод: {code} — скидка {percent}% на один заказ до {until}.",
    kk: "Сіздің промокодыңыз: {code} — {until} дейін бір тапсырысқа {percent}% жеңілдік.",
    en: "Your promo code: {code} — {percent}% off one order until {until}.",
    uz: "Promokodingiz: {code} — {until} gacha bitta buyurtmaga {percent}% chegirma.",
  },
} satisfies Record<string, L>;
export const NOTIFY_TEXTS = T;

const LOCALE: L = { ru: "ru-RU", kk: "kk-KZ", en: "en-GB", uz: "uz-UZ" };

/**
 * Кнопки одиночного уведомления покупателю: «снова в наличии» — «Купить»
 * (открывает товар в чате). Раньше кнопка карточки терялась: уходил только текст.
 */
export function notificationButtons(n: QueuedNotification, lang: SellerLang): SendButton[] {
  if (n.audience !== "buyer") return [];
  if (n.kind === "waitlist_back") {
    const productId = typeof n.params.product_id === "string" ? n.params.product_id : "";
    if (!productId) return [];
    const title = typeof n.params.title === "string" ? n.params.title : "";
    return backInStockCard({ title, productId, lang }).buttons.filter((b) =>
      b.data.startsWith("open:"),
    );
  }
  return [];
}

/** Одна строка уведомления на языке адресата; null — вид неизвестен. */
export function notificationLine(n: QueuedNotification, lang: SellerLang): string | null {
  const [what, kind] = n.kind.split(":") as [string, CaseKind | undefined];
  const orderNo =
    n.params.order_no != null ? ` · ${T.order[lang]} №${String(n.params.order_no)}` : "";
  if (n.kind === "fulfill_remind") {
    const on = typeof n.params.on === "string" ? n.params.on.slice(0, 10) : "";
    return remindCard({ on, orderId: n.orderId ?? "", lang }).text;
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
  if (n.kind === "lesson_open") {
    const course = typeof n.params.course === "string" ? n.params.course : "";
    const lesson = typeof n.params.lesson === "string" ? n.params.lesson : "";
    return course && lesson
      ? T.lessonOpen[lang].replace("{lesson}", lesson).replace("{course}", course)
      : null;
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
  if (n.kind === "seller_reply") {
    const text = typeof n.params.text === "string" ? n.params.text.trim() : "";
    return text ? `${T.sellerSays[lang]}: ${text}` : null;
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
  if (what === "handoff_returned") return T.returned[lang];
  if (what === "club_renew_reminder") {
    const ends = typeof n.params.ends_at === "string" ? new Date(n.params.ends_at) : null;
    return ends ? T.clubEnds[lang].replace("{date}", ends.toLocaleDateString(LOCALE[lang])) : null;
  }
  const card = kind ? CASE_CARDS[kind] : undefined;
  if (!card) return null;
  if (what === "case_opened" && n.params.reason === "window_closed") return T.windowClosed[lang];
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
      continue;
    }
    const lines = group
      .map((n) => notificationLine(n, target.lang))
      .filter((l): l is string => l !== null);
    if (!lines.length) {
      await finishAll(group, "failed", `неизвестный вид: ${first.kind}`);
      report.skipped += group.length;
      continue;
    }
    const url = first.audience === "seller" ? deps.panelUrl(first.botId) : null;
    let outcome: SendOutcome;
    try {
      const buttons = group.length === 1 ? notificationButtons(first, target.lang) : [];
      outcome = await target.send(
        message(lines, target.lang, first, url),
        AbortSignal.timeout(perSend),
        ...(buttons.length ? [buttons] : []),
      );
    } catch {
      outcome = "unknown";
    }
    await finishAll(group, outcome, outcome === "sent" ? undefined : `отправка: ${outcome}`);
  }
  return report;
}
