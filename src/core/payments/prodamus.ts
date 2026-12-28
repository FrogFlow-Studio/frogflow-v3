import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Продамус (payform.ru): своя платёжная форма у продавца из России
 * (самозанятый, ИП, ООО) — `https://<магазин>.payform.ru`, секретный ключ из
 * кабинета («Настройки → Ключ для подписи»). Ссылка на оплату собирается без
 * запроса к Продамусу: параметры формы и подпись `signature`. Оплату
 * подтверждает только уведомление на /api/prodamus/<bot_id>: заголовок `Sign`
 * (HMAC-SHA256 по телу), статус `success`, затем сверка суммы и валюты — и та
 * же markPaidOnline, что у Robokassa и Stripe.
 *
 * Касса в рублях, а цены в тенге: продавец задаёт курс (сколько тенге за
 * 1 ₽), и заказ в тенге оплачивается суммой в рублях, округлённой вверх до
 * рубля. Курс может поменяться между ссылкой и оплатой, поэтому сумму к
 * списанию ссылка несёт в `order_id` вместе с нашей подписью
 * (`<заказ>-<копейки>-<mac>`): уведомление сверяется с ней, а подправить
 * сумму в ссылке без секретного ключа нельзя.
 *
 * Подпись Продамуса — его библиотеки Hmac: все значения строками, ключи
 * отсортированы на каждом уровне, JSON как у PHP json_encode с
 * JSON_UNESCAPED_UNICODE (кириллица как есть, «/» экранирован), HMAC-SHA256
 * секретным ключом, hex.
 */
export const PRODAMUS_KEYS = [
  "prodamus_enabled",
  "prodamus_form_url",
  "prodamus_secret_key",
  "prodamus_currency",
  "prodamus_rate",
  "prodamus_pay_hint",
  "prodamus_ru_only",
  "prodamus_ru_no_manual",
  "prodamus_item_name",
] as const;

/** Валюта цен, которую пересчитывает курс: тенге. */
export const PRODAMUS_RATE_FROM = "KZT";

/** Валюты, которые принимает форма Продамуса (параметр `currency`). */
export const PRODAMUS_CURRENCIES = ["RUB", "KZT", "USD", "EUR"] as const;
export type ProdamusCurrency = (typeof PRODAMUS_CURRENCIES)[number];

export type ProdamusConfig = {
  /** https://<магазин>.payform.ru без пути и хвостового «/». */
  formUrl: string;
  secretKey: string;
  /** Валюта кассы: кнопка только у заказов в ней, иначе 1500 ₸ списались бы как 1500 ₽. */
  currency: ProdamusCurrency;
  /**
   * Сколько тенге за 1 единицу валюты кассы; у кассы в тенге (форма *.kz) —
   * сколько тенге за 1 ₽: по нему заказ в рублях выставляется в тенге. null —
   * без пересчёта.
   */
  rate: number | null;
  /**
   * Своя инструкция продавца под суммой в сообщении «Заказ оформлен» вместо
   * нашей подсказки (AATeach 06.12: «Сумму в тенге менять НЕ НУЖНО…»). Пусто —
   * наша подсказка на языке покупателя.
   */
  payHint?: string | null;
  /**
   * Кнопка «Картой РФ» только у заказов покупателей из России (страна оплаты
   * RU). AATeach 07.12: казахстанцы платят Kaspi, кнопка карт РФ им мешает.
   * Заказ без страны — кнопка как раньше.
   */
  ruOnly?: boolean;
  /**
   * У покупателей из России — только «Картой РФ», без перевода по
   * реквизитам (AATeach 07.12). Действует, только когда кнопка Продамуса
   * действительно показана.
   */
  ruNoManual?: boolean;
  /**
   * Название материала в форме вместо одного «Заказ #N» — только буквы, цифры
   * и пробелы (prodamusItemTitle). Включает оператор после проверки на живой
   * форме: «573. Новогодний фотостенд — заказ #4268» форма AATeach 06.12
   * отвергла «Ошибкой подписи».
   */
  itemName?: boolean;
};

/**
 * Позиция для формы: названия товаров без знаков препинания (только буквы,
 * цифры, пробелы; пробелы схлопнуты), до 100 знаков, и «Заказ №N». Пусто —
 * только «Заказ №N».
 */
export function prodamusItemTitle(names: readonly string[], no: number): string {
  const safe = names
    .join(" ")
    .normalize("NFC")
    .replace(/[^\p{L}\p{N} ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const cut = safe.length > 100 ? safe.slice(0, 100).trim() : safe;
  return cut ? `${cut} Заказ №${no}` : `Заказ №${no}`;
}

/** Страна оплаты России. */
const RU = "RU";

/** Показывать ли Продамус заказу из этой страны (null — страна не выбрана). */
export function prodamusShownFor(
  cfg: Pick<ProdamusConfig, "ruOnly">,
  country: string | null | undefined,
): boolean {
  if (!cfg.ruOnly) return true;
  const c = (country ?? "").trim().toUpperCase();
  return !c || c === RU;
}

/**
 * Прятать ли ручной перевод по реквизитам: продавец выбрал «России — только
 * картой РФ», заказ из России и кнопка Продамуса у него есть.
 */
export function manualHiddenFor(
  cfg: (ProdamusConfig & { ready: true }) | { ready: false },
  country: string | null | undefined,
): boolean {
  if (!cfg.ready || !cfg.ruNoManual) return false;
  return (country ?? "").trim().toUpperCase() === RU;
}

/** Адрес формы из настройки: https://*.payform.ru, *.proeducation.kz или свой домен формы. */
export function normalizeFormUrl(raw: string | undefined): string | null {
  const v = (raw ?? "").trim();
  if (!v) return null;
  try {
    const u = new URL(v.includes("://") ? v : `https://${v}`);
    if (u.protocol !== "https:" || !u.hostname.includes(".")) return null;
    return `https://${u.hostname}`;
  } catch {
    return null;
  }
}

/** Форма считает только в тенге: казахстанский домен Продамуса. */
export function tengeOnlyForm(formUrl: string): boolean {
  return new URL(formUrl).hostname.endsWith(".kz");
}

export function prodamusConfig(
  s: Record<string, string>,
  moduleOn: boolean,
): (ProdamusConfig & { ready: true }) | { ready: false } {
  const formUrl = normalizeFormUrl(s.prodamus_form_url);
  const secretKey = s.prodamus_secret_key?.trim() ?? "";
  if (!moduleOn || s.prodamus_enabled !== "true" || !formUrl || !secretKey) return { ready: false };
  const c = (s.prodamus_currency ?? "").toUpperCase();
  // Форма Продамуса для Казахстана (*.kz, например proeducation.kz) не берёт параметр
  // currency и выставляет сумму в тенге: 1148 «рублей» за заказ на 6000 ₸ ушли бы как 1148 ₸.
  const currency = tengeOnlyForm(formUrl)
    ? PRODAMUS_RATE_FROM
    : (PRODAMUS_CURRENCIES as readonly string[]).includes(c)
      ? (c as ProdamusCurrency)
      : "RUB";
  const rate = Number(String(s.prodamus_rate ?? "").replace(",", "."));
  return {
    ready: true,
    formUrl,
    secretKey,
    currency,
    rate: Number.isFinite(rate) && rate > 0 ? rate : null,
    payHint: s.prodamus_pay_hint?.trim() || null,
    ruOnly: s.prodamus_ru_only === "true",
    ruNoManual: s.prodamus_ru_no_manual === "true",
    itemName: s.prodamus_item_name === "true",
  };
}

/**
 * Сколько списать Продамусом за сумму заказа: в валюте кассы как есть, заказ
 * в тенге при заданном курсе — в валюте кассы, округлено вверх до целой.
 * Касса в тенге (форма *.kz валюту из ссылки не берёт) и заказ в рублях при
 * курсе — в тенге по курсу, вверх до тенге: покупатель из России платит
 * картой РФ, банк списывает рубли (Копилка русоведа 09.10: цена 490 ₽, а не
 * 1700 ₸ по курсу Продамуса). null — эту валюту касса не примет.
 */
export function prodamusCharge(
  cfg: ProdamusConfig,
  amount: number,
  currency: string | null | undefined,
): { amount: number; currency: ProdamusCurrency } | null {
  const c = (currency ?? "").toUpperCase();
  if (c === cfg.currency) return { amount: Math.round(amount * 100) / 100, currency: cfg.currency };
  if (c === PRODAMUS_RATE_FROM && cfg.rate)
    return { amount: Math.ceil(amount / cfg.rate - 1e-9), currency: cfg.currency };
  if (cfg.currency === PRODAMUS_RATE_FROM && c === "RUB" && cfg.rate)
    return { amount: Math.ceil(amount * cfg.rate - 1e-9), currency: cfg.currency };
  return null;
}

export function prodamusAccepts(cfg: ProdamusConfig, currency: string | null | undefined): boolean {
  return prodamusCharge(cfg, 1, currency) !== null;
}

/** Метка суммы в order_id: первые 16 hex HMAC по заказу, копейкам и валюте. */
function chargeMac(secret: string, orderId: number, minor: number, currency: string): string {
  return createHmac("sha256", secret)
    .update(`frogflow:${orderId}:${minor}:${currency}`)
    .digest("hex")
    .slice(0, 16);
}

/** order_id для формы: заказ, сумма к списанию в копейках и наша подпись. */
export function chargeRef(
  cfg: ProdamusConfig,
  orderId: number,
  charge: { amount: number; currency: string },
): string {
  const minor = Math.round(charge.amount * 100);
  return `${orderId}-${minor}-${chargeMac(cfg.secretKey, orderId, minor, charge.currency)}`;
}

/**
 * Из order_num уведомления: наш заказ и сумма, которую ему выставили. null —
 * чужой формат или подпись не сошлась (номер не наш или сумму подменили).
 */
export function parseChargeRef(
  cfg: ProdamusConfig,
  ref: unknown,
): { orderId: number; amount: number; currency: ProdamusCurrency } | null {
  const m = /^(\d+)-(\d+)-([0-9a-f]{16})$/.exec(String(ref ?? "").trim());
  if (!m) return null;
  const orderId = Number(m[1]);
  const minor = Number(m[2]);
  if (!Number.isSafeInteger(orderId) || orderId <= 0 || !Number.isSafeInteger(minor)) return null;
  const expected = Buffer.from(chargeMac(cfg.secretKey, orderId, minor, cfg.currency));
  const got = Buffer.from(m[3]!);
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) return null;
  return { orderId, amount: minor / 100, currency: cfg.currency };
}

/**
 * order_id для оплаты VIP-подписки: у заявки uuid, а не номер заказа, поэтому
 * свой формат — `vip-<uuid без дефисов>-<копейки>-<mac>`; подпись по заявке,
 * сумме и валюте, как у заказов (поправить сумму без ключа нельзя).
 */
export function vipChargeRef(
  cfg: ProdamusConfig,
  subscriptionId: string,
  charge: { amount: number; currency: string },
): string {
  const hex = subscriptionId.replace(/-/g, "").toLowerCase();
  const minor = Math.round(charge.amount * 100);
  return `vip-${hex}-${minor}-${vipMac(cfg.secretKey, hex, minor, charge.currency)}`;
}

function vipMac(secret: string, hex: string, minor: number, currency: string): string {
  return createHmac("sha256", secret)
    .update(`frogflow:vip:${hex}:${minor}:${currency}`)
    .digest("hex")
    .slice(0, 16);
}

/** Из order_num уведомления: заявка VIP и выставленная сумма; null — не наш VIP-платёж. */
export function parseVipChargeRef(
  cfg: ProdamusConfig,
  ref: unknown,
): { subscriptionId: string; amount: number; currency: ProdamusCurrency } | null {
  const m = /^vip-([0-9a-f]{32})-(\d+)-([0-9a-f]{16})$/.exec(String(ref ?? "").trim());
  if (!m) return null;
  const hex = m[1]!;
  const minor = Number(m[2]);
  if (!Number.isSafeInteger(minor)) return null;
  const expected = Buffer.from(vipMac(cfg.secretKey, hex, minor, cfg.currency));
  const got = Buffer.from(m[3]!);
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) return null;
  const subscriptionId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  return { subscriptionId, amount: minor / 100, currency: cfg.currency };
}

type Json = string | Json[] | { [k: string]: Json };

/** Значения строками, ключи по порядку на каждом уровне; null/undefined выпадают. */
function strValAndSort(v: unknown): Json {
  if (Array.isArray(v)) return v.map(strValAndSort);
  if (v !== null && typeof v === "object") {
    const out: { [k: string]: Json } = {};
    for (const k of Object.keys(v).sort()) {
      const x = (v as Record<string, unknown>)[k];
      if (x === undefined || x === null) continue;
      out[k] = strValAndSort(x);
    }
    return out;
  }
  return v === undefined || v === null ? "" : String(v);
}

const LS = new RegExp(String.fromCharCode(0x2028), "g");
const PS = new RegExp(String.fromCharCode(0x2029), "g");

/** Подпись Продамуса (см. комментарий модуля). */
export function prodamusSign(data: unknown, secret: string): string {
  const json = JSON.stringify(strValAndSort(data))
    .replace(/\//g, "\\/")
    // PHP json_encode экранирует разделители строк и при JSON_UNESCAPED_UNICODE.
    .replace(LS, "\\u2028")
    .replace(PS, "\\u2029");
  return createHmac("sha256", secret).update(json).digest("hex");
}

export function verifyProdamusSign(data: unknown, sign: string | null, secret: string): boolean {
  if (!sign) return false;
  const expected = Buffer.from(prodamusSign(data, secret));
  const got = Buffer.from(sign.trim().toLowerCase());
  return got.length === expected.length && timingSafeEqual(got, expected);
}

const FORBIDDEN_FORM_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const MAX_PHP_FORM_KEYS = 500;
const MAX_PHP_FORM_DEPTH = 10;

/**
 * Тело уведомления (form-urlencoded в стиле PHP: `products[0][name]=…`) —
 * в объект, как его видит $_POST: вложенные ключи — объекты, подряд идущие
 * номера 0..n-1 — массив. Запрещает ключи прототипа (__proto__, constructor,
 * prototype) и ограничивает глубину/размер, т.к. вызывается до проверки подписи.
 */
export function parsePhpForm(body: string): Record<string, unknown> {
  const root: Record<string, unknown> = Object.create(null);
  let count = 0;
  for (const [key, value] of new URLSearchParams(body)) {
    if (++count > MAX_PHP_FORM_KEYS) throw new Error("too many form fields");
    const m = /^([^[\]]+)((?:\[[^[\]]*\])*)$/.exec(key);
    const path = m ? [m[1]!, ...[...m[2]!.matchAll(/\[([^[\]]*)\]/g)].map((x) => x[1]!)] : [key];
    if (path.length > MAX_PHP_FORM_DEPTH) throw new Error("form nesting too deep");
    if (path.some((seg) => FORBIDDEN_FORM_KEYS.has(seg))) throw new Error("forbidden form key");
    let node = root;
    for (let i = 0; i < path.length - 1; i++) {
      let seg = path[i]!;
      if (seg === "") seg = String(Object.keys(node).length);
      const next = Object.prototype.hasOwnProperty.call(node, seg) ? node[seg] : undefined;
      if (next === null || typeof next !== "object") node[seg] = Object.create(null);
      node = node[seg] as Record<string, unknown>;
    }
    let last = path[path.length - 1]!;
    if (last === "") last = String(Object.keys(node).length);
    node[last] = value;
  }
  return listsToArrays(root) as Record<string, unknown>;
}

function listsToArrays(v: unknown): unknown {
  if (v === null || typeof v !== "object") return v;
  const o = v as Record<string, unknown>;
  const keys = Object.keys(o);
  const clean: Record<string, unknown> = Object.create(null);
  for (const k of keys) clean[k] = listsToArrays(o[k]);
  if (keys.length > 0 && keys.every((k, i) => k === String(i))) return keys.map((k) => clean[k]);
  return clean;
}

/** Строка запроса в стиле PHP http_build_query: products[0][name]=…. */
function phpQuery(data: Record<string, unknown>): string {
  const parts: string[] = [];
  const walk = (prefix: string, v: unknown) => {
    if (v === undefined || v === null) return;
    if (Array.isArray(v)) return v.forEach((x, i) => walk(`${prefix}[${i}]`, x));
    if (typeof v === "object") {
      for (const [k, x] of Object.entries(v)) walk(`${prefix}[${k}]`, x);
      return;
    }
    parts.push(`${encodeURIComponent(prefix)}=${encodeURIComponent(String(v))}`);
  };
  for (const [k, v] of Object.entries(data)) walk(k, v);
  return parts.join("&");
}

/**
 * Название позиции для ссылки: без «#», «&», «%», «+» и «?». Instagram открывает
 * ссылку из кнопки через свой переходник, и у части покупателей адрес
 * раскодируется лишний раз: «%23» становится «#», и всё после него — цена,
 * количество, валюта, подпись — уходит в «якорь» и до формы не доходит
 * (AATeach #4391, 08.12: в форме только номер заказа, «Некорректно указано
 * количество у 1 товара», сумма 0; #4361 — «Ошибка подписи»). «#» — на «№».
 */
export function prodamusLinkName(raw: string): string {
  return raw
    .replace(/#/g, "№")
    .replace(/[&%+?]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 250);
}

/** Сумма для формы: до копеек, без хвостовых нулей не обрезаем — «1500.00». */
const money = (n: number) => n.toFixed(2);

/**
 * Ссылка на форму Продамуса на сумму к списанию (уже в валюте кассы, см.
 * prodamusCharge). `order_id` — chargeRef (в уведомлении вернётся как
 * `order_num`); одна позиция «Заказ #N» на всю сумму, оплатить ссылку можно
 * один раз.
 */
export function buildProdamusLink(
  cfg: ProdamusConfig,
  p: {
    /** Сумма в валюте кассы. */
    amount: number;
    orderId: number;
    /** Свой order_id (VIP-подписка, vipChargeRef) вместо chargeRef по заказу. */
    ref?: string;
    /** Позиция в чеке Продамуса; по умолчанию — номер заказа. */
    sku?: string;
    description: string;
    notifyUrl: string;
    successUrl: string;
    returnUrl: string;
    email?: string | null;
  },
): string {
  const data: Record<string, unknown> = {
    do: "pay",
    order_id: p.ref ?? chargeRef(cfg, p.orderId, { amount: p.amount, currency: cfg.currency }),
    products: [
      {
        name: prodamusLinkName(p.description),
        price: money(p.amount),
        quantity: "1",
        sku: p.sku ?? String(p.orderId),
      },
    ],
    currency: cfg.currency.toLowerCase(),
    payments_limit: "1",
    urlNotification: p.notifyUrl,
    urlSuccess: p.successUrl,
    urlReturn: p.returnUrl,
    ...(p.email ? { customer_email: p.email } : {}),
  };
  const signature = prodamusSign(data, cfg.secretKey);
  return `${cfg.formUrl}/?${phpQuery({ ...data, signature })}`;
}

export type ProdamusOutcome = "paid" | "ignore";

/**
 * Что значит уведомление для заказа: решает ответ Продамуса — `success`
 * значит «оплата прошла» (Яков 09.10). Сумму не сверяем: `sum` Продамус шлёт
 * в валюте формы, а `currency` — валюта карты (форма в тенге, карта РФ:
 * sum=150.00, currency=rub, списано 41,98 ₽), и расхождение по курсу или
 * округлению не должно держать оплаченный заказ. Наш ли это заказ, уже
 * проверила подпись order_num; что списано — видно в журнале заказа
 * (prodamusSumNote).
 */
export function prodamusOutcome(n: Record<string, unknown>): ProdamusOutcome {
  return String(n.payment_status ?? "") === "success" ? "paid" : "ignore";
}

/** Число из `n.sum` уведомления Продамуса; null — пусто или не число. */
export function prodamusPaidSum(n: Record<string, unknown>): number | null {
  const raw = String(n.sum ?? "").trim();
  if (!raw) return null;
  const sum = Number(raw.replace(",", "."));
  return Number.isFinite(sum) ? sum : null;
}

/**
 * Явная недоплата: в той же валюте, что и форма (не кросс-валютная карта РФ
 * на форме в тенге), `n.sum` обязан покрывать выставленную `charge.amount`
 * (допуск 0.01 на округление). В кросс-валютном случае требуем хотя бы sum > 0,
 * т.к. Продамус может прислать сумму в валюте карты.
 */
export function prodamusUnderpaid(
  n: Record<string, unknown>,
  charge: { amount: number; currency: string },
): boolean {
  const sum = prodamusPaidSum(n);
  if (sum === null || sum <= 0) return true;
  if (prodamusCardCurrency(n, charge.currency) !== null) return false;
  return sum < charge.amount - 0.01;
}

/** Пометка для журнала, если Продамус списал не ту сумму, что выставили: «списано 1.00 KZT»; иначе null. */
export function prodamusSumNote(
  n: Record<string, unknown>,
  charge: { amount: number; currency: string },
): string | null {
  const raw = String(n.sum ?? "").trim();
  const sum = prodamusPaidSum(n);
  if (sum !== null && Math.abs(sum - charge.amount) <= 0.005) return null;
  return `списано ${raw || "?"} ${charge.currency}`;
}

/** Валюта карты, если она не валюта формы (оплата картой РФ в форме в тенге); иначе null. */
export function prodamusCardCurrency(
  n: Record<string, unknown>,
  formCurrency: string,
): string | null {
  const c = String(n.currency ?? "")
    .trim()
    .toUpperCase();
  return c && c !== formCurrency.toUpperCase() ? c : null;
}
