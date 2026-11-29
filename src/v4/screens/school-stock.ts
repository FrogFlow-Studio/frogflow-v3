import type { CardButton, CardLang, Delivery, ShopCard } from "../channels/card";
import { CARD_LANGS, lessonCard, orderCard } from "../channels/card";

/**
 * Школа и склад: карточки, которые видят ученик и продавец.
 * Книгу эти функции не пишут. Себестоимость в выручку не входит.
 * «Открыть» урока — одна кнопка и для чата, и для Mini App.
 */

type L = Record<CardLang, string>;

const OPEN: L = { ru: "Открыть", kk: "Ашу", en: "Open", uz: "Ochish" };
const CLOSED: L = {
  ru: "Доступ закрыт",
  kk: "Қолжетімділік жабылды",
  en: "Access is closed",
  uz: "Kirish yopildi",
};
const CERT: L = { ru: "Сертификат", kk: "Сертификат", en: "Certificate", uz: "Sertifikat" };
const STUDENT: L = { ru: "Ученик", kk: "Оқушы", en: "Student", uz: "O'quvchi" };
const LESSONS: L = { ru: "Уроки", kk: "Сабақтар", en: "Lessons", uz: "Darslar" };
const UNTIL: L = { ru: "До", kk: "Дейін", en: "Until", uz: "Gacha" };
const SCHOOL: L = { ru: "Школа", kk: "Мектеп", en: "School", uz: "Maktab" };
const HOMEWORK: L = { ru: "Домашка", kk: "Үй жұмысы", en: "Homework", uz: "Uy vazifasi" };
const QUIZ: L = {
  ru: "Сбросить тест",
  kk: "Тестті қайта бастау",
  en: "Reset the quiz",
  uz: "Testni qayta boshlash",
};
const PAUSE: L = { ru: "Пауза", kk: "Кідірту", en: "Pause", uz: "Pauza" };
const EXTEND: L = { ru: "Продлить", kk: "Ұзарту", en: "Extend", uz: "Uzaytirish" };
const REMIND: L = {
  ru: "Напоминание",
  kk: "Еске салу",
  en: "Reminder",
  uz: "Eslatma",
};
const ORDER: L = { ru: "Заказ", kk: "Тапсырыс", en: "Order", uz: "Buyurtma" };
const BACK: L = {
  ru: "Снова в наличии",
  kk: "Қайта бар",
  en: "Back in stock",
  uz: "Yana bor",
};
const BUY: L = { ru: "Купить", kk: "Сатып алу", en: "Buy", uz: "Sotib olish" };
const PHOTO: L = { ru: "Фото", kk: "Сурет", en: "Photo", uz: "Foto" };
const AGREE: L = { ru: "Подходит", kk: "Сәйкес", en: "Looks right", uz: "To'g'ri" };
const REDO: L = { ru: "Переснять", kk: "Қайта түсіру", en: "Retake", uz: "Qayta" };
const LOW: L = {
  ru: "Заканчивается",
  kk: "Аяқталуда",
  en: "Running low",
  uz: "Tugayapti",
};
const STALE: L = {
  ru: "Залежалось",
  kk: "Ескіріп қалды",
  en: "Sitting too long",
  uz: "Uzoq yotibdi",
};
const REVENUE: L = { ru: "Выручка", kk: "Түсім", en: "Revenue", uz: "Tushum" };
const STOCK: L = { ru: "Остаток", kk: "Қалдық", en: "On hand", uz: "Qoldiq" };
const STEP: Record<string, L> = {
  accepted: { ru: "Принят", kk: "Қабылданды", en: "Accepted", uz: "Qabul qilindi" },
  working: { ru: "В работе", kk: "Жұмыста", en: "In progress", uz: "Ishlanmoqda" },
  ready: { ru: "Готов", kk: "Дайын", en: "Ready", uz: "Tayyor" },
  handed: { ru: "Передан", kk: "Тапсырылды", en: "Handed over", uz: "Topshirildi" },
};
const MOVE: Record<string, L> = {
  receipt: { ru: "Приход", kk: "Кіріс", en: "Receipt", uz: "Kirim" },
  writeoff: { ru: "Списание", kk: "Есептен шығару", en: "Write-off", uz: "Hisobdan chiqarish" },
  stocktake: { ru: "Инвентаризация", kk: "Түгендеу", en: "Stocktake", uz: "Inventarizatsiya" },
};

function langOf(lang: string): CardLang {
  return (CARD_LANGS as readonly string[]).includes(lang) ? (lang as CardLang) : "ru";
}

function money(minor: number, currency: string): string {
  return `${(minor / 100).toFixed(2)} ${currency}`;
}

/** Чат и Mini App открывают один и тот же урок. Второй курс не создаётся. */
export function lessonOpen(input: { title: string; lessonId: string; lang?: string }): ShopCard {
  return lessonCard(input);
}

export function accessClosedCard(lang?: string): ShopCard {
  const l = langOf(lang ?? "ru");
  return { screen: "lesson", text: CLOSED[l], buttons: [] };
}

export function certificateCard(holder: string, lang?: string): ShopCard {
  const l = langOf(lang ?? "ru");
  return { screen: "lesson", text: `${CERT[l]}\n${holder}`, buttons: [] };
}

export function studentCardText(input: {
  name: string | null;
  lessons: number;
  endsAt: string | null;
  language: string | null;
  lang?: string;
}): string {
  const l = langOf(input.lang ?? "ru");
  const until = input.endsAt ? input.endsAt.slice(0, 10) : "—";
  return [
    STUDENT[l],
    input.name ?? "—",
    `${LESSONS[l]} ${input.lessons}`,
    `${UNTIL[l]} ${until}`,
    input.language ?? l,
  ].join("\n");
}

export function schoolDeskText(lang?: string): {
  title: string;
  homework: string;
  quiz: string;
  pause: string;
  certificate: string;
  extend: string;
  student: string;
} {
  const l = langOf(lang ?? "ru");
  return {
    title: SCHOOL[l],
    homework: HOMEWORK[l],
    quiz: QUIZ[l],
    pause: PAUSE[l],
    certificate: CERT[l],
    extend: EXTEND[l],
    student: STUDENT[l],
  };
}

export function schoolScreen(input: {
  lessons: { title: string; id: string }[];
  lang?: string;
}): string {
  const l = langOf(input.lang ?? "ru");
  const lines = [SCHOOL[l]];
  for (const lesson of input.lessons) {
    const card = lessonOpen({ title: lesson.title, lessonId: lesson.id, lang: l });
    lines.push(card.text, card.buttons.map((b) => b.label).join(" · "));
  }
  return lines.join("\n");
}

export function remindCard(input: { on: string; orderId: string; lang?: string }): ShopCard {
  const l = langOf(input.lang ?? "ru");
  return {
    screen: "order",
    text: `${REMIND[l]}\n${input.on}`,
    buttons: [{ label: ORDER[l], data: `order:${input.orderId}` }],
  };
}

export function backInStockCard(input: {
  title: string;
  productId: string;
  lang?: string;
}): ShopCard {
  const l = langOf(input.lang ?? "ru");
  return {
    screen: "product",
    text: `${BACK[l]}\n${input.title}`,
    buttons: [{ label: BUY[l], data: `product:${input.productId}` }],
  };
}

export function flowerCard(input: {
  recipient: string;
  card: string;
  photo: boolean;
  lang?: string;
}): ShopCard {
  const l = langOf(input.lang ?? "ru");
  const lines = [input.recipient, input.card];
  if (input.photo) lines.push(PHOTO[l]);
  return {
    screen: "checkout",
    text: lines.join("\n"),
    buttons: [
      { label: AGREE[l], data: "flower:yes" },
      { label: REDO[l], data: "flower:no" },
    ],
  };
}

/** Первый шаг — новое сообщение, следующие — правка той же карточки. */
export function fulfillmentDelivery(input: {
  no: number;
  step: "accepted" | "working" | "ready" | "handed";
  messageId: string | null;
  lang?: string;
}): Delivery {
  const l = langOf(input.lang ?? "ru");
  const card: ShopCard = {
    screen: "order",
    text: `№${input.no}\n${STEP[input.step]?.[l] ?? input.step}`,
    buttons: [{ label: ORDER[l], data: "order" }],
  };
  if (!input.messageId) return { op: "send", card };
  return { op: "edit", messageId: input.messageId, card };
}

export function stockLowText(left: number, lang?: string): string {
  const l = langOf(lang ?? "ru");
  return `${LOW[l]}\n${left}`;
}

export function staleText(title: string, lang?: string): string {
  const l = langOf(lang ?? "ru");
  return `${STALE[l]}\n${title}`;
}

/** Выручка покупателя. Себестоимость в эту строку не входит. */
export function revenueText(amountMinor: number, currency: string, lang?: string): string {
  const l = langOf(lang ?? "ru");
  return `${REVENUE[l]}\n${money(amountMinor, currency)}`;
}

export function stockLine(onHand: number, lang?: string): string {
  const l = langOf(lang ?? "ru");
  return `${STOCK[l]} ${onHand}`;
}

export function warehouseLine(moves: { reason: string }[], lang?: string): string {
  const l = langOf(lang ?? "ru");
  return moves.map((m) => MOVE[m.reason]?.[l] ?? m.reason).join("\n");
}

/** Зона и комиссия — одна кнопка, не поле ввода. */
export function zoneButton(input: {
  id: string;
  name: L;
  feeMinor: number;
  currency: string;
  lang?: string;
}): CardButton {
  const l = langOf(input.lang ?? "ru");
  return {
    label: `${input.name[l]} · ${money(input.feeMinor, input.currency)}`,
    data: `zone:${input.id}`,
  };
}

export function partialOrderCard(input: {
  no: number;
  paidMinor: number;
  dueMinor: number;
  currency: string;
  lang?: string;
}): ShopCard {
  return orderCard({
    no: input.no,
    state: "partial",
    paidMinor: input.paidMinor,
    dueMinor: input.dueMinor,
    currency: input.currency,
    lang: input.lang,
  });
}

export const SCHOOL_OPEN = OPEN;
