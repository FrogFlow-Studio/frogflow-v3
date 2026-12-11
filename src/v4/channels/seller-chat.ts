import { claimInbound, sellerReply } from "../core/depth";
import type { V4Db } from "../core/db";

/**
 * Сообщение продавца боту магазина (его чат уведомлений). Продавец — не
 * покупатель: каталога и оформления ему нет. Ответ на уведомление о деле (свайп
 * «Ответить» в Telegram, как в v3) или «reply:<дело> текст» уходит покупателю по
 * делу (крон notify-now), остальное — помощнику или подсказка, как ответить.
 */

const SELLER_REPLY = /^reply:([0-9a-f-]{36})\s+([\s\S]+)$/i;
/** Номер дела в уведомлении бота — строка «reply:<дело>» (notify.ts, replyHint). */
const CASE_IN_NOTICE = /reply:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Lang = "ru" | "kk" | "en" | "uz";
type L = Record<Lang, string>;

export const SELLER_CHAT_TEXTS = {
  sent: {
    ru: "Ответ записан и уйдёт покупателю в течение минуты.",
    kk: "Жауап жазылды, сатып алушыға бір минут ішінде жетеді.",
    en: "Reply saved; it will reach the buyer within a minute.",
    uz: "Javob yozildi, xaridorga bir daqiqa ichida yetadi.",
  },
  already: {
    ru: "По этому делу ответ уже отправлен. Дальше — в панели «Сегодня».",
    kk: "Бұл іс бойынша жауап жіберілген. Әрі қарай — «Бүгін» панелінде.",
    en: "A reply for this case was already sent. Continue in the “Today” panel.",
    uz: "Bu ish bo'yicha javob allaqachon yuborilgan. Davomi — «Bugun» panelida.",
  },
  closed: {
    ru: "Это дело уже закрыто — ответ не отправлен.",
    kk: "Бұл іс жабылған — жауап жіберілмеді.",
    en: "This case is already closed — the reply was not sent.",
    uz: "Bu ish allaqachon yopilgan — javob yuborilmadi.",
  },
  hint: {
    ru: "Это чат уведомлений магазина, здесь вы — продавец. Чтобы ответить покупателю, ответьте на уведомление о его сообщении (свайп «Ответить») или напишите одной строкой: reply:<номер дела> ваш текст. Все дела — в панели «Сегодня». Проверить магазин глазами покупателя: /buyer",
    kk: "Бұл дүкеннің хабарлама чаты, мұнда сіз — сатушысыз. Сатып алушыға жауап беру үшін оның хабарламасы туралы хабарландыруға жауап беріңіз («Жауап беру» свайпы) немесе бір жолмен жазыңыз: reply:<іс нөмірі> мәтініңіз. Барлық істер — «Бүгін» панелінде. Дүкенді сатып алушы көзімен тексеру: /buyer",
    en: "This is the shop's notification chat; here you are the seller. To reply to a buyer, reply to the notification about their message (swipe “Reply”) or write one line: reply:<case number> your text. All cases are in the “Today” panel. To check the shop as a buyer: /buyer",
    uz: "Bu do'kon bildirishnomalari chati, bu yerda siz sotuvchisiz. Xaridorga javob berish uchun uning xabari haqidagi bildirishnomaga javob bering («Javob berish» svaypi) yoki bir qatorda yozing: reply:<ish raqami> matningiz. Barcha ishlar — «Bugun» panelida. Do'konni xaridor ko'zi bilan tekshirish: /buyer",
  },
  buyerOn: {
    ru: "Теперь в этом чате вы — покупатель: /start откроет магазин, заказы будут настоящими. Вернуться к продавцу: /seller",
    kk: "Енді бұл чатта сіз — сатып алушысыз: /start дүкенді ашады, тапсырыстар нағыз болады. Сатушыға оралу: /seller",
    en: "In this chat you are now a buyer: /start opens the shop, orders will be real. Back to seller: /seller",
    uz: "Endi bu chatda siz xaridorsiz: /start do'konni ochadi, buyurtmalar haqiqiy bo'ladi. Sotuvchiga qaytish: /seller",
  },
  sellerOn: {
    ru: "Вы снова продавец в этом чате. Проверить магазин глазами покупателя: /buyer",
    kk: "Бұл чатта сіз қайтадан сатушысыз. Дүкенді сатып алушы көзімен тексеру: /buyer",
    en: "You are the seller in this chat again. To check the shop as a buyer: /buyer",
    uz: "Bu chatda siz yana sotuvchisiz. Do'konni xaridor ko'zi bilan tekshirish: /buyer",
  },
} satisfies Record<string, L>;

const langOf = (v: string): Lang =>
  (["ru", "kk", "en", "uz"] as const).find((l) => l === v) ?? "ru";

/** Что ответить продавцу на его сообщение боту. */
export async function sellerChatTurn(
  db: V4Db,
  input: {
    botId: string;
    text: string | null;
    lang: string;
    by?: string;
    /**
     * Текст сообщения, на которое продавец ответил (reply_to_message). Ответ на
     * уведомление о деле — ответ покупателю по этому делу, номер перепечатывать не надо.
     */
    replyTo?: string | null;
    /**
     * ИИ-помощник продавца (assistant/run.ts): любой текст, кроме reply:, — ему.
     * null — помощник не ответил (модель на стоянке, нет доступа): подсказка, как раньше.
     */
    assistant?: (text: string) => Promise<string | null>;
  },
): Promise<string> {
  const lang = langOf(input.lang);
  const text = input.text?.trim() ?? "";
  const m = text ? SELLER_REPLY.exec(text) : null;
  const typed = m && UUID.test(m[1]!) ? { caseId: m[1]!, text: m[2]!.trim() } : null;
  const noticed = input.replyTo ? CASE_IN_NOTICE.exec(input.replyTo)?.[1] : undefined;
  const target =
    typed ??
    (noticed && text && !text.toLowerCase().startsWith("reply:")
      ? { caseId: noticed, text }
      : null);
  if (!target) {
    if (text && !text.toLowerCase().startsWith("reply:") && input.assistant) {
      const said = await input.assistant(text);
      if (said) return said;
    }
    return SELLER_CHAT_TEXTS.hint[lang];
  }
  const wrote = await sellerReply(db, {
    botId: input.botId,
    caseId: target.caseId,
    text: target.text,
    by: input.by ?? "telegram",
  });
  if (!wrote.ok) return SELLER_CHAT_TEXTS.closed[lang];
  return wrote.value ? SELLER_CHAT_TEXTS.sent[lang] : SELLER_CHAT_TEXTS.already[lang];
}

/**
 * Один апдейт Telegram — один ход продавца (разбор 06.12, 4.11): повтор того же
 * update_id не даёт второй подсказки и второго вызова помощника. Упал ход — отметка
 * снимается, Telegram повторит.
 */
export async function sellerOnce<T>(
  db: V4Db,
  botId: string,
  updateId: string,
  run: () => Promise<T>,
): Promise<{ ran: true; value: T } | { ran: false }> {
  const claimed = await claimInbound(db, {
    botId,
    channel: "seller:telegram",
    externalId: updateId,
  });
  if (!claimed) return { ran: false };
  try {
    return { ran: true, value: await run() };
  } catch (e) {
    await db.call("release_inbound", {
      p_bot_id: botId,
      p_channel: "seller:telegram",
      p_external_id: updateId,
    });
    throw e;
  }
}
