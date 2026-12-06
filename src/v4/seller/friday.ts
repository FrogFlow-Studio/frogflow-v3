import type { SendOutcome } from "../core/cases/cases";
import type { V4Db } from "../core/db";
import { laneOf } from "@/core/tenant/directory";
import type { CardLang, ShopCard } from "../channels/card";

/**
 * Пятница: сертификат, реферал, задаток, рассрочка, фото упаковки, видео,
 * шаблон ниши и текст счёта. «Оплачено» только когда книга закрыла остаток.
 * Магазин не на v4 эти записи не получает.
 */
type L = Record<CardLang, string>;
const langOf = (lang?: string): CardLang =>
  lang === "kk" || lang === "en" || lang === "uz" ? lang : "ru";

const GIFT: L = {
  ru: "Сертификат {code}: номинал {face}, остаток {left}",
  kk: "Сертификат {code}: номинал {face}, қалдық {left}",
  en: "Certificate {code}: face {face}, balance {left}",
  uz: "Sertifikat {code}: nominal {face}, qoldiq {left}",
};
const DEPOSIT: L = { ru: "Задаток", kk: "Депозит", en: "Deposit", uz: "Depozit" };
const PAID: L = { ru: "Оплачено", kk: "Төленді", en: "Paid", uz: "To'landi" };
const LEFT: L = { ru: "Остаток", kk: "Қалдық", en: "Left", uz: "Qoldiq" };
const QUIET: L = {
  ru: "Канал молчит. Починка отсюда не обещается.",
  kk: "Арна үнсіз. Жөндеу мұнда уәде етілмейді.",
  en: "The channel is quiet. This screen does not promise a repair.",
  uz: "Kanal jim. Bu yerda tuzatish va'da qilinmaydi.",
};
const PACK: L = {
  ru: "Фото упаковки",
  kk: "Қаптама фотосы",
  en: "Packing photo",
  uz: "Qadoq fotosi",
};
const VIDEO: L = { ru: "Видео", kk: "Бейне", en: "Video", uz: "Video" };
const DOC: Record<CardLang, { invoice: string; act: string }> = {
  ru: { invoice: "Счёт", act: "Акт" },
  kk: { invoice: "Шот", act: "Акт" },
  en: { invoice: "Invoice", act: "Act" },
  uz: { invoice: "Hisob", act: "Dalolatnoma" },
};

const money = (minor: number, currency: string) => `${(minor / 100).toFixed(2)} ${currency}`;

export function giftText(input: {
  code: string;
  faceMinor: number;
  balanceMinor: number;
  currency: string;
  lang?: string;
}): string {
  const l = langOf(input.lang);
  return GIFT[l]
    .replace("{code}", input.code)
    .replace("{face}", money(input.faceMinor, input.currency))
    .replace("{left}", money(input.balanceMinor, input.currency));
}

export function moneyFace(input: {
  paidMinor: number;
  totalMinor: number;
  currency: string;
  paymentRef: string | null;
  kind: "deposit" | "installment";
  /** Задаток, который назначил продавец; без него и без оплат сумму задатка не показываем. */
  depositMinor?: number | null;
  lang?: string;
}): ShopCard {
  const l = langOf(input.lang);
  const due = input.totalMinor - input.paidMinor;
  const closed = due <= 0 && input.paymentRef;
  const head = closed ? PAID[l] : input.kind === "deposit" ? DEPOSIT[l] : LEFT[l];
  // Сумма — только настоящая: оплачено или назначенный задаток. Половину итога
  // больше не выдумываем (разбор 18.5).
  const shown = input.paidMinor > 0 ? input.paidMinor : (input.depositMinor ?? null);
  const lines = [head];
  if (shown != null && shown > 0) lines.push(money(shown, input.currency));
  if (!closed) lines.push(`${LEFT[l]} ${money(Math.max(due, 0), input.currency)}`);
  if (closed) lines.push(input.paymentRef!);
  return { screen: "order", text: lines.join("\n"), buttons: [] };
}

export function channelQuietText(lang?: string): string {
  return QUIET[langOf(lang)];
}

export function packingCard(lang?: string): ShopCard {
  return { screen: "order", text: PACK[langOf(lang)], buttons: [] };
}

/** Telegram несёт кружок. Instagram и WhatsApp — обычное видео, одно сообщение. */
export function videoCard(channel: "telegram" | "instagram" | "whatsapp", lang?: string): ShopCard {
  const l = langOf(lang);
  const kind = channel === "telegram" ? "circle" : "video";
  return { screen: "catalog", text: `${VIDEO[l]}\n${kind}`, buttons: [] };
}

export function documentText(input: {
  kind: "invoice" | "act";
  amountMinor: number;
  currency: string;
  lang?: string;
}): string {
  const l = langOf(input.lang);
  return `${DOC[l][input.kind]}\n${money(input.amountMinor, input.currency)}`;
}

export const NICHES = ["courses", "study", "beauty", "3d"] as const;
const EXAMPLES: Record<(typeof NICHES)[number], string> = {
  courses: "Пример курса",
  study: "Пример учебника",
  beauty: "Пример ухода",
  "3d": "Пример модели",
};

/** Примеры шаблона покупатель не видит, пока продавец их не включил. */
export function nicheExample(
  niche: (typeof NICHES)[number],
  active: boolean,
): {
  title: string;
  visible: boolean;
} {
  return { title: EXAMPLES[niche], visible: active };
}

/** Рассылка шаблона многим спрашивает «да». Один сертификат одному — нет. */
export function needsTemplateConfirm(count: number): boolean {
  return count > 1;
}

type Gate = { ok: false; code: "not_v4" } | { ok: true };

function gate(servedBy: string | null | undefined): Gate {
  return laneOf(servedBy ?? undefined) === "v4" ? { ok: true } : { ok: false, code: "not_v4" };
}

export async function issueGift(
  db: V4Db,
  input: {
    botId: string;
    code: string;
    faceMinor: number;
    currency: string;
    buyerId: string | null;
    servedBy?: string | null;
  },
): Promise<{ ok: true; id: string | null } | { ok: false; code: "not_v4" }> {
  const g = gate(input.servedBy);
  if (!g.ok) return g;
  const id = (
    await db.call("issue_gift", {
      p_bot_id: input.botId,
      p_code: input.code,
      p_face_minor: input.faceMinor,
      p_currency: input.currency,
      p_buyer_id: input.buyerId,
    })
  )[0]?.issue_gift;
  return { ok: true, id: typeof id === "string" ? id : null };
}

export async function redeemGift(
  db: V4Db,
  input: {
    botId: string;
    code: string;
    orderId: string;
    buyerId: string;
    servedBy?: string | null;
  },
): Promise<{ ok: true; amountMinor: number } | { ok: false; code: "not_v4" }> {
  const g = gate(input.servedBy);
  if (!g.ok) return g;
  const amount = Number(
    (
      await db.call("redeem_gift", {
        p_bot_id: input.botId,
        p_code: input.code,
        p_order_id: input.orderId,
        p_buyer_id: input.buyerId,
      })
    )[0]?.redeem_gift ?? 0,
  );
  return { ok: true, amountMinor: amount };
}

export async function saveReferral(
  db: V4Db,
  input: { botId: string; friendId: string; referrerId: string; servedBy?: string | null },
): Promise<{ ok: true } | { ok: false; code: "not_v4" }> {
  const g = gate(input.servedBy);
  if (!g.ok) return g;
  await db.call("save_referral", {
    p_bot_id: input.botId,
    p_friend_id: input.friendId,
    p_referrer_id: input.referrerId,
  });
  return { ok: true };
}

export async function grantReferralBonus(
  db: V4Db,
  input: { botId: string; orderId: string; bonusMinor: number; servedBy?: string | null },
): Promise<{ ok: true; amountMinor: number } | { ok: false; code: "not_v4" }> {
  const g = gate(input.servedBy);
  if (!g.ok) return g;
  const amount = Number(
    (
      await db.call("grant_referral_bonus", {
        p_bot_id: input.botId,
        p_order_id: input.orderId,
        p_bonus_minor: input.bonusMinor,
      })
    )[0]?.grant_referral_bonus ?? 0,
  );
  return { ok: true, amountMinor: amount };
}

export async function sendPackingPhoto(
  db: V4Db,
  input: { botId: string; orderId: string; photoId: string; servedBy?: string | null },
  post: () => Promise<SendOutcome>,
): Promise<{ ok: true; sent: boolean } | { ok: false; code: "not_v4" }> {
  const g = gate(input.servedBy);
  if (!g.ok) return g;
  const claimed = (
    await db.call("claim_inbound", {
      p_bot_id: input.botId,
      p_channel: "packing",
      p_external_id: `${input.orderId}:${input.photoId}`,
    })
  )[0]?.claim_inbound;
  if (claimed !== true) return { ok: true, sent: false };
  const outcome = await post();
  return { ok: true, sent: outcome === "sent" };
}

/** Консультант без продаж пример не публикует. Пока выключен — покупатель его не видит. */
export function publishNiche(input: { sells: boolean; niche: (typeof NICHES)[number] }): {
  ok: boolean;
  title: string | null;
  visible: false;
} {
  if (!input.sells) return { ok: false, title: null, visible: false };
  return { ok: true, title: EXAMPLES[input.niche], visible: false };
}
