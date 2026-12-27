import type { Tenant } from "@/core/tenant/types";
import { isLocale, SUPPORTED_LOCALES, type Locale } from "@/core/i18n/locale";
import { optOutCommand } from "@/core/customers/opt-out";
import { cleanBotText } from "@/core/bot-texts/registry";

/**
 * Внешний вид обычного бота магазина в Telegram (bots.settings.bot_look): какие
 * языки предлагать и какие кнопки в нижнем меню — порядок, названия, скрытые и
 * свои. Чистые правила: ими пользуются и бот, и страница «Внешний вид бота»,
 * поэтому телефон на странице показывает то же, что увидит покупатель.
 */

/** Кнопки меню, которые умеет сам бот. Какие есть у магазина, решают модули (screens.mainMenu). */
export const MENU_KEYS = [
  "shopApp",
  "myCourses",
  "quiz",
  "catalog",
  "search",
  "cart",
  "myOrders",
  "instruction",
  "information",
  "invite",
  "contact",
  "myTickets",
] as const;
export type MenuKey = (typeof MENU_KEYS)[number];
export type OwnKey = `own:${string}`;
export type ButtonKey = MenuKey | OwnKey;

type Words = Partial<Record<Locale, string>>;

/** Своя кнопка продавца: в ответ на нажатие бот шлёт текст и, если есть, кнопку-ссылку. */
export type OwnButton = { id: string; label: Words; text: Words; url?: string };

export type BotMenu = {
  /** Ряды кнопок сверху вниз. Кнопка, которой здесь нет, встаёт в конец. */
  rows?: ButtonKey[][];
  hidden?: MenuKey[];
  labels?: Partial<Record<MenuKey, Words>>;
  own?: OwnButton[];
  /** Прежние названия: старая клавиатура у покупателя остаётся до следующего меню. */
  past?: Array<{ text: string; key: ButtonKey }>;
};
export type BotLook = { languages?: Locale[]; menu?: BotMenu };

export const LABEL_MAX = 32;
export const ROW_MAX = 3;
export const OWN_MAX = 6;
const PAST_MAX = 60;

export const ownKey = (id: string): OwnKey => `own:${id}`;
export const isMenuKey = (k: unknown): k is MenuKey =>
  typeof k === "string" && (MENU_KEYS as readonly string[]).includes(k);

/** Название кнопки из формы: одна строка, без лишних пробелов. */
export function cleanLabel(raw: unknown): string | null {
  const t = cleanBotText(raw)?.replace(/\s+/g, " ");
  return t ? [...t].slice(0, LABEL_MAX).join("").trim() : null;
}

/** Ссылка своей кнопки: только http(s); «2gis.kz/almaty» без https:// — тоже ссылка. */
export function cleanUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim() || raw.length > 500) return null;
  const t = raw.trim();
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`);
    const web = u.protocol === "https:" || u.protocol === "http:";
    return web && u.hostname.includes(".") ? u.toString() : null;
  } catch {
    return null;
  }
}

// ── языки ─────────────────────────────────────────────────────────────

type LookTenant = Pick<Tenant, "settings" | "modules">;

/**
 * Языки, которые бот предлагает покупателю. Несколько — только с модулем
 * «Мультиязычность»; один — бот языка не спрашивает.
 */
export function offeredLocales(tenant: LookTenant): Locale[] {
  const picked = tenant.settings.bot_look?.languages ?? [];
  const main = tenant.settings.default_locale ?? "ru";
  if (tenant.modules.multi_language) return picked.length ? picked : [...SUPPORTED_LOCALES];
  return [picked.length && !picked.includes(main) ? picked[0]! : main];
}

/** Язык, на котором бот говорит, пока покупатель не выбрал свой. */
export function startLocale(tenant: LookTenant): Locale {
  const offered = offeredLocales(tenant);
  const main = tenant.settings.default_locale ?? "ru";
  return offered.includes(main) ? main : offered[0]!;
}

// ── меню ──────────────────────────────────────────────────────────────

export type MenuCell = { key: ButtonKey; text: string; web_app?: { url: string } };

const inLocale = (w: Words, locale: Locale): string | undefined =>
  w[locale] ?? SUPPORTED_LOCALES.map((l) => w[l]).find(Boolean);

/** Ответ своей кнопки на языке покупателя; перевода нет — на том, что есть. */
export const ownText = (b: OwnButton, locale: Locale): string => inLocale(b.text, locale) ?? "";

export const ownLabel = (b: OwnButton, locale: Locale): string => inLocale(b.label, locale) ?? "";

/**
 * Меню продавца поверх обычного: `rows` — кнопки, которые есть у магазина сейчас.
 * Ничего видимого не осталось (скрыли всё, выключили модули) — обычное меню.
 */
export function arrangeMenu(
  rows: MenuCell[][],
  menu: BotMenu | undefined,
  locale: Locale,
): MenuCell[][] {
  if (!menu) return rows;
  const hidden = new Set<string>(menu.hidden);
  const own: MenuCell[][] = (menu.own ?? []).map((b) => [
    { key: ownKey(b.id), text: ownLabel(b, locale) },
  ]);
  const standard = rows.map((r) =>
    r
      .filter((c) => !hidden.has(c.key))
      .map((c) => ({ ...c, text: menu.labels?.[c.key as MenuKey]?.[locale] ?? c.text })),
  );
  const all = [...standard, ...own.filter(([c]) => c!.text)];
  const byKey = new Map(all.flat().map((c) => [c.key, c]));
  const placed = new Set((menu.rows ?? []).flat());
  const out = [
    ...(menu.rows ?? []).map((r) => r.flatMap((k) => byKey.get(k) ?? [])),
    ...all.map((r) => r.filter((c) => !placed.has(c.key))),
  ].filter((r) => r.length);
  return out.length ? out : rows;
}

/** Все названия, которые покупатель может увидеть на кнопках сейчас. */
function currentLabels(menu: BotMenu): Array<{ text: string; key: ButtonKey }> {
  return [
    ...MENU_KEYS.flatMap((key) =>
      Object.values(menu.labels?.[key] ?? {}).map((text) => ({ text, key: key as ButtonKey })),
    ),
    ...(menu.own ?? []).flatMap((b) =>
      Object.values(b.label).map((text) => ({ text, key: ownKey(b.id) })),
    ),
  ];
}

/** Нажата кнопка со своим названием (нынешним или прежним) — какая; иначе null. */
export function lookAction(menu: BotMenu | undefined, text: string | undefined): ButtonKey | null {
  const t = text?.trim();
  if (!menu || !t) return null;
  return [...currentLabels(menu), ...(menu.past ?? [])].find((x) => x.text === t)?.key ?? null;
}

/** Новое меню помнит названия прежнего, если их не заняла другая кнопка. */
export function withPast(prev: BotMenu | undefined, next: BotMenu): BotMenu {
  const now = new Set(currentLabels(next).map((x) => x.text));
  const seen = new Set<string>();
  const past = [...(prev ? currentLabels(prev) : []), ...(prev?.past ?? [])]
    .filter((x) => !now.has(x.text) && !seen.has(x.text) && seen.add(x.text))
    .slice(0, PAST_MAX);
  const { past: _old, ...rest } = next;
  return past.length ? { ...rest, past } : rest;
}

export type MenuProblem = { kind: "same" | "reserved" | "ownLabel" | "ownText"; text: string };

/**
 * Что не даст сохранить меню: бот узнаёт кнопку по её названию, поэтому два
 * одинаковых названия — две кнопки с одним действием. `standard` — обычные
 * названия всех кнопок на всех языках.
 */
export function menuProblem(
  menu: BotMenu,
  standard: Partial<Record<MenuKey, string[]>>,
): MenuProblem | null {
  for (const b of menu.own ?? []) {
    const name = inLocale(b.label, "ru");
    if (!name) return { kind: "ownLabel", text: "" };
    if (!inLocale(b.text, "ru")) return { kind: "ownText", text: name };
  }
  const owner = new Map<string, ButtonKey>();
  for (const key of MENU_KEYS)
    for (const text of standard[key] ?? []) owner.set(text.toLowerCase(), key);
  for (const { text, key } of currentLabels(menu)) {
    if (text.startsWith("/") || optOutCommand(text)) return { kind: "reserved", text };
    const id = text.toLowerCase();
    const taken = owner.get(id);
    if (taken && taken !== key) return { kind: "same", text };
    owner.set(id, key);
  }
  return null;
}

// ── разбор bots.settings ──────────────────────────────────────────────

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function words(raw: unknown, clean: (v: unknown) => string | null): Words {
  const out: Words = {};
  for (const l of SUPPORTED_LOCALES) {
    const v = clean(obj(raw)[l]);
    if (v) out[l] = v;
  }
  return out;
}

/** Меню из настроек или из формы: только известные кнопки, каждая один раз. */
export function parseBotMenu(raw: unknown): BotMenu | undefined {
  const m = obj(raw);
  const own: OwnButton[] = [];
  for (const x of list(m.own).map(obj)) {
    if (typeof x.id !== "string" || !/^[a-z0-9]{1,16}$/.test(x.id)) continue;
    if (own.length >= OWN_MAX || own.some((b) => b.id === x.id)) continue;
    const url = cleanUrl(x.url);
    own.push({
      id: x.id,
      label: words(x.label, cleanLabel),
      text: words(x.text, cleanBotText),
      ...(url ? { url } : {}),
    });
  }
  const known = (k: unknown): k is ButtonKey => isMenuKey(k) || own.some((b) => ownKey(b.id) === k);
  const seen = new Set<ButtonKey>();
  const rows = list(m.rows)
    .map((r) => list(r).filter((k): k is ButtonKey => known(k) && !seen.has(k) && !!seen.add(k)))
    .flatMap((r) => (r.length > ROW_MAX ? [r.slice(0, ROW_MAX), r.slice(ROW_MAX)] : [r]))
    .filter((r) => r.length);
  const hidden = [...new Set(list(m.hidden).filter(isMenuKey))];
  const labels: NonNullable<BotMenu["labels"]> = {};
  for (const key of MENU_KEYS) {
    const w = words(obj(m.labels)[key], cleanLabel);
    if (Object.keys(w).length) labels[key] = w;
  }
  const past = list(m.past)
    .map(obj)
    .flatMap((x) => {
      const text = cleanLabel(x.text);
      const key = x.key;
      return text && (isMenuKey(key) || (typeof key === "string" && /^own:[a-z0-9]+$/.test(key)))
        ? [{ text, key: key as ButtonKey }]
        : [];
    })
    .slice(0, PAST_MAX);
  const out: BotMenu = {
    ...(rows.length ? { rows } : {}),
    ...(hidden.length ? { hidden } : {}),
    ...(Object.keys(labels).length ? { labels } : {}),
    ...(own.length ? { own } : {}),
    ...(past.length ? { past } : {}),
  };
  return Object.keys(out).length ? out : undefined;
}

export function parseBotLook(raw: unknown): BotLook | undefined {
  const languages = [...new Set(list(obj(raw).languages).filter(isLocale))];
  const menu = parseBotMenu(obj(raw).menu);
  return languages.length || menu
    ? { ...(languages.length ? { languages } : {}), ...(menu ? { menu } : {}) }
    : undefined;
}
