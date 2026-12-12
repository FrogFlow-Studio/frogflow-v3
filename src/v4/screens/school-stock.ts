import type { CardLang, ShopCard } from "../channels/card";
import { CARD_LANGS } from "../channels/card";
import { BUY } from "../channels/buyer-texts";

/**
 * Школа и склад: карточки, которые видят ученик и продавец.
 * Книгу эти функции не пишут. Себестоимость в выручку не входит.
 * «Открыть» урока — одна кнопка и для чата, и для Mini App.
 */

type L = Record<CardLang, string>;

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
const OPENS_ON: L = { ru: "откроется", kk: "ашылады", en: "opens", uz: "ochiladi" };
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
const LOW: L = {
  ru: "Заканчивается",
  kk: "Аяқталуда",
  en: "Running low",
  uz: "Tugayapti",
};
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

/**
 * Уроки ученика по курсам на его карточке (17.10): «✓» — пройден, «○» — открыт,
 * без значка — ещё закрыт, с датой открытия. Курс без доступа не показывается.
 */
export function studentLessonsText(
  courses: {
    title: string;
    lessons: { title: string; position: number; opensAt: string; open: boolean; done: boolean }[];
  }[],
  lang?: string,
): string {
  const l = langOf(lang ?? "ru");
  const out: string[] = [];
  for (const c of courses) {
    if (c.lessons.length === 0) continue;
    out.push(`«${c.title}»`);
    for (const x of c.lessons)
      out.push(
        x.done
          ? `✓ ${x.position}. ${x.title}`
          : x.open
            ? `○ ${x.position}. ${x.title}`
            : `${x.position}. ${x.title} — ${OPENS_ON[l]} ${x.opensAt.slice(0, 10)}`,
      );
  }
  return out.join("\n");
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

/**
 * Экран школы продавца: уроки по порядку. Карточку урока покупателю рисует только
 * чат (`lessonChatCard`, 17.6) — здесь её копии нет.
 */
export function schoolScreen(input: {
  lessons: { title: string; id: string; position?: number }[];
  lang?: string;
}): string {
  const l = langOf(input.lang ?? "ru");
  return [SCHOOL[l], ...input.lessons.map((x, i) => `${x.position ?? i + 1}. ${x.title}`)].join(
    "\n",
  );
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
    buttons: [{ label: BUY[l], data: `open:${input.productId}` }],
  };
}

/**
 * Покупателю о шаге выдачи (35.3, 118): номер заказа, шаг и кнопка «Заказ» на свой
 * заказ. Каждый шаг — отдельное уведомление из очереди (вид fulfill_step).
 */
export function fulfillmentStepCard(input: {
  no: number;
  step: string;
  orderId: string;
  lang?: string;
}): ShopCard {
  const l = langOf(input.lang ?? "ru");
  return {
    screen: "order",
    text: `№${input.no}\n${STEP[input.step]?.[l] ?? input.step}`,
    buttons: [{ label: ORDER[l], data: `order:${input.orderId}` }],
  };
}

export function stockLowText(left: number, lang?: string): string {
  const l = langOf(lang ?? "ru");
  return `${LOW[l]}\n${left}`;
}

export function stockLine(onHand: number, lang?: string): string {
  const l = langOf(lang ?? "ru");
  return `${STOCK[l]} ${onHand}`;
}

export function warehouseLine(moves: { reason: string }[], lang?: string): string {
  const l = langOf(lang ?? "ru");
  return moves.map((m) => MOVE[m.reason]?.[l] ?? m.reason).join("\n");
}
