/**
 * Общие слова покупателя v4 (разбор 06.12, 33.1): одна фраза — одно место.
 * Раньше «Купить», «Назад», «Человек», «Оплачено», «Задаток» объявлялись в каждом
 * модуле отдельно, и переводы расходились (задаток по-казахски — «Алдын ала төлем»
 * в карточке и «Депозит» в сертификате). Проверка — phrases.test.ts.
 */
type Lang = "ru" | "kk" | "en" | "uz";
type L = Readonly<Record<Lang, string>>;

export const BUY: L = { ru: "Купить", kk: "Сатып алу", en: "Buy", uz: "Sotib olish" };
export const BACK: L = { ru: "Назад", kk: "Артқа", en: "Back", uz: "Orqaga" };
export const OPEN: L = { ru: "Открыть", kk: "Ашу", en: "Open", uz: "Ochish" };
export const HUMAN: L = { ru: "Человек", kk: "Адам", en: "Person", uz: "Odam" };
export const CATALOG: L = { ru: "Каталог", kk: "Каталог", en: "Catalog", uz: "Katalog" };
export const PAID: L = { ru: "Оплачено", kk: "Төленді", en: "Paid", uz: "To'landi" };
export const UNPAID: L = { ru: "Не оплачено", kk: "Төленбеген", en: "Unpaid", uz: "To'lanmagan" };
export const DEPOSIT: L = {
  ru: "Задаток",
  kk: "Алдын ала төлем",
  en: "Deposit",
  uz: "Oldindan to'lov",
};

/** Все общие фразы — для проверки, что их больше нигде не объявляют заново. */
export const PHRASES = { BUY, BACK, OPEN, HUMAN, CATALOG, PAID, UNPAID, DEPOSIT } as const;
