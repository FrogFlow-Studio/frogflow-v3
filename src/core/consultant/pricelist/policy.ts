/**
 * Правила разговора консультанта по прайсу — кодом, до модели (этап 1
 * переделки консультанта, 18.12).
 *
 * Проверочный набор BOVI (118 ходов из переписки) показал, что модель теряет
 * покупателя не от незнания, а от механики: на «Консультант» задаёт вопрос
 * вместо передачи, на 🔥 выдаёт абзац, на «Цена?» переспрашивает размер,
 * после двух своих вопросов подряд задаёт третий. Правила в промпте были —
 * длинный промпт модель держит не всегда. Здесь ход разбирается словами:
 * то, что можно решить без модели, решается здесь (просьба позвать
 * человека), а остальное — короткой пометкой «как ответить на этот ход»
 * прямо перед словами покупателя, где модель её видит.
 */
import { buySignal, customerSignedOff, priceAsked, wholesaleSignal } from "./customer-signals";

/** Слова, которыми зовут живого человека, — на четырёх языках магазина. */
const HUMAN_WORD =
  /^(?:консультант\p{L}*|менеджер\p{L}*|оператор\p{L}*|человек[аом]?|продав(?:ец|ца|цу|цом)|кеңесші\p{L}*|адам\p{L}*|сатушы\p{L}*|consultant|manager|operator|human|person|seller|agent|someone|maslahatchi\p{L}*|menejer\p{L}*|odam\p{L}*|inson\p{L}*|sotuvchi\p{L}*)$/u;

/**
 * Слова, которые могут стоять рядом в просьбе позвать человека: «позовите»,
 * «можно с», «живого», «пожалуйста», приветствие. Любое другое слово — уже
 * вопрос («консультант сказал, что есть 160?»), его решает модель.
 */
const HUMAN_FILLER = new Set(
  [
    // ru
    "позови",
    "позовите",
    "позвать",
    "дайте",
    "можно",
    "хочу",
    "хотел",
    "хотела",
    "бы",
    "нужен",
    "нужна",
    "нужно",
    "надо",
    "соедините",
    "переключите",
    "свяжите",
    "подключите",
    "пожалуйста",
    "пж",
    "плиз",
    "с",
    "со",
    "на",
    "мне",
    "меня",
    "живой",
    "живого",
    "живым",
    "живому",
    "настоящий",
    "настоящего",
    "поговорить",
    "связаться",
    "пообщаться",
    "а",
    "где",
    "есть",
    "здравствуйте",
    "добрый",
    "день",
    "вечер",
    "привет",
    "алло",
    // kk
    "шақырыңыз",
    "шақырыңызшы",
    "керек",
    "маған",
    "тірі",
    "байланыстырыңыз",
    "сөйлесу",
    "сөйлескім",
    "келеді",
    "бар",
    "ма",
    "ме",
    "ба",
    "бе",
    "сәлеметсіз",
    "сәлем",
    "өтінемін",
    "пен",
    "мен",
    "бен",
    // en
    "can",
    "could",
    "i",
    "talk",
    "speak",
    "to",
    "a",
    "an",
    "with",
    "please",
    "want",
    "need",
    "connect",
    "me",
    "get",
    "the",
    "let",
    "hi",
    "hello",
    "call",
    "real",
    "live",
    // uz
    "chaqiring",
    "kerak",
    "menga",
    "bilan",
    "gaplashmoqchiman",
    "gaplashsam",
    "boʻladimi",
    "bo‘ladimi",
    "boladimi",
    "iltimos",
    "tirik",
    "salom",
    "bormi",
  ].map((w) => w.normalize("NFC")),
);

/** Длиннее — это уже рассказ или вопрос, а не просьба позвать человека. */
const HUMAN_ASK_MAX_LEN = 60;

/**
 * Покупатель просит живого человека и больше ничего: «Консультант», «позовите
 * менеджера», «живой консультант, пожалуйста», «Кеңесші керек», «Can I talk
 * to a manager?». Вопрос с подробностями («консультант сказал, что есть 160?»)
 * и цифры — не сюда: на них отвечает модель.
 */
export function asksForHuman(text: string | undefined): boolean {
  const t = (text ?? "").normalize("NFC").trim().toLowerCase();
  if (!t || t.length > HUMAN_ASK_MAX_LEN || /\d/.test(t)) return false;
  const words = t
    .replace(/[^\p{L}‘ʻ'’\s-]/gu, " ")
    .split(/[\s-]+/u)
    .filter(Boolean);
  if (words.length === 0) return false;
  let human = false;
  for (const w of words) {
    if (HUMAN_WORD.test(w)) human = true;
    else if (!HUMAN_FILLER.has(w)) return false;
  }
  return human;
}

/** Ни буквы, ни цифры: эмодзи, «+», реакция. */
export function onlyReaction(text: string | undefined): boolean {
  const t = (text ?? "").trim();
  return Boolean(t) && !/[\p{L}\p{N}]/u.test(t);
}

export type PlanTurn = {
  /** Что за ход: от этого зависит, как отвечать. */
  intent: "human" | "signoff" | "reaction" | "price" | "buy" | "wholesale" | "other";
  /** Ответ без вопроса: покупатель попрощался или бот уже дважды спросил подряд. */
  noQuestion: boolean;
  /** Одна короткая фраза: реакция смайликом, прощание. */
  short: boolean;
};

/** Чем закончились последние ответы бота: два вопроса подряд — третий не задаём. */
function botAskedTwice(recent: { role: string; text: string }[]): boolean {
  const bot = recent.filter((t) => t.role !== "customer").slice(-2);
  return bot.length === 2 && bot.every((t) => t.text.trim().endsWith("?"));
}

/** Разбор хода словами. Без модели и без базы — чистая функция. */
export function planTurn(text: string, recent: { role: string; text: string }[] = []): PlanTurn {
  const askedTwice = botAskedTwice(recent);
  if (asksForHuman(text)) return { intent: "human", noQuestion: true, short: true };
  if (customerSignedOff(text)) return { intent: "signoff", noQuestion: true, short: true };
  if (onlyReaction(text)) return { intent: "reaction", noQuestion: askedTwice, short: true };
  const intent = wholesaleSignal(text)
    ? "wholesale"
    : buySignal(text)
      ? "buy"
      : priceAsked(text)
        ? "price"
        : "other";
  return { intent, noQuestion: askedTwice, short: false };
}

/**
 * Пометка модели «как ответить на этот ход» — перед словами покупателя. Пусто,
 * когда сказать нечего: обычный вопрос модель ведёт по промпту.
 */
export function planNote(plan: PlanTurn): string | null {
  const lines: string[] = [];
  switch (plan.intent) {
    case "signoff":
      lines.push(
        "Покупатель закончил разговор. Ответьте одной короткой фразой, без вопроса и без новых товаров.",
      );
      break;
    case "reaction":
      lines.push(
        "Покупатель ответил только смайликом или реакцией. Одна короткая тёплая фраза, без списка товаров и цен.",
      );
      break;
    case "price":
      lines.push(
        "Покупатель спросил цену. Первой фразой — цена из поиска (2–3 варианта или «от … до … ₸»), уточнение — одним вопросом после.",
      );
      break;
    case "buy":
      lines.push(
        "Покупатель хочет заказать. Не уходите в общие слова и не переспрашивайте то, что уже известно: оформляйте по правилам «КОГДА ЗВАТЬ МЕНЕДЖЕРА».",
      );
      break;
    case "wholesale":
      lines.push(
        "Это опт или покупка для дела. Не выясняйте «что и сколько» по кругу: передайте менеджеру (handoff_to_manager, wholesale).",
      );
      break;
    default:
      break;
  }
  if (plan.noQuestion && plan.intent !== "signoff" && plan.intent !== "human")
    lines.push(
      "Вы уже дважды подряд закончили ответ вопросом. Сейчас без вопроса: ответьте или покажите варианты.",
    );
  return lines.length
    ? `[Как ответить на этот ход — покупатель этого не видит: ${lines.join(" ")}]`
    : null;
}
