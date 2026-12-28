import type { TelegramApi } from "./api";
import { offeredLocales, startLocale } from "@/core/bot-look/look";
import type { Tenant } from "@/core/tenant/types";
import { SUPPORTED_LOCALES, type Locale } from "@/core/i18n/locale";

/**
 * Меню команд бота (кнопка «/» у поля ввода). Telegram показывает список на
 * языке клиента покупателя: для каждого языка — свой setMyCommands с
 * language_code, без него — список на языке магазина по умолчанию.
 * Ставится только при включении v2 для бота (core/tenant/telegram-webhook):
 * боту клиента v1 ничего не ставим.
 */
export type BotCommand = "catalog" | "cart" | "orders" | "invite" | "language" | "stop";

const DESCRIPTIONS: Record<Locale, Record<BotCommand, string>> = {
  ru: {
    catalog: "Каталог",
    cart: "Корзина",
    orders: "Мои заказы",
    invite: "Пригласить друга",
    language: "Сменить язык",
    stop: "Отписаться от рассылок",
  },
  kk: {
    catalog: "Каталог",
    cart: "Себет",
    orders: "Менің тапсырыстарым",
    invite: "Досты шақыру",
    language: "Тілді ауыстыру",
    stop: "Хабарламалардан бас тарту",
  },
  en: {
    catalog: "Catalog",
    cart: "Cart",
    orders: "My orders",
    invite: "Invite a friend",
    language: "Change language",
    stop: "Unsubscribe from mailings",
  },
  uz: {
    catalog: "Katalog",
    cart: "Savat",
    orders: "Buyurtmalarim",
    invite: "Do‘stni taklif qilish",
    language: "Tilni o‘zgartirish",
    stop: "Xabarnomalardan voz kechish",
  },
};

const GRADE_CATALOG_DESC: Record<Locale, string> = {
  ru: "Мои классы",
  kk: "Менің сыныптарым",
  en: "My grades",
  uz: "Mening sinflarim",
};

/** Бот из конструктора: команд магазина он не знает, ему нужна только «начать сначала». */
const BUILDER_START: Record<Locale, string> = {
  ru: "Начать сначала",
  kk: "Басынан бастау",
  en: "Start over",
  uz: "Boshidan boshlash",
};

/**
 * Какие команды у этого бота: /invite — только с модулем «Рефералы»,
 * /language — только когда бот предлагает несколько языков (core/bot-look); /catalog, /cart, /orders —
 * только когда клиент продаёт (`sells`, core/tenant/sells): консультанту без
 * товаров (BOVI) звать в пустой каталог незачем.
 */
export function botCommandNames(tenant: Tenant, sells = true): BotCommand[] {
  const out: BotCommand[] = !sells
    ? []
    : tenant.settings.grade_subs
      ? ["catalog", "orders"]
      : ["catalog", "cart", "orders"];
  if (tenant.modules.referral) out.push("invite");
  if (offeredLocales(tenant).length > 1) out.push("language");
  out.push("stop");
  return out;
}

export function botCommandList(
  tenant: Tenant,
  locale: Locale,
  sells = true,
): Array<{ command: string; description: string }> {
  if (tenant.settings.builder) return [{ command: "start", description: BUILDER_START[locale] }];
  return botCommandNames(tenant, sells).map((c) => ({
    command: c,
    description:
      c === "catalog" && tenant.settings.grade_subs
        ? GRADE_CATALOG_DESC[locale]
        : DESCRIPTIONS[locale][c],
  }));
}

/**
 * Отпечаток набора: крон ensure-webhook переставляет меню, когда он другой
 * (новые команды в коде, включили/выключили «Несколько языков», у консультанта
 * появились или кончились товары).
 */
export function botCommandsVersion(tenant: Tenant, sells = true): string {
  if (tenant.settings.builder) return `1:builder:${tenant.settings.default_locale ?? "ru"}`;
  const kind = tenant.settings.grade_subs ? "2:grade:" : "1:";
  return `${kind}${botCommandNames(tenant, sells).join(",")}:${startLocale(tenant)}`;
}

/** Текст сообщения → команда меню; «/catalog@shop_bot» из групп тоже. */
export function botCommandFor(text: string | null | undefined): BotCommand | null {
  const m = /^\/([a-z]+)(@\w+)?$/i.exec(text?.trim() ?? "");
  const c = m?.[1]?.toLowerCase();
  return c === "catalog" ||
    c === "cart" ||
    c === "orders" ||
    c === "invite" ||
    c === "language" ||
    c === "stop"
    ? c
    : null;
}

/** Поставить меню команд на всех языках. Любой отказ Telegram — ошибка. */
export async function syncBotCommands(
  tenant: Tenant,
  api: TelegramApi,
  sells = true,
): Promise<void> {
  const fallback = startLocale(tenant);
  const calls: Array<Record<string, unknown>> = [
    { commands: botCommandList(tenant, fallback, sells) },
    ...SUPPORTED_LOCALES.map((l) => ({
      commands: botCommandList(tenant, l, sells),
      language_code: l,
    })),
  ];
  for (const payload of calls) {
    const r = await api.call("setMyCommands", payload);
    if (!r.ok) throw new Error(`setMyCommands: ${r.description ?? "отказ Telegram"}`);
  }
}

/** Откат на v1: убрать наше меню, чтобы бот v1 не показывал чужих команд. */
export async function clearBotCommands(api: TelegramApi): Promise<void> {
  await api.call("deleteMyCommands", {});
  for (const l of SUPPORTED_LOCALES) await api.call("deleteMyCommands", { language_code: l });
}
