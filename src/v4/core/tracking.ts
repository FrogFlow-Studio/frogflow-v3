import { attempt, type V4Db, type V4Result } from "./db";

/**
 * Трек-номер отправки в v4 (перенос Б12 из v3, core/orders/tracking.ts, без его
 * зависимостей). Продавец отправил заказ почтой или СДЭК и вводит номер или
 * готовую ссылку https://. Ссылку строим только там, где формат однозначен:
 * СДЭК — 10 цифр, Казпочта — формат UPU (две буквы, девять цифр, «KZ»; ссылка
 * ведёт на сайт, номер вводится там). Остальное — номер без ссылки.
 *
 * «Один раз» держит база (044): тот же номер второй раз покупателю не уходит,
 * исправленный — уходит.
 */
export type TrackCarrier = "cdek" | "kazpost" | null;
/** Курьер по заказу (130, модуль courier): служба и телефон курьера. */
export const COURIER_PROVIDERS = ["yandex", "indrive", "own", "other"] as const;
export type CourierProvider = (typeof COURIER_PROVIDERS)[number];
export type Courier = { provider: CourierProvider; phone: string | null };
export type Tracking = {
  number: string | null;
  url: string | null;
  carrier: TrackCarrier;
  courier?: Courier;
};

/** Ссылка отслеживания: только https и настоящий домен. */
function httpsUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && u.hostname.includes(".") ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Номер без пробелов, в верхнем регистре: 6–30 знаков, буквы, цифры, дефис, хотя бы одна цифра. */
export function normalizeTrackNumber(raw: string | null | undefined): string | null {
  const v = (raw ?? "").replace(/\s+/g, "").toUpperCase();
  return /^[A-Z0-9-]{6,30}$/.test(v) && /\d/.test(v) ? v : null;
}

export function trackingFromText(raw: string | null | undefined): Tracking | null {
  const text = (raw ?? "").trim();
  if (!text) return null;
  const link = httpsUrl(text);
  if (link) return { number: null, url: link, carrier: null };
  const number = normalizeTrackNumber(text);
  if (!number) return null;
  if (/^\d{10}$/.test(number))
    return { number, carrier: "cdek", url: `https://www.cdek.ru/ru/tracking?order_id=${number}` };
  if (/^[A-Z]{2}\d{9}KZ$/.test(number))
    return { number, carrier: "kazpost", url: "https://post.kz/" };
  return { number, url: null, carrier: null };
}

/** Ключ «один раз»: тот же номер — тот же ключ. */
export function trackingKey(t: Tracking): string {
  return (t.number ?? t.url ?? "").slice(0, 80).replace(/[^A-Za-z0-9-]+/g, "_");
}

export type TrackOutcome = "sent" | "already";

/** Записать трек и поставить уведомление покупателю. Неверный текст — отказ bad_status. */
export async function setTracking(
  db: V4Db,
  input: { botId: string; orderId: string; text: string; by: string },
): Promise<V4Result<{ outcome: TrackOutcome; tracking: Tracking }>> {
  const tracking = trackingFromText(input.text);
  if (!tracking) return { ok: false, code: "bad_status" };
  return attempt(async () => {
    const rows = await db.call("set_tracking", {
      p_bot_id: input.botId,
      p_order_id: input.orderId,
      p_number: tracking.number,
      p_url: tracking.url,
      p_carrier: tracking.carrier,
      p_key: trackingKey(tracking),
      p_created_by: input.by,
    });
    const outcome = rows[0]?.set_tracking === "already" ? "already" : "sent";
    return { outcome, tracking };
  });
}

/** Телефон курьера: цифры, плюс, пробелы, скобки и дефисы, 5–20 знаков (как v3). */
export function cleanCourierPhone(raw: string | null | undefined): string | null {
  const v = raw?.trim() ?? "";
  return /^[+\d][\d\s()-]{4,19}$/.test(v) ? v : null;
}

/** Короткий отпечаток строки (FNV-1a): ключ «один раз» не длиннее 80 знаков. */
function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/** Ключ передачи курьеру: та же служба, ссылка и телефон — тот же ключ. */
export function courierKey(c: {
  provider: CourierProvider;
  url: string | null;
  phone: string | null;
}) {
  const phone = (c.phone ?? "").replace(/\D+/g, "");
  return `courier-${c.provider}-${phone}-${fnv(c.url ?? "")}`.slice(0, 80);
}

/**
 * Передать заказ курьеру (130): служба обязательна, ссылка только https,
 * телефон — по формату. Неверная ссылка или телефон — отказ bad_status до
 * записи. Покупателю — сообщение в его канале, «один раз» держит база.
 */
export async function setCourier(
  db: V4Db,
  input: {
    botId: string;
    orderId: string;
    provider: CourierProvider;
    url?: string | null;
    phone?: string | null;
    by: string;
  },
): Promise<V4Result<{ outcome: TrackOutcome; tracking: Tracking }>> {
  if (!COURIER_PROVIDERS.includes(input.provider)) return { ok: false, code: "bad_status" };
  const rawUrl = input.url?.trim() ?? "";
  const url = rawUrl ? httpsUrl(rawUrl) : null;
  if (rawUrl && !url) return { ok: false, code: "bad_status" };
  const rawPhone = input.phone?.trim() ?? "";
  const phone = rawPhone ? cleanCourierPhone(rawPhone) : null;
  if (rawPhone && !phone) return { ok: false, code: "bad_status" };
  const tracking: Tracking = {
    number: null,
    url,
    carrier: null,
    courier: { provider: input.provider, phone },
  };
  return attempt(async () => {
    const rows = await db.call("set_courier", {
      p_bot_id: input.botId,
      p_order_id: input.orderId,
      p_provider: input.provider,
      p_url: url,
      p_phone: phone,
      p_key: courierKey({ provider: input.provider, url, phone }),
      p_created_by: input.by,
    });
    const outcome = rows[0]?.set_courier === "already" ? "already" : "sent";
    return { outcome, tracking };
  });
}

const CARRIER_NAME: Record<Exclude<TrackCarrier, null>, string> = {
  cdek: "СДЭК",
  kazpost: "Казпочта",
};

type Lang = "ru" | "kk" | "en" | "uz";
type Words = {
  shipped: string;
  number: string;
  track: string;
  onSite: string;
  courier: string;
  handed: string;
  phone: string;
  providers: Record<CourierProvider, string>;
};
const WORDS: Record<Lang, Words> = {
  ru: {
    shipped: "📦 Ваш заказ №{no} отправлен.",
    number: "Трек-номер",
    track: "Отследить",
    onSite: "введите номер на сайте",
    courier: "Курьер",
    handed: "🚚 Заказ №{no} передан курьеру ({provider}).",
    phone: "Телефон курьера",
    providers: {
      yandex: "Яндекс Доставка",
      indrive: "inDrive",
      own: "курьер магазина",
      other: "курьерская служба",
    },
  },
  kk: {
    shipped: "📦 №{no} тапсырысыңыз жөнелтілді.",
    number: "Трек-нөмір",
    track: "Бақылау",
    onSite: "нөмірді сайтта енгізіңіз",
    courier: "Курьер",
    handed: "🚚 №{no} тапсырыс курьерге берілді ({provider}).",
    phone: "Курьердің телефоны",
    providers: {
      yandex: "Яндекс Жеткізу",
      indrive: "inDrive",
      own: "дүкен курьері",
      other: "курьерлік қызмет",
    },
  },
  en: {
    shipped: "📦 Your order №{no} has been shipped.",
    number: "Tracking number",
    track: "Track it",
    onSite: "enter the number on the site",
    courier: "Courier",
    handed: "🚚 Order №{no} is with the courier ({provider}).",
    phone: "Courier's phone",
    providers: {
      yandex: "Yandex Delivery",
      indrive: "inDrive",
      own: "shop courier",
      other: "courier service",
    },
  },
  uz: {
    shipped: "📦 №{no} buyurtmangiz joʻnatildi.",
    number: "Trek-raqam",
    track: "Kuzatish",
    onSite: "raqamni saytda kiriting",
    courier: "Kuryer",
    handed: "🚚 №{no} buyurtma kuryerga topshirildi ({provider}).",
    phone: "Kuryer telefoni",
    providers: {
      yandex: "Yandex Yetkazib berish",
      indrive: "inDrive",
      own: "do'kon kuryeri",
      other: "kuryerlik xizmati",
    },
  },
};

/** Название службы на языке читателя (лист заказа продавца, карточка покупателя). */
export function courierName(lang: Lang, provider: CourierProvider): string {
  return WORDS[lang].providers[provider];
}

/** Строки номера и ссылки (без «заказ отправлен») — для карточки заказа. */
export function trackingLines(lang: Lang, t: Tracking): string[] {
  const w = WORDS[lang];
  return [
    t.courier ? `${w.courier}: ${w.providers[t.courier.provider]}` : null,
    t.number ? `${w.number}: ${t.number}${t.carrier ? ` (${CARRIER_NAME[t.carrier]})` : ""}` : null,
    t.url
      ? t.carrier === "kazpost"
        ? `${w.track}: ${t.url} — ${w.onSite}.`
        : `${w.track}: ${t.url}`
      : null,
    t.courier?.phone ? `${w.phone}: ${t.courier.phone}` : null,
  ].filter((x): x is string => x !== null);
}

/** Сообщение покупателю на его языке. */
export function trackingMessage(lang: Lang, no: string | number, t: Tracking): string {
  const w = WORDS[lang];
  if (t.courier) {
    // Курьер (130): служба уже в первой строке, дальше ссылка и телефон.
    const head = w.handed
      .replace("{no}", String(no))
      .replace("{provider}", w.providers[t.courier.provider]);
    return [head, ...trackingLines(lang, { ...t, courier: undefined }), ...phoneLine(w, t)].join(
      "\n",
    );
  }
  return [w.shipped.replace("{no}", String(no)), ...trackingLines(lang, t)].join("\n");
}

function phoneLine(w: Words, t: Tracking): string[] {
  return t.courier?.phone ? [`${w.phone}: ${t.courier.phone}`] : [];
}

/** Трек из параметров уведомления или листа заказа; мусор — null. */
export function trackingOf(raw: unknown): Tracking | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const number = typeof r.number === "string" ? normalizeTrackNumber(r.number) : null;
  const url = typeof r.url === "string" ? httpsUrl(r.url) : null;
  const provider = COURIER_PROVIDERS.find((p) => p === r.provider);
  if (!number && !url && !provider) return null;
  const carrier = r.carrier === "cdek" || r.carrier === "kazpost" ? r.carrier : null;
  if (!provider) return { number, url, carrier };
  const phone = typeof r.phone === "string" ? cleanCourierPhone(r.phone) : null;
  return { number, url, carrier, courier: { provider, phone } };
}

/**
 * Фото упаковки покупателю (138, этап 10.8): ключ хранилища магазина → уведомление
 * order_photo. "already" — это фото по этому заказу уже стоит в очереди или ушло.
 */
export function sendOrderPhoto(
  db: V4Db,
  input: { botId: string; orderId: string; path: string },
): Promise<V4Result<"sent" | "already">> {
  return attempt(async () => {
    const rows = await db.call("send_order_photo", {
      p_bot_id: input.botId,
      p_order_id: input.orderId,
      p_path: input.path,
    });
    return rows[0]?.send_order_photo === true ? ("sent" as const) : ("already" as const);
  });
}
