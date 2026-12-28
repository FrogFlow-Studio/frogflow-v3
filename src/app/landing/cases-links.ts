/**
 * Кейсы клиентов: /cases/<клиент> на четырёх языках. Только факты, которые
 * видны на платформе: что продаёт, какие каналы и модули работают, цифры —
 * те же, что у клиента на главной (`CLIENTS`, дата `CLIENTS_AS_OF`). Новых
 * цифр здесь не заводим: обновляются вместе с главной.
 */
import { SUPPORTED_LOCALES, type Locale } from "@/core/i18n/locale";
import { CLIENTS, SITE_URL } from "./config";

export const CASE_SLUGS = ["aateach", "bovi"] as const;
export type CaseSlug = (typeof CASE_SLUGS)[number];

/** Имя клиента в `CLIENTS`: цифра и ссылка берутся оттуда. */
const CLIENT_NAME: Record<CaseSlug, string> = { aateach: "AATeach", bovi: "BOVI" };

export function isCaseSlug(v: unknown): v is CaseSlug {
  return typeof v === "string" && (CASE_SLUGS as readonly string[]).includes(v);
}

export function caseUrl(slug: CaseSlug, locale: Locale): string {
  const base = `${SITE_URL}/cases/${slug}`;
  return locale === "ru" ? base : `${base}?lang=${locale}`;
}

export function caseSitemapLocs(): string[] {
  return CASE_SLUGS.flatMap((c) => SUPPORTED_LOCALES.map((l) => caseUrl(c, l)));
}

export function caseClient(slug: CaseSlug) {
  return CLIENTS.find((c) => c.name === CLIENT_NAME[slug]);
}

/** Подпись блока ссылок на кейсы (для экранных дикторов). */
export const CASES_NAV_LABEL: Record<Locale, string> = {
  ru: "Кейсы",
  kk: "Кейстер",
  en: "Cases",
  uz: "Keyslar",
};

export type CaseMeta = { link: string; title: string; description: string };

export const CASE_META: Record<CaseSlug, Record<Locale, CaseMeta>> = {
  aateach: {
    ru: {
      link: "Кейс AATeach",
      title: "Кейс AATeach: магазин дидактики в Telegram и Instagram — FrogFlow",
      description:
        "Как AATeach продаёт материалы для педагогов через Telegram-бота и Instagram: каталог, оплата, выдача файлов без ручной работы.",
    },
    kk: {
      link: "AATeach кейсі",
      title: "AATeach кейсі: Telegram мен Instagram-дағы дидактика дүкені — FrogFlow",
      description:
        "AATeach педагогтерге арналған материалдарды Telegram-бот пен Instagram арқылы қалай сатады: каталог, төлем, файлдарды қолмен жұмыссыз беру.",
    },
    en: {
      link: "AATeach case",
      title: "AATeach case: a teaching materials shop in Telegram and Instagram",
      description:
        "How AATeach sells materials for teachers through a Telegram bot and Instagram: catalog, payment and file delivery without manual work.",
    },
    uz: {
      link: "AATeach keysi",
      title: "AATeach keysi: Telegram va Instagram’da didaktika do‘koni — FrogFlow",
      description:
        "AATeach o‘qituvchilar uchun materiallarni Telegram-bot va Instagram orqali qanday sotadi: katalog, to‘lov, fayllarni qo‘l mehnatisiz berish.",
    },
  },
  bovi: {
    ru: {
      link: "Кейс BOVI",
      title: "Кейс BOVI: ИИ-консультант в Instagram Direct — FrogFlow",
      description:
        "Как магазин домашнего текстиля BOVI отвечает покупателям в Instagram Direct с помощью ИИ-консультанта и ведёт их на сайт.",
    },
    kk: {
      link: "BOVI кейсі",
      title: "BOVI кейсі: Instagram Direct-тегі ЖИ-кеңесші — FrogFlow",
      description:
        "BOVI үй тоқыма дүкені Instagram Direct-те сатып алушыларға ЖИ-кеңесші арқылы қалай жауап береді және оларды сайтқа бағыттайды.",
    },
    en: {
      link: "BOVI case",
      title: "BOVI case: an AI consultant in Instagram Direct — FrogFlow",
      description:
        "How the home textiles shop BOVI answers buyers in Instagram Direct with an AI consultant and sends them to its website.",
    },
    uz: {
      link: "BOVI keysi",
      title: "BOVI keysi: Instagram Direct’dagi AI-maslahatchi — FrogFlow",
      description:
        "BOVI uy to‘qimachiligi do‘koni Instagram Direct’da xaridorlarga AI-maslahatchi yordamida qanday javob beradi va ularni saytga yo‘naltiradi.",
    },
  },
};
