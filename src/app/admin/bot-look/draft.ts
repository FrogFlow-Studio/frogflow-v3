import {
  arrangeMenu,
  OWN_MAX,
  ownKey,
  ROW_MAX,
  type BotMenu,
  type ButtonKey,
  type MenuKey,
  type OwnButton,
} from "@/core/bot-look/look";
import type { Locale } from "@/core/i18n/locale";
import type { BotLookView } from "../bot-look.server";

/** Правка внешнего вида бота на странице, до сохранения. Чистые функции. */
export type Item = {
  key: ButtonKey;
  /** В одном ряду с предыдущей кнопкой. */
  join: boolean;
};
export type Draft = {
  languages: Locale[];
  items: Item[];
  hidden: MenuKey[];
  labels: NonNullable<BotMenu["labels"]>;
  own: OwnButton[];
  welcome: Partial<Record<Locale, string>>;
};

const toItems = (rows: Array<Array<{ key: ButtonKey }>>): Item[] =>
  rows.flatMap((r) => r.map((c, i) => ({ key: c.key, join: i > 0 })));

export function draftOf(view: BotLookView): Draft {
  const hidden = view.menu.hidden ?? [];
  const rows = arrangeMenu(view.rows[view.start], view.menu, view.start);
  return {
    languages: view.languages,
    items: toItems(rows),
    hidden,
    labels: view.menu.labels ?? {},
    own: view.menu.own ?? [],
    welcome: view.welcome.custom,
  };
}

function toRows(items: Item[]): ButtonKey[][] {
  const rows: ButtonKey[][] = [];
  for (const it of items) {
    const row = rows.at(-1);
    if (it.join && row && row.length < ROW_MAX) row.push(it.key);
    else rows.push([it.key]);
  }
  return rows;
}

/** Меню для сохранения и для телефона; порядок как обычно — рядов нет. */
export function menuOf(d: Draft, view: BotLookView): BotMenu {
  const rest: BotMenu = {
    ...(d.hidden.length ? { hidden: d.hidden } : {}),
    ...(Object.keys(d.labels).length ? { labels: d.labels } : {}),
    ...(d.own.length ? { own: d.own } : {}),
  };
  const rows = toRows(d.items);
  const usual = [
    ...view.rows[view.start].map((r) =>
      r.map((c) => c.key).filter((k) => !d.hidden.includes(k as MenuKey)),
    ),
    ...d.own.map((b) => [ownKey(b.id)]),
  ].filter((r) => r.length);
  return JSON.stringify(rows) === JSON.stringify(usual) ? rest : { rows, ...rest };
}

/** Кнопки меняются местами, а ряды остаются той же формы. */
export function move(d: Draft, key: ButtonKey, by: -1 | 1): Draft {
  const i = d.items.findIndex((x) => x.key === key);
  const j = i + by;
  if (i < 0 || j < 0 || j >= d.items.length) return d;
  const items = d.items.map((x) => ({ ...x }));
  [items[i]!.key, items[j]!.key] = [items[j]!.key, items[i]!.key];
  return { ...d, items };
}

/** Можно ли поставить кнопку в ряд с предыдущей: не первая, и в том ряду есть место. */
export function canJoin(d: Draft, key: ButtonKey): boolean {
  const i = d.items.findIndex((x) => x.key === key);
  if (i < 1 || d.items[i]!.join) return i > 0;
  const above = toRows(d.items.slice(0, i)).at(-1)!.length;
  let below = 1;
  while (d.items[i + below]?.join) below++;
  return above + below <= ROW_MAX;
}

export function toggleJoin(d: Draft, key: ButtonKey): Draft {
  if (!canJoin(d, key)) return d;
  return { ...d, items: d.items.map((x) => (x.key === key ? { ...x, join: !x.join } : x)) };
}

function without(items: Item[], key: ButtonKey): Item[] {
  const i = items.findIndex((x) => x.key === key);
  if (i < 0) return items;
  const head = !items[i]!.join;
  return items.flatMap((x, n) =>
    n === i ? [] : [n === i + 1 && head ? { ...x, join: false } : x],
  );
}

/** Убрать кнопку из меню; последнюю — нельзя, покупатель останется без меню. */
export function hide(d: Draft, key: MenuKey): Draft {
  if (d.items.length < 2) return d;
  return { ...d, items: without(d.items, key), hidden: [...d.hidden, key] };
}

export function show(d: Draft, key: MenuKey): Draft {
  return {
    ...d,
    items: [...d.items, { key, join: false }],
    hidden: d.hidden.filter((k) => k !== key),
  };
}

export function addOwn(d: Draft, id: string): Draft {
  if (d.own.length >= OWN_MAX) return d;
  return {
    ...d,
    own: [...d.own, { id, label: {}, text: {} }],
    items: [...d.items, { key: ownKey(id), join: false }],
  };
}

export function removeOwn(d: Draft, id: string): Draft {
  if (d.items.length < 2) return d;
  return {
    ...d,
    own: d.own.filter((b) => b.id !== id),
    items: without(d.items, ownKey(id)),
  };
}

const withWord = (w: Partial<Record<Locale, string>>, locale: Locale, text: string) => {
  const { [locale]: _old, ...rest } = w;
  return text ? { ...rest, [locale]: text } : rest;
};

export function setLabel(d: Draft, key: MenuKey, locale: Locale, text: string): Draft {
  const words = withWord(d.labels[key] ?? {}, locale, text);
  const { [key]: _old, ...labels } = d.labels;
  return { ...d, labels: Object.keys(words).length ? { ...labels, [key]: words } : labels };
}

export function setOwn(
  d: Draft,
  id: string,
  patch: { label?: string; text?: string; url?: string },
  locale: Locale,
): Draft {
  return {
    ...d,
    own: d.own.map((b) => {
      if (b.id !== id) return b;
      const { url: _url, ...rest } = b;
      const url = patch.url ?? b.url;
      return {
        ...rest,
        label: patch.label === undefined ? b.label : withWord(b.label, locale, patch.label),
        text: patch.text === undefined ? b.text : withWord(b.text, locale, patch.text),
        ...(url ? { url } : {}),
      };
    }),
  };
}
