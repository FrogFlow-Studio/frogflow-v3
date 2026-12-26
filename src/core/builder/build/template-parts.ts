import type { Lang } from "../spec";

export type Locale = "ru" | "kk" | "en" | "uz";

export interface TemplateOptions {
  /** Язык панели владельца: бот говорит на нём и на втором языке из пары. */
  locale: Locale;
  name: string;
  /** Часовой пояс магазина вида "+05:00": по нему бот показывает время записи. */
  utcOffset: string;
}

export const PAIR: Record<Locale, Lang[]> = {
  ru: ["ru", "kk"],
  kk: ["kk", "ru"],
  uz: ["uz", "ru"],
  en: ["en", "ru"],
};

export type Four = Record<Locale, string>;
export const t = (ru: string, kk: string, en: string, uz: string): Four => ({ ru, kk, en, uz });

export const PHONE = t(
  "Ваш телефон? Нажмите кнопку или напишите номер.",
  "Телефоныңыз? Батырманы басыңыз немесе нөмірді жазыңыз.",
  "Your phone number? Press the button or type it.",
  "Telefoningiz? Tugmani bosing yoki raqamni yozing.",
);
export const NAME = t("Как вас зовут?", "Атыңыз кім?", "What is your name?", "Ismingiz nima?");
export const HUMAN = t("Написать человеку", "Адамға жазу", "Message a person", "Odamga yozish");
export const HANDOFF = {
  type: "handoff",
  text: t(
    "Напишите вопрос, вам ответит человек.",
    "Сұрағыңызды жазыңыз, сізге адам жауап береді.",
    "Type your question, a person will reply.",
    "Savolingizni yozing, sizga odam javob beradi.",
  ),
};
export const L = {
  name: t("Имя", "Аты", "Name", "Ism"),
  phone: t("Телефон", "Телефон", "Phone", "Telefon"),
  title: t("Название", "Атауы", "Title", "Nomi"),
  price: t("Цена", "Бағасы", "Price", "Narxi"),
};

/** Слово на языке панели: в строках таблиц перевода нет. */
export const pick = (o: TemplateOptions, text: Four) => text[o.locale];
