import type { TenantContext } from "@/core/tenant/resolve.server";
import type { Tenant } from "@/core/tenant/types";
import { getSetting } from "@/core/settings/settings";
import { sellsNowOrShop } from "@/core/tenant/sells.server";
import { UserError } from "@/core/i18n/user-error";
import { SUPPORTED_LOCALES, type Locale } from "@/core/i18n/locale";
import { cleanBotText } from "@/core/bot-texts/registry";
import {
  cleanUrl,
  menuProblem,
  offeredLocales,
  parseBotMenu,
  startLocale,
  withPast,
  type BotMenu,
  type MenuCell,
} from "@/core/bot-look/look";
import { COPY } from "@/channels/telegram/copy";
import { defaultMenu, standardLabels } from "@/channels/telegram/screens";
import { freshSettings, standardOf } from "./bot-texts.server";

/**
 * Страница «Внешний вид бота»: языки, приветствие и кнопки нижнего меню в
 * Telegram. Хранение — bots.settings.bot_look; приветствие — то же, что на
 * странице «Тексты бота» (bots.settings.bot_texts.welcome.telegram).
 */
type Words = Partial<Record<Locale, string>>;
export type BotLookView = {
  shopName: string;
  /** Модуль «Мультиязычность»: можно предлагать несколько языков. */
  multi: boolean;
  languages: Locale[];
  start: Locale;
  /** Вопрос о языке, как его задаёт бот. */
  askLanguage: string;
  /** Обычное меню магазина на каждом языке, без правок продавца. */
  rows: Record<Locale, MenuCell[][]>;
  menu: BotMenu;
  welcome: { standard: Record<Locale, string>; custom: Words };
};

const byLocale = <T>(f: (l: Locale) => T) =>
  Object.fromEntries(SUPPORTED_LOCALES.map((l) => [l, f(l)])) as Record<Locale, T>;

export async function botLook(ctx: TenantContext): Promise<BotLookView> {
  const t = ctx.tenant;
  const shopName = (await getSetting(ctx, "shop_name")) ?? t.name;
  const sells = await sellsNowOrShop(ctx);
  const { past: _past, ...menu } = t.settings.bot_look?.menu ?? {};
  return {
    shopName,
    multi: Boolean(t.modules.multi_language),
    languages: offeredLocales(t),
    start: startLocale(t),
    askLanguage: COPY[startLocale(t)].chooseLanguage,
    rows: byLocale((l) => defaultMenu(t, l, ctx.appUrl, sells)),
    menu,
    welcome: {
      standard: standardOf("welcome", shopName, t.vertical),
      custom: t.settings.bot_texts?.welcome?.telegram ?? {},
    },
  };
}

export type BotLookInput = {
  languages: Locale[];
  menu: BotMenu;
  /** Приветствие по языкам; пусто или null — стандартное, языка нет — не менять. */
  welcome: Partial<Record<Locale, string | null>>;
};

/** null — как у всех: все языки (или один основной) и обычное меню. */
function languagesToSave(tenant: Tenant, picked: Locale[]): Locale[] | null {
  const unique = [...new Set(picked)];
  if (!unique.length)
    throw new UserError("err.botLook.languages", "Оставьте боту хотя бы один язык.");
  if (!tenant.modules.multi_language)
    return unique[0] === (tenant.settings.default_locale ?? "ru") ? null : [unique[0]!];
  return unique.join() === SUPPORTED_LOCALES.join() ? null : unique;
}

function menuToSave(tenant: Tenant, raw: BotMenu, prev: BotMenu | undefined): BotMenu | null {
  const bad = raw.own?.find((b) => b.url?.trim() && !cleanUrl(b.url));
  if (bad)
    throw new UserError(
      "err.botLook.url",
      "Ссылка «{url}» не открывается. Скопируйте её целиком.",
      {
        url: bad.url!.slice(0, 60),
      },
    );
  const { past: _past, ...clean } = parseBotMenu(raw) ?? {};
  const problem = menuProblem(clean, standardLabels(tenant));
  if (problem?.kind === "same")
    throw new UserError(
      "err.botLook.same",
      "Название «{text}» уже есть у другой кнопки. Бот их перепутает, назовите иначе.",
      { text: problem.text },
    );
  if (problem?.kind === "reserved")
    throw new UserError(
      "err.botLook.reserved",
      "«{text}» — служебное слово бота. Назовите кнопку иначе.",
      { text: problem.text },
    );
  if (problem?.kind === "ownLabel")
    throw new UserError("err.botLook.ownLabel", "У своей кнопки нет названия.");
  if (problem?.kind === "ownText")
    throw new UserError("err.botLook.ownText", "Напишите, что бот ответит на кнопку «{text}».", {
      text: problem.text,
    });
  const next = withPast(prev, clean);
  return Object.keys(next).length ? next : null;
}

/** Сохранить внешний вид целиком, одной записью. Проверка — до записи. */
export async function saveBotLook(ctx: TenantContext, input: BotLookInput): Promise<void> {
  const settings = await freshSettings(ctx);
  const tenant = { ...ctx.tenant, settings };
  const bot_look = {
    languages: languagesToSave(tenant, input.languages),
    menu: menuToSave(tenant, input.menu, settings.bot_look?.menu),
  };
  const patch: Record<string, unknown> = { bot_look };
  const touched = SUPPORTED_LOCALES.filter((l) => l in input.welcome);
  if (touched.length) {
    const { telegram: before, ...channels } = settings.bot_texts?.welcome ?? {};
    const telegram: Words = { ...before };
    for (const l of touched) {
      const v = cleanBotText(input.welcome[l]);
      if (v) telegram[l] = v;
      else delete telegram[l];
    }
    const welcome = Object.keys(telegram).length ? { ...channels, telegram } : channels;
    patch.bot_texts = { welcome: Object.keys(welcome).length ? welcome : null };
  }
  const { patchTenantSettings } = await import("@/core/tenant/resolve.server");
  await patchTenantSettings(ctx.tenant.id, patch);
}
