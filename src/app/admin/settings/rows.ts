/**
 * Ряды карточек одной темы. Большая карточка (`wide`) занимает весь ряд.
 * Короткие стоят парами. Одинокая короткая — тоже на всю ширину: пустой
 * клетки справа не остаётся. Темы не смешиваются, иначе «Продамус» садится
 * рядом с «Умным поиском».
 */
import { SETTINGS_THEMES, settingsEntry, type SettingsTheme } from "./registry";

/** Порядок карточек на странице — как `<SettingsSection>` в маршруте. */
export const SETTINGS_PAGE_ORDER = [
  "telegram",
  "channel-wizard",
  "instagram-whatsapp",
  "dbot-instagram",
  "ice-breakers",
  "direct-triage",
  "dbot-whatsapp",
  "shop",
  "print3d",
  "payment-methods",
  "fulfillment",
  "min-order",
  "gift-wrap",
  "community",
  "about",
  "design",
  "marketplace",
  "zones",
  "free-delivery",
  "watermark",
  "course-in-bot",
  "robokassa",
  "crypto",
  "kaspi",
  "kaspi-invoice",
  "stripe",
  "prodamus",
  "stars",
  "receipt-ocr",
  "smart-search",
  "weekly",
  "auto-v3",
  "service-notices",
  "pay-remind",
  "email-ask",
  "receipt-text",
  "pay-chat",
  "legal",
  "notify",
  "low-stock",
  "push",
  "crm",
  "api",
  "team",
  "takeout",
  "invite",
  "delete",
] as const;

export type RowItem = {
  id: string;
  theme: SettingsTheme;
  wide: boolean;
  recent: boolean;
};

export type RowLayout = {
  span: Map<string, 1 | 2>;
  order: Map<string, number>;
};

/** Видимые карточки в порядке страницы: ссылки на другие страницы не входят. */
export function rowItems(shown: ReadonlySet<string>, recent: ReadonlySet<string>): RowItem[] {
  const items: RowItem[] = [];
  for (const id of SETTINGS_PAGE_ORDER) {
    if (!shown.has(id)) continue;
    const entry = settingsEntry(id);
    if (!entry || entry.to) continue;
    items.push({
      id,
      theme: entry.theme,
      wide: Boolean(entry.wide),
      recent: recent.has(id),
    });
  }
  return items;
}

/**
 * Ширина и порядок клеток. Недавно изменённые — впереди своей темы, не
 * чужой: иначе ряд рвётся между темами.
 */
export function rowLayout(items: readonly RowItem[]): RowLayout {
  const span = new Map<string, 1 | 2>();
  const order = new Map<string, number>();
  let n = 0;
  for (const theme of SETTINGS_THEMES) {
    const group = items.filter((item) => item.theme === theme);
    const ordered = [
      ...group.filter((item) => item.recent),
      ...group.filter((item) => !item.recent),
    ];
    let pending: RowItem | null = null;
    const place = (item: RowItem, cells: 1 | 2) => {
      span.set(item.id, cells);
      order.set(item.id, n);
      n += 1;
    };
    for (const item of ordered) {
      if (item.wide) {
        if (pending) {
          place(pending, 2);
          pending = null;
        }
        place(item, 2);
        continue;
      }
      if (pending) {
        place(pending, 1);
        place(item, 1);
        pending = null;
      } else pending = item;
    }
    if (pending) place(pending, 2);
  }
  return { span, order };
}
