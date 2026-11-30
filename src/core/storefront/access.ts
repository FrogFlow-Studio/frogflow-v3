import { availableModules, type ModuleKey } from "@/core/modules/registry";
import { servedByV2 } from "@/core/tenant/directory";
import type { Tenant } from "@/core/tenant/types";

/**
 * Какие части /s/<slug> открыты при каких модулях. Страницы каталога общие
 * у веб-витрины и Mini App (Mini App открывает тот же адрес внутри Telegram),
 * поэтому каталог открыт при любом из двух платных модулей; корзина с сайта —
 * только у веб-витрины, «Мои заказы» и оформление из Mini App — только у Mini
 * App, юридические страницы — модуль legal_docs (базовый, включён всем).
 * «info» — шапка магазина: нужна и каталогу, и юр. страницам (ссылки из бота).
 * «quiz» — страница подбора товара (модуль quiz) там же, где каталог.
 * «course» — страница купленного курса (модуль courses): ссылка приходит при
 * выдаче в любой канал, поэтому платная витрина для неё не нужна.
 * «giveaway» — страница итогов розыгрыша (модуль giveaways): ссылку получают
 * из бота и поста, платная витрина не нужна.
 * «order» — страница заказа по подписанной ссылке: её получает покупатель из
 * Direct, WhatsApp или с сайта при любом магазине, поэтому и шапка («info»)
 * для неё открыта без витрины и юр. страниц — иначе выдача вела бы на 404.
 */
export type StorefrontPart =
  | "info"
  | "catalog"
  | "quiz"
  | "web_handoff"
  | "web_checkout"
  | "mini_app"
  | "legal"
  | "course"
  | "giveaway"
  | "order";

export function storefrontAllows(
  modules: Partial<Record<ModuleKey, boolean>>,
  part: StorefrontPart,
): boolean {
  if (!modules.shop) return false;
  switch (part) {
    case "info":
      return (
        storefrontAllows(modules, "catalog") ||
        storefrontAllows(modules, "legal") ||
        storefrontAllows(modules, "course") ||
        storefrontAllows(modules, "giveaway") ||
        storefrontAllows(modules, "order")
      );
    case "order":
      return true;
    case "course":
      return Boolean(modules.courses);
    case "giveaway":
      return Boolean(modules.giveaways);
    case "catalog":
      return Boolean(modules.web_storefront || modules.telegram_mini_app);
    case "quiz":
      // Квиз-подбор (модуль quiz) живёт на витрине: открыт там, где открыт каталог.
      return storefrontAllows(modules, "catalog") && Boolean(modules.quiz);
    case "web_handoff":
    case "web_checkout":
      return Boolean(modules.web_storefront);
    case "mini_app":
      return Boolean(modules.telegram_mini_app);
    case "legal":
      return Boolean(modules.legal_docs);
  }
}

/**
 * Открыта ли эта часть витрины клиента. Нет клиента, он в архиве, ещё на v1
 * или без оплаченного модуля — для покупателя это одно и то же: «магазин не
 * найден» (404), а не ошибка сервера. Магазин на v4 открыт так же: Mini App
 * и ссылка — это его полки.
 */
export function storefrontOpen(
  t:
    | (Pick<Tenant, "archived" | "settings"> & { modules: Partial<Record<ModuleKey, boolean>> })
    | null,
  part: StorefrontPart,
): boolean {
  // Модуль «в разработке» не открывает витрину, даже если флаг стоит в базе.
  const served = Boolean(t && (servedByV2(t) || t.settings.served_by === "v4"));
  return Boolean(t && !t.archived && served && storefrontAllows(availableModules(t.modules), part));
}

/**
 * Продажа по пути v3 (подарочный сертификат, чек и ссылка оплаты для заказа v3).
 * Магазину на v4 закрыта: колбэк шлюза его магазина уходит в книгу v4 и
 * числовой заказ v3 там не находит — покупатель заплатил бы, а заказ остался
 * неоплаченным. Заказы магазина на v4 оформляет только v4 (placeOnV4, Mini App).
 */
export function legacySalesOpen(t: Pick<Tenant, "settings"> | null): boolean {
  return t !== null && t.settings.served_by !== "v4";
}
