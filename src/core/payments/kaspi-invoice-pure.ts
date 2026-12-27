/**
 * «Счёт на Kaspi выставляю сам»: чистая часть без базы и node-зависимостей,
 * её читают и страница настроек, и бот, и сайт.
 *
 * Зачем: продавцу по закону нужен НТИН каждой позиции в фискальном чеке, и
 * перевод по реквизитам он не принимает — сам выставляет счёт в Kaspi Pay на
 * номер покупателя. Бот в этом режиме не показывает реквизиты и не просит
 * чек, а собирает номер для счёта (и, если включено, БИН и название для
 * счёт-фактуры), продавцу присылает всё, что нужно для счёта.
 *
 * Настройка — один ключ app_settings с JSON: `{"on":true,"bin":true}`.
 */
export const KASPI_INVOICE_KEY = "kaspi_invoice";

export type KaspiInvoiceSettings = {
  on: boolean;
  /** Спрашивать БИН/ИИН и название покупателя-юрлица (для ЭСФ). */
  bin: boolean;
};

export function parseKaspiInvoice(raw: string | null | undefined): KaspiInvoiceSettings {
  try {
    const p = JSON.parse(raw || "{}") as { on?: unknown; bin?: unknown };
    const on = p.on === true;
    // БИН по умолчанию спрашиваем: режим придуман для оптовых продаж, где покупают ИП и ТОО.
    return { on, bin: on && p.bin !== false };
  } catch {
    return { on: false, bin: false };
  }
}

export function serializeKaspiInvoice(s: { on: boolean; bin: boolean }): string {
  return JSON.stringify({ on: s.on === true, bin: s.bin !== false });
}

/** Kaspi принимает только тенге: заказ в другой валюте идёт обычной оплатой. */
export function kaspiInvoiceCurrency(currency: string | null | undefined): boolean {
  return (currency ?? "").toUpperCase() === "KZT";
}

/**
 * Номер для счёта Kaspi: только казахстанский мобильный, +7 7XX XXX XX XX.
 * Принимаем «8 7…», «7…», «+7…» с пробелами, скобками и дефисами. Номер
 * России (+7 9…) Kaspi счёт не выставит — такой не принимаем.
 */
export function normalizeKaspiPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  if (/[^\d\s+()\-.]/.test(raw.trim())) return null;
  let d = raw.replace(/\D/g, "");
  if (d.length === 10 && d.startsWith("7")) d = `7${d}`;
  if (d.length === 11 && d.startsWith("8")) d = `7${d.slice(1)}`;
  if (d.length !== 11 || !d.startsWith("77")) return null;
  return `+${d}`;
}

/** «+7 777 123 45 67» — для покупателя и продавца. */
export function formatKaspiPhone(phone: string): string {
  const d = phone.replace(/\D/g, "");
  if (d.length !== 11) return phone;
  return `+${d[0]} ${d.slice(1, 4)} ${d.slice(4, 7)} ${d.slice(7, 9)} ${d.slice(9)}`;
}

/** Номер на странице заказа по ссылке: видно только последние цифры. */
export function maskKaspiPhone(phone: string): string {
  const d = phone.replace(/\D/g, "");
  if (d.length < 4) return "***";
  return `+7 *** *** ${d.slice(-4, -2)} ${d.slice(-2)}`;
}

export const COMPANY_MAX = 120;

/**
 * Ответ покупателя на вопрос о БИН: «123456789012 ТОО Ромашка» — 12 цифр
 * (БИН или ИИН) и, по желанию, название. Цифры можно писать с пробелами
 * («1234 5678 9012»). null — 12 цифр подряд не нашлось.
 */
export function parseBinAnswer(raw: string): { bin: string; company: string | null } | null {
  const text = raw.trim();
  const m = /(\d[\d\s]{10,20}\d)/.exec(text);
  if (!m) return null;
  const bin = m[1]!.replace(/\s/g, "");
  if (bin.length !== 12) return null;
  const company = cleanCompany(`${text.slice(0, m.index)} ${text.slice(m.index + m[1]!.length)}`);
  return { bin, company };
}

/** БИН/ИИН отдельным полем (сайт): 12 цифр, пробелы не мешают. */
export function normalizeBin(raw: string | null | undefined): string | null {
  const d = (raw ?? "").replace(/\s/g, "");
  return /^\d{12}$/.test(d) ? d : null;
}

export function cleanCompany(raw: string | null | undefined): string | null {
  const s = (raw ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/^[\s,.;:—-]+|[\s,.;:—-]+$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return s ? s.slice(0, COMPANY_MAX) : null;
}

/** Данные для счёта по заказу: номер Kaspi и, если покупатель указал, БИН и название. */
export type OrderInvoice = {
  phone: string;
  bin: string | null;
  company: string | null;
};

export function parseOrderInvoice(raw: string | null | undefined): OrderInvoice | null {
  try {
    const p = JSON.parse(raw || "null") as Partial<Record<keyof OrderInvoice, unknown>> | null;
    if (!p || typeof p.phone !== "string") return null;
    const phone = normalizeKaspiPhone(p.phone);
    if (!phone) return null;
    return {
      phone,
      bin: typeof p.bin === "string" ? normalizeBin(p.bin) : null,
      company: typeof p.company === "string" ? cleanCompany(p.company) : null,
    };
  } catch {
    return null;
  }
}

/**
 * Список для переноса в счёт Kaspi Pay: строка на позицию — название,
 * количество, цена за штуку и НТИН (если задан у товара). Без HTML.
 */
export function invoiceItemLines(
  items: ReadonlyArray<{ name: string; qty: number; price: number; ntin: string | null }>,
  currency: string,
  money: (amount: number, currency: string) => string = (a, c) => `${a} ${c}`,
): string[] {
  return items.map(
    (i, n) =>
      `${n + 1}. ${i.name} — ${i.qty} шт × ${money(i.price, currency)}${i.ntin ? ` — НТИН ${i.ntin}` : " — НТИН не указан"}`,
  );
}
