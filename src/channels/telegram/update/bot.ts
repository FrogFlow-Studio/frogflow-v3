// Общее для сценариев бота: контекст разговора и отправка.
import type { TenantContext } from "@/core/tenant/resolve.server";
import type { TelegramApi } from "../api";
import { mainMenu as screenMainMenu } from "../screens";
import { menuActionFor, type MenuAction, type Msg } from "../copy";
import { lookAction, startLocale, type ButtonKey } from "@/core/bot-look/look";
import { GRADE_COPY } from "../grade-subs/copy";
import { isLocale, type Locale, SUPPORTED_LOCALES } from "@/core/i18n/locale";
import { verticalDef } from "@/core/verticals/registry";
import type { Customer } from "@/core/customers/customers";

export const PAGE = 5;
export const DEFAULT_PAUSED = "Бот временно недоступен. Загляните чуть позже — мы уже разбираемся.";

export type Bot = {
  ctx: TenantContext;
  api: TelegramApi;
  chatId: number;
  customer: Customer;
  locale: Locale;
  m: Msg;
  /**
   * Продаёт ли клиент сейчас (core/tenant/sells): консультант без товаров (BOVI) —
   * нет. Тогда меню без каталога и корзины, а вопросы — консультанту.
   */
  sells: boolean;
};

export function localeOf(ctx: TenantContext, customer: Customer): Locale {
  const fromState = customer.state.locale;
  if (isLocale(fromState)) return fromState;
  return startLocale(ctx.tenant);
}

export async function send(
  b: Bot,
  text: string,
  extra: Record<string, unknown> = {},
): Promise<void> {
  await b.api.call("sendMessage", {
    chat_id: b.chatId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...extra,
  });
}

export function contactLabels(ctx: TenantContext): string[] {
  const def = verticalDef(ctx.tenant.vertical);
  return SUPPORTED_LOCALES.map((l) => def.locales[l].contactBtn);
}

/** Какую кнопку меню нажал покупатель: названную продавцом (core/bot-look) или стандартную. */
export type Pressed = MenuAction | ButtonKey;
export function pressedButton(ctx: TenantContext, text: string | undefined): Pressed | undefined {
  if (
    ctx.tenant.settings.grade_subs &&
    text &&
    Object.values(GRADE_COPY).some((c) => c.myGradesBtn === text.trim())
  ) {
    return "catalog";
  }
  return (
    lookAction(ctx.tenant.settings.bot_look?.menu, text) ?? menuActionFor(text, contactLabels(ctx))
  );
}

export function mainMenu(b: Bot) {
  return screenMainMenu(b.ctx.tenant, b.locale, b.ctx.appUrl, b.sells);
}

export async function sendMain(b: Bot, text?: string) {
  await send(b, text ?? b.m.chooseSection, { reply_markup: mainMenu(b) });
}

/** Кнопки и команды магазина: у консультанта без товаров их нет. */
export const SHOP_ACTIONS = new Set<Pressed | undefined>(["catalog", "search", "cart"]);
