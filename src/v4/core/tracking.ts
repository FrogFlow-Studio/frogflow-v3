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
export type Tracking = { number: string | null; url: string | null; carrier: TrackCarrier };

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

const CARRIER_NAME: Record<Exclude<TrackCarrier, null>, string> = {
  cdek: "СДЭК",
  kazpost: "Казпочта",
};

type Lang = "ru" | "kk" | "en" | "uz";
const WORDS: Record<Lang, { shipped: string; number: string; track: string; onSite: string }> = {
  ru: {
    shipped: "📦 Ваш заказ №{no} отправлен.",
    number: "Трек-номер",
    track: "Отследить",
    onSite: "введите номер на сайте",
  },
  kk: {
    shipped: "📦 №{no} тапсырысыңыз жөнелтілді.",
    number: "Трек-нөмір",
    track: "Бақылау",
    onSite: "нөмірді сайтта енгізіңіз",
  },
  en: {
    shipped: "📦 Your order №{no} has been shipped.",
    number: "Tracking number",
    track: "Track it",
    onSite: "enter the number on the site",
  },
  uz: {
    shipped: "📦 №{no} buyurtmangiz joʻnatildi.",
    number: "Trek-raqam",
    track: "Kuzatish",
    onSite: "raqamni saytda kiriting",
  },
};

/** Строки номера и ссылки (без «заказ отправлен») — для карточки заказа. */
export function trackingLines(lang: Lang, t: Tracking): string[] {
  const w = WORDS[lang];
  return [
    t.number ? `${w.number}: ${t.number}${t.carrier ? ` (${CARRIER_NAME[t.carrier]})` : ""}` : null,
    t.url
      ? t.carrier === "kazpost"
        ? `${w.track}: ${t.url} — ${w.onSite}.`
        : `${w.track}: ${t.url}`
      : null,
  ].filter((x): x is string => x !== null);
}

/** Сообщение покупателю на его языке. */
export function trackingMessage(lang: Lang, no: string | number, t: Tracking): string {
  return [WORDS[lang].shipped.replace("{no}", String(no)), ...trackingLines(lang, t)].join("\n");
}

/** Трек из параметров уведомления или листа заказа; мусор — null. */
export function trackingOf(raw: unknown): Tracking | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const number = typeof r.number === "string" ? normalizeTrackNumber(r.number) : null;
  const url = typeof r.url === "string" ? httpsUrl(r.url) : null;
  if (!number && !url) return null;
  const carrier = r.carrier === "cdek" || r.carrier === "kazpost" ? r.carrier : null;
  return { number, url, carrier };
}
