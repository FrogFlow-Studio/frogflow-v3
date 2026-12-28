/**
 * Лёгкая часть правовых страниц платформы (app/landing/legal): список
 * документов, адреса и подписи для подвала и head. Тело документов сюда не
 * кладём, чтобы оно не попало в общий файл JS всех страниц.
 */
import { SUPPORTED_LOCALES, type Locale } from "@/core/i18n/locale";
import { SITE_URL } from "./config";

export const LEGAL_DOCS = ["privacy", "terms"] as const;
export type LegalDoc = (typeof LEGAL_DOCS)[number];

export type LegalMeta = { link: string; title: string; description: string };

export function isLegalDoc(v: unknown): v is LegalDoc {
  return typeof v === "string" && (LEGAL_DOCS as readonly string[]).includes(v);
}

/** Адрес документа на языке: русский — без параметра, как у главной. */
export function legalUrl(doc: LegalDoc, locale: Locale): string {
  const base = `${SITE_URL}/legal/${doc}`;
  return locale === "ru" ? base : `${base}?lang=${locale}`;
}

/** Относительный адрес страницы на языке: русский — без параметра. */
export function withLang(path: string, locale: Locale): string {
  return locale === "ru" ? path : `${path}?lang=${locale}`;
}

export function legalSitemapLocs(): string[] {
  return LEGAL_DOCS.flatMap((d) => SUPPORTED_LOCALES.map((l) => legalUrl(d, l)));
}

/** Подпись блока ссылок в подвале (для экранных дикторов). */
export const LEGAL_NAV_LABEL: Record<Locale, string> = {
  ru: "Документы",
  kk: "Құжаттар",
  en: "Legal",
  uz: "Hujjatlar",
};

export const LEGAL_META: Record<LegalDoc, Record<Locale, LegalMeta>> = {
  privacy: {
    ru: {
      link: "Конфиденциальность",
      title: "Политика конфиденциальности FrogFlow",
      description:
        "Какие данные продавцов и покупателей хранит FrogFlow, зачем, где и как их удалить.",
    },
    kk: {
      link: "Құпиялылық",
      title: "FrogFlow құпиялылық саясаты",
      description:
        "FrogFlow сатушылар мен сатып алушылардың қандай деректерін, не үшін, қайда сақтайды және оларды қалай жоюға болады.",
    },
    en: {
      link: "Privacy",
      title: "FrogFlow privacy policy",
      description:
        "What seller and customer data FrogFlow keeps, why, where it is stored and how to delete it.",
    },
    uz: {
      link: "Maxfiylik",
      title: "FrogFlow maxfiylik siyosati",
      description:
        "FrogFlow sotuvchi va xaridorlarning qaysi ma’lumotlarini, nima uchun va qayerda saqlaydi, ularni qanday o‘chirish mumkin.",
    },
  },
  terms: {
    ru: {
      link: "Условия",
      title: "Условия использования FrogFlow",
      description:
        "Условия работы платформы FrogFlow для продавцов: тарифы, оплата, ИИ-баланс, ответственность и отказ от услуги.",
    },
    kk: {
      link: "Шарттар",
      title: "FrogFlow пайдалану шарттары",
      description:
        "FrogFlow платформасының сатушыларға арналған шарттары: тарифтер, төлем, ИИ-баланс, жауапкершілік және қызметтен бас тарту.",
    },
    en: {
      link: "Terms",
      title: "FrogFlow terms of use",
      description:
        "FrogFlow platform terms for sellers: plans, payment, AI balance, responsibility and cancelling the service.",
    },
    uz: {
      link: "Shartlar",
      title: "FrogFlow’dan foydalanish shartlari",
      description:
        "FrogFlow platformasining sotuvchilar uchun shartlari: tariflar, to‘lov, II balansi, javobgarlik va xizmatdan voz kechish.",
    },
  },
};
