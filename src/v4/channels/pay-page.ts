import { createHmac, timingSafeEqual } from "node:crypto";
import { orderMoney, orderPayNow } from "../core/money/money";
import type { V4Db } from "../core/db";
import { CARD_LANGS, type CardLang } from "./card";
import { ONLINE_KINDS, payLabel } from "./shop-hook";
import { payLinkFor } from "./turn/order";
import type { PayLinker } from "./turn/memory";

/**
 * Одна страница оплаты на все шлюзы магазина v4 (116, разбор 12.9). В чат —
 * одна кнопка «Оплатить» на этот адрес; шлюз покупатель выбирает здесь, и
 * браузер уходит на ссылку шлюза. Адрес подписан (SESSION_SECRET): без подписи
 * заказ не открыть. Способ заказа остаётся «online», можно вернуться и выбрать другой.
 */

export function payPageToken(secret: string, botId: string, orderId: string): string {
  return createHmac("sha256", secret)
    .update(`ff-v4-pay-page\0${botId}\0${orderId}`)
    .digest("hex")
    .slice(0, 32);
}

export function verifyPayPage(
  secret: string,
  botId: string,
  orderId: string,
  token: string | null | undefined,
): boolean {
  if (!secret || !token || !/^[0-9a-f]{32}$/.test(token)) return false;
  return timingSafeEqual(Buffer.from(payPageToken(secret, botId, orderId)), Buffer.from(token));
}

export function payPageUrl(appUrl: string, secret: string, botId: string, orderId: string): string {
  return `${appUrl}/api/v4/pay/${botId}/${orderId}?t=${payPageToken(secret, botId, orderId)}`;
}

export type PayPageView =
  | {
      state: "open";
      no: number;
      dueMinor: number;
      currency: string;
      lang: CardLang;
      kinds: string[];
    }
  | { state: "gone"; lang: CardLang };

function langOf(v: unknown): CardLang {
  return typeof v === "string" && (CARD_LANGS as readonly string[]).includes(v)
    ? (v as CardLang)
    : "ru";
}

/**
 * Что показать: заказ открыт, есть долг и способ «online» — шлюзы страны заказа,
 * у которых сейчас есть ключи. Иначе «ссылка больше не действует».
 */
export async function payPageView(
  db: V4Db,
  botId: string,
  orderId: string,
  ready: (kind: string) => Promise<boolean>,
): Promise<PayPageView> {
  const row = (await db.call("pay_page", { p_bot_id: botId, p_order_id: orderId }))[0]?.pay_page as
    { kind?: unknown; language?: unknown; kinds?: unknown } | null | undefined;
  const lang = langOf(row?.language);
  if (!row || row.kind !== "online") return { state: "gone", lang };
  const status = await db.call("order_status", { p_bot_id: botId, p_order_id: orderId });
  const money = await orderMoney(db, botId, orderId);
  // Сумма сейчас (135): задаток или весь долг; «при получении» — страницы нет.
  const now = money ? await orderPayNow(db, botId, orderId) : null;
  if (status[0]?.order_status !== "open" || !money || !(now != null && now > 0))
    return { state: "gone", lang };
  const listed = Array.isArray(row.kinds)
    ? row.kinds.filter((k): k is string => typeof k === "string" && ONLINE_KINDS.includes(k))
    : [];
  const kinds: string[] = [];
  for (const k of listed) {
    try {
      if (await ready(k)) kinds.push(k);
    } catch {
      // Сбой проверки ключей — шлюз скрыт, а не показан вслепую (36.1).
    }
  }
  return {
    state: "open",
    no: money.no,
    dueMinor: now,
    currency: money.currency,
    lang,
    kinds,
  };
}

/** Покупатель выбрал шлюз: только из списка страницы; ссылка шлюза или null. */
export async function pickGateway(
  db: V4Db,
  botId: string,
  orderId: string,
  kind: string,
  linker: PayLinker,
  ready: (kind: string) => Promise<boolean>,
): Promise<string | null> {
  const view = await payPageView(db, botId, orderId, ready);
  if (view.state !== "open" || !view.kinds.includes(kind)) return null;
  return payLinkFor(db, botId, orderId, linker, kind);
}

const T: Record<
  CardLang,
  { title: string; due: string; choose: string; none: string; failed: string; gone: string }
> = {
  ru: {
    title: "Оплата заказа",
    due: "К оплате",
    choose: "Выберите, как оплатить:",
    none: "Сейчас онлайн-оплата недоступна. Вернитесь в чат магазина и нажмите «Человек».",
    failed:
      "Не получилось открыть оплату этим способом. Выберите другой или вернитесь в чат магазина.",
    gone: "Эта ссылка на оплату больше не действует. Вернитесь в чат магазина.",
  },
  kk: {
    title: "Тапсырысты төлеу",
    due: "Төлеуге",
    choose: "Қалай төлейтініңізді таңдаңыз:",
    none: "Қазір онлайн төлем қолжетімсіз. Дүкен чатына оралып, «Адам» батырмасын басыңыз.",
    failed:
      "Бұл тәсілмен төлемді ашу мүмкін болмады. Басқасын таңдаңыз немесе дүкен чатына оралыңыз.",
    gone: "Бұл төлем сілтемесі енді жарамсыз. Дүкен чатына оралыңыз.",
  },
  en: {
    title: "Order payment",
    due: "To pay",
    choose: "Choose how to pay:",
    none: "Online payment is not available right now. Go back to the shop chat and tap “Human”.",
    failed:
      "Could not open payment with this method. Choose another one or go back to the shop chat.",
    gone: "This payment link is no longer valid. Please go back to the shop chat.",
  },
  uz: {
    title: "Buyurtma to'lovi",
    due: "To'lash uchun",
    choose: "Qanday to'lashni tanlang:",
    none: "Hozir onlayn to'lov mavjud emas. Do'kon chatiga qayting va «Inson» tugmasini bosing.",
    failed:
      "Bu usul bilan to'lovni ochib bo'lmadi. Boshqasini tanlang yoki do'kon chatiga qayting.",
    gone: "Bu to'lov havolasi endi amal qilmaydi. Do'kon chatiga qayting.",
  },
};

export const PAY_PAGE_TEXTS = T;

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function page(lang: CardLang, title: string, body: string): string {
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>body{font-family:system-ui,sans-serif;max-width:420px;margin:40px auto;padding:0 16px;color:#111}h1{font-size:20px}button{display:block;width:100%;margin:10px 0;padding:14px;font-size:16px;border:1px solid #ccc;border-radius:10px;background:#fff;cursor:pointer}p.note{color:#a33}</style></head><body>${body}</body></html>`;
}

/** Страница: список шлюзов формами POST (выбор не идёт ссылкой, превью чата его не нажмёт). */
export function payPageHtml(view: PayPageView, token: string, failed = false): string {
  const t = T[view.lang];
  if (view.state === "gone") return page(view.lang, t.title, `<p>${esc(t.gone)}</p>`);
  const sum = `${(view.dueMinor / 100).toFixed(2)} ${view.currency}`;
  const head = `<h1>${esc(t.title)} №${view.no}</h1><p>${esc(t.due)}: <b>${esc(sum)}</b></p>`;
  const note = failed ? `<p class="note">${esc(t.failed)}</p>` : "";
  if (!view.kinds.length) return page(view.lang, t.title, `${head}${note}<p>${esc(t.none)}</p>`);
  const forms = view.kinds
    .map(
      (k) =>
        `<form method="post"><input type="hidden" name="t" value="${esc(token)}"><input type="hidden" name="m" value="${esc(k)}"><button type="submit">${esc(payLabel(k)[view.lang])}</button></form>`,
    )
    .join("");
  return page(view.lang, t.title, `${head}${note}<p>${esc(t.choose)}</p>${forms}`);
}

export type PayPageDeps = {
  secret: string;
  /** Магазин на v4 и не в архиве — его база, шлюзы и ссылки; иначе null (404). */
  shop: (botId: string) => Promise<{
    db: V4Db;
    linker: PayLinker;
    ready: (kind: string) => Promise<boolean>;
  } | null>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_STORE = { "cache-control": "no-store" };
const HTML = { ...NO_STORE, "content-type": "text/html; charset=utf-8" };

/** GET — страница, POST — выбранный шлюз: 303 на его ссылку или страница с ошибкой. */
export async function payPageResponse(
  request: Request,
  botId: string,
  orderId: string,
  deps: PayPageDeps,
): Promise<Response> {
  const notFound = () => new Response("not found", { status: 404, headers: NO_STORE });
  if (!UUID.test(botId) || !UUID.test(orderId)) return notFound();
  let token: string | null = new URL(request.url).searchParams.get("t");
  let kind: string | null = null;
  if (request.method === "POST") {
    const form = await request.formData().catch(() => null);
    const t = form?.get("t");
    const m = form?.get("m");
    token = typeof t === "string" ? t : null;
    kind = typeof m === "string" ? m : "";
  }
  if (!verifyPayPage(deps.secret, botId, orderId, token)) return notFound();
  const shop = await deps.shop(botId);
  if (!shop) return notFound();
  if (kind !== null) {
    const url = await pickGateway(shop.db, botId, orderId, kind, shop.linker, shop.ready);
    if (url) return new Response(null, { status: 303, headers: { ...NO_STORE, location: url } });
    const view = await payPageView(shop.db, botId, orderId, shop.ready);
    return new Response(payPageHtml(view, token!, view.state === "open"), {
      status: view.state === "open" ? 200 : 410,
      headers: HTML,
    });
  }
  const view = await payPageView(shop.db, botId, orderId, shop.ready);
  return new Response(payPageHtml(view, token!), {
    status: view.state === "open" ? 200 : 410,
    headers: HTML,
  });
}
