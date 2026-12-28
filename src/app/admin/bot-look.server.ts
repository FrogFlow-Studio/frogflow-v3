import type { TenantContext } from "@/core/tenant/resolve.server";
import type { Tenant } from "@/core/tenant/types";
import { getSetting } from "@/core/settings/settings";
import { sellsNowOrShop } from "@/core/tenant/sells.server";
import { UserError } from "@/core/i18n/user-error";
import { SUPPORTED_LOCALES, type Locale } from "@/core/i18n/locale";
import { cleanBotText } from "@/core/bot-texts/registry";
import {
  cleanLabel,
  cleanUrl,
  menuProblem,
  offeredLocales,
  ownKey,
  ownLabel,
  ownText,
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

const SECOND_BOT_OWN_ID = "secondbot";

export type SecondBotButtonView = {
  enabled: boolean;
  label: string;
  text: string;
  url: string;
};

/** Превращает `@username`, `username` или `https://t.me/...` в чистую ссылку. */
function normalizeBotUrl(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  if (t.startsWith("@") && /^@[a-zA-Z0-9_]{3,64}$/.test(t)) return `https://t.me/${t.slice(1)}`;
  if (/^[a-zA-Z0-9_]{3,64}$/.test(t)) return `https://t.me/${t}`;
  return cleanUrl(t);
}

/** Чтение кастомной кнопки перехода на второй бот (хранится в bot_look.menu.own). */
export function secondBotButton(ctx: TenantContext): SecondBotButtonView {
  const own = ctx.tenant.settings.bot_look?.menu?.own?.find((b) => b.id === SECOND_BOT_OWN_ID);
  if (!own) return { enabled: false, label: "", text: "", url: "" };
  const locale = ctx.tenant.settings.default_locale ?? "ru";
  return {
    enabled: true,
    label: ownLabel(own, locale),
    text: ownText(own, locale),
    url: own.url ?? "",
  };
}

/** Сохранить или убрать кастомную кнопку перехода на второй бот в нижнем меню Telegram. */
export async function saveSecondBotButton(
  ctx: TenantContext,
  input: SecondBotButtonView,
): Promise<SecondBotButtonView> {
  const settings = await freshSettings(ctx);
  const tenant = { ...ctx.tenant, settings };
  const prev = settings.bot_look?.menu;
  const otherOwn = (prev?.own ?? []).filter((b) => b.id !== SECOND_BOT_OWN_ID);
  const key = ownKey(SECOND_BOT_OWN_ID);
  const baseMenu: BotMenu = {
    ...(prev?.rows
      ? { rows: prev.rows.map((r) => r.filter((k) => k !== key)).filter((r) => r.length) }
      : {}),
    ...(prev?.hidden?.length ? { hidden: prev.hidden } : {}),
    ...(prev?.labels ? { labels: prev.labels } : {}),
    ...(otherOwn.length ? { own: otherOwn } : {}),
  };

  let nextRaw: BotMenu = baseMenu;
  let result: SecondBotButtonView = { enabled: false, label: "", text: "", url: "" };

  if (input.enabled) {
    const label = cleanLabel(input.label);
    if (!label) throw new UserError("err.botLook.ownLabel", "У своей кнопки нет названия.");
    const text = cleanBotText(input.text);
    if (!text)
      throw new UserError("err.botLook.ownText", "Напишите, что бот ответит на кнопку «{text}».", {
        text: label,
      });
    const url = normalizeBotUrl(input.url);
    if (!url)
      throw new UserError(
        "err.botLook.url",
        "Ссылка «{url}» не открывается. Скопируйте её целиком.",
        { url: input.url.trim().slice(0, 60) || "—" },
      );
    nextRaw = {
      ...baseMenu,
      own: [...otherOwn, { id: SECOND_BOT_OWN_ID, label: { ru: label }, text: { ru: text }, url }],
    };
    result = { enabled: true, label, text, url };
  }

  const nextMenu = menuToSave(tenant, nextRaw, prev);
  const bot_look = {
    ...(settings.bot_look?.languages ? { languages: settings.bot_look.languages } : {}),
    menu: nextMenu,
  };
  const { patchTenantSettings } = await import("@/core/tenant/resolve.server");
  await patchTenantSettings(ctx.tenant.id, { bot_look });
  return result;
}
