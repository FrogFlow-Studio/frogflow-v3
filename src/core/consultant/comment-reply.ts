import type { Locale } from "@/core/i18n/locale";

/**
 * Ответ консультанта на комментарий в Instagram (BOVI, решение Якова
 * 11.10.2026). На комментарий Instagram разрешает одно личное сообщение
 * (private reply); у BOVI правил на комментарии нет, и «Куб», «Цена на 2х и
 * семейные?» оставались без ответа. Консультант читает комментарий и подпись
 * публикации, находит товар в прайсе и отвечает ценой в это единственное
 * сообщение. Уверенности нет (нет цены, передача менеджеру, сбой) —
 * дежурное приглашение написать в Direct. Под комментарием публично ничего
 * не пишем. Понимание — у модели, код только проверяет итог.
 */
export const COMMENT_REPLY_KEY = "consultant_comment_reply";

/** Клиенты, у которых без выбора продавца ответ включён: BOVI. */
export const COMMENT_REPLY_DEFAULT_ON: readonly string[] = ["bb3ffba7-edf0-4cce-8742-ff10c9495c44"];

/** "true"/"false" — выбор продавца; без значения — по умолчанию клиента. */
export function commentReplyOn(raw: string | null | undefined, botId: string): boolean {
  if (raw === "true") return true;
  if (raw === "false") return false;
  return COMMENT_REPLY_DEFAULT_ON.includes(botId);
}

/** Дежурное приглашение, когда уверенного ответа нет. О цене не обещаем: спросить могли о другом. */
export const COMMENT_NEUTRAL: Record<Locale, string> = {
  ru: "Здравствуйте! Напишите мне здесь, что вас интересует, помогу подобрать.",
  kk: "Сәлеметсіз бе! Сізді не қызықтыратынын осында жазыңыз, таңдауға көмектесемін.",
  en: "Hello! Write here what you're interested in and I'll help you choose.",
  uz: "Assalomu alaykum! Sizni nima qiziqtirayotganini shu yerga yozing, tanlashga yordam beraman.",
};

/** Текст длиннее Instagram отклоняет (#35/#38/#53) — такой ответ не шлём, а не обрезаем. */
export const COMMENT_REPLY_MAX_CHARS = 1000;

/**
 * Пометка для модели перед комментарием. Покупатель её не видит; в историю
 * диалога идёт сам комментарий.
 */
export function commentNote(): string {
  return `[Это комментарий под публикацией в Instagram, а не сообщение в Direct. Ваш ответ уйдёт покупателю одним личным сообщением, второго не будет, пока он сам не напишет. Поэтому сразу назовите товар и цену из прайса (2–3 варианта размеров, если размер не назван) и в конце одним вопросом спросите, какой размер или цвет подобрать. Это сообщение уже приходит в Директ — «пишите в Директ» не пишите. Фото не отправляйте — в этом сообщении их не будет. Если по комментарию и подписи товар уверенно не найти, цену не называйте и хиты магазина не предлагайте. Если в комментарии нет ни вопроса, ни интереса к товару — только эмодзи, похвала, отметка друга, реклама или рассуждение не о покупке, — личное сообщение будет навязчивым: ответьте одним словом ${COMMENT_SKIP} и ничего больше. Так же ответьте ${COMMENT_SKIP}, если комментарий обращён к другому человеку (начинается с @имени, а это не магазин) или продолжает разговор покупателей между собой, а также если это насмешка, возмущение ценой или спор без вопроса к магазину («за такие деньги смешно», «пусть сами покупают за такие деньги 😂»), даже когда в нём названы товар и цена. «Почему так дорого?» и «дорого, а подешевле есть?» — это вопросы: отвечайте. Спрашивают не о цене — где магазин, как работает, есть ли доставка, — ответьте на это одной-двумя фразами по разделу «МАГАЗИН» и базе знаний, цен не называйте, а ответ начните со слов «${COMMENT_INFO}:». Не знаете точно — начинать с этих слов нельзя. Слово или название из подписи публикации («BOVI», «хочу», «цена») — это интерес: отвечайте.]`;
}

/**
 * Слово модели «не отвечать» (BOVI 28.10: на 🔥 и 👏 под рилсом ушёл прайс
 * LUXOR). Решает модель по смыслу комментария; код сверяет только её слово.
 */
export const COMMENT_SKIP = "ПРОПУСК";
/**
 * Пометка модели «ответ не о цене» (BOVI 16–23.12: на «Где находится ваш
 * магазин?» и «Адрес каякта» уходило «Подскажу по цене…»). Покупателю не уходит.
 */
export const COMMENT_INFO = "БЕЗ ЦЕНЫ";
const INFO_RE = new RegExp(`^${COMMENT_INFO}\\s*[:.—-]\\s*`, "i");
const SKIP_RE = new RegExp(`^${COMMENT_SKIP}[.!]?$`, "i");

/**
 * Вопрос не о цене: «Можно заказать в Москву?», «Где находится ваш магазин?».
 * Модель забывает пометку COMMENT_INFO (BOVI 23.12), и верный ответ терялся:
 * такому вопросу хватает ответа без цены.
 */
const ASKS_PRICE_RE =
  /цен|сто[ия]|сколько|поч[её]м|прайс|скидк|ба[ғг]а|[қк]анша|narx|qancha|price|cost|how much/i;
export function asksNotPrice(comment: string): boolean {
  return comment.includes("?") && !ASKS_PRICE_RE.test(comment);
}

/** В ответе есть сумма в тенге или рублях — значит, консультант нашёл товар и цену. */
const PRICE_RE = /\d[\d\s\u00a0.,]*\s?(₸|тг(?![а-яё])|тенге|₽|руб)/i;
const PHOTO_RE = /фото|сурет|photo|rasm/i;

export type CommentAnswerInput = {
  /** Сам комментарий покупателя. */
  comment?: string;
  reply: string;
  handoff: boolean;
  /** Модель хотела приложить фото товара — в private reply их не будет. */
  attachments: number;
  /** Ответ не уйдёт по прайсу: сверка цен не прошла или модель не ответила. */
  failed?: boolean;
};

export type CommentAnswer =
  | { kind: "price"; text: string }
  /** Ответ не о цене: адрес, часы, доставка. */
  | { kind: "info"; text: string }
  | { kind: "neutral"; text: string; why: string }
  /** Комментарий без вопроса и интереса: личное сообщение не шлём. */
  | { kind: "skip"; text: ""; why: string };

/**
 * Что уйдёт покупателю: ответ консультанта, только если в нём есть цена и он
 * самодостаточен; иначе — дежурное приглашение на языке комментария.
 */
export function pickCommentAnswer(a: CommentAnswerInput | null, locale: Locale): CommentAnswer {
  const neutral = (why: string): CommentAnswer => ({
    kind: "neutral",
    text: COMMENT_NEUTRAL[locale],
    why,
  });
  if (!a || a.failed) return neutral("консультант не ответил");
  const raw = a.reply.trim();
  const info = INFO_RE.test(raw);
  const text = raw.replace(INFO_RE, "").trim();
  if (SKIP_RE.test(text)) return { kind: "skip", text: "", why: "в комментарии нет вопроса" };
  if (a.handoff) return neutral("консультант передал бы менеджеру");
  if (!text) return neutral("пустой ответ");
  const priced = PRICE_RE.test(text);
  const other = info || (!priced && asksNotPrice(a.comment ?? ""));
  if (!other && !priced) return neutral("в ответе нет цены");
  if (text.length > COMMENT_REPLY_MAX_CHARS) return neutral("ответ длиннее 1000 знаков");
  if (a.attachments > 0 && PHOTO_RE.test(text)) return neutral("ответ ссылается на фото");
  return { kind: other ? "info" : "price", text };
}
