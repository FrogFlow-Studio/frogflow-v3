import type { Tenant } from "@/core/tenant/types";
import { storefrontOpen } from "./access";
import { storefrontBase } from "@/core/tenant/custom-domain";

/**
 * Куда вести покупателей: бот магазина — если подключён (есть токен и имя),
 * витрина — если у магазина есть адрес и каталог на витрине открыт. Один
 * расчёт для «Поделиться» (Р5), ссылок с меткой в аналитике и ссылок вместо
 * каталога в Direct после чека (channels/zernio/shop/proof-lock).
 */
export type ShopLinks = { bot: string | null; store: string | null };

export function shopLinks(t: Tenant, appUrl: string): ShopLinks {
  const username = t.settings.telegram?.username?.replace(/^@/, "").trim() || null;
  return {
    bot: t.telegramTokenEnc ? username : null,
    store: t.settings.slug && storefrontOpen(t, "catalog") ? storefrontBase(t, appUrl) : null,
  };
}

/** Ссылка на бота магазина в Telegram по имени без «@». */
export function botUrl(username: string): string {
  return `https://t.me/${username}`;
}
