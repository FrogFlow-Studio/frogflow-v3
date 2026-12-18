import type { Locale } from "@/core/i18n/locale";
import { botUrl, type ShopLinks } from "@/core/storefront/share-links";
import type { DmButton } from "../api.server";
import type { ZernioPlatform } from "../platform";
import { PROOF_LOCK_COPY } from "./proof-lock-copy";

/**
 * «После чека скрывать каталог и корзину» (настройка proof_lock в «Что
 * доступно в переписке», по умолчанию выключена). Покупатель прислал чек —
 * пока продавец не подтвердил или не отклонил заказ, бот в этой переписке
 * не открывает каталог, корзину и оформление, а даёт ссылки на Telegram-бот
 * и сайт магазина, если они есть. Просьба клиентки 16.12: покупатели, не
 * дождавшись проверки, жмут кнопки, и переписку приходится разбирать заново.
 *
 * Здесь — чистая часть: какие действия закрыты, какие кнопки убрать и чем
 * заменить. Чтение заказа и ответ — в proof-lock.server.
 */
export type ProofLock = { orderId: number; no: number; links: ShopLinks };

/**
 * Команды и кнопки (голова постбэка до «:»), которые закрыты, пока чек на
 * проверке: каталог, товар, корзина, оформление, повтор заказа, квиз-подбор
 * (он ведёт в каталог). «Мои заказы», «Баллы», язык, шаги уже начатого
 * оформления и оплата открытого заказа — открыты.
 */
const LOCKED = new Set([
  "catalog",
  "CATALOG",
  "CAT",
  "PCAT",
  "PROD",
  "CBUY",
  "cart",
  "CART",
  "BUY",
  "CLEAR",
  "checkout",
  "CHECKOUT",
  "reorder",
  "REORDER",
  "quiz",
  "QUIZ",
]);

/** Команда или постбэк закрыты, пока чек на проверке. */
export function isLockedAction(command: string | null | undefined): boolean {
  if (!command) return false;
  return LOCKED.has(command.split(":")[0]!);
}

/**
 * Кнопки-ссылки на бота и сайт. Только Instagram: в WhatsApp кнопка-ссылка
 * может не открыть браузер (shop/checkout), там ссылки идут текстом.
 */
export function linkButtons(lock: ProofLock, locale: Locale, platform: ZernioPlatform): DmButton[] {
  if (platform !== "instagram") return [];
  const c = PROOF_LOCK_COPY[locale];
  const out: DmButton[] = [];
  if (lock.links.bot) out.push({ type: "url", title: c.botBtn, url: botUrl(lock.links.bot) });
  if (lock.links.store) out.push({ type: "url", title: c.storeBtn, url: lock.links.store });
  return out;
}

/**
 * Строка про ссылки под текстом: в Instagram — над кнопками, в WhatsApp и
 * для текста без кнопок — со ссылками. Ссылок нет — пусто.
 */
export function linksText(lock: ProofLock, locale: Locale, withUrls: boolean): string {
  const c = PROOF_LOCK_COPY[locale];
  const { bot, store } = lock.links;
  if (!bot && !store) return "";
  const line = bot && store ? c.linksBoth : bot ? c.linksBot : c.linksStore;
  if (!withUrls) return line;
  const urls = [bot ? botUrl(bot) : null, store].filter(Boolean).join("\n");
  return `${line.replace(/\s*👇$/u, ":")}\n${urls}`;
}

/**
 * Кнопки ответа, пока чек на проверке: закрытые действия убраны, на их место —
 * ссылки (в пределах трёх кнопок Direct). Ничего не убрали — кнопки прежние.
 */
export function lockButtons(
  buttons: DmButton[] | undefined,
  lock: ProofLock,
  locale: Locale,
  platform: ZernioPlatform,
): DmButton[] | undefined {
  if (!buttons?.length) return buttons;
  const kept = buttons.filter((b) => b.type !== "postback" || !isLockedAction(b.payload));
  if (kept.length === buttons.length) return buttons;
  const links = linkButtons(lock, locale, platform).filter(
    (l) => !kept.some((k) => k.type === "url" && k.url === l.url),
  );
  return [...kept, ...links].slice(0, 3);
}
