/**
 * Короткая сводка «что включено» на странице настроек.
 * Пункт попадает в неё, только если раздел виден по реестру и переключатель
 * действительно включён. Студия и консультант без продаж не получают оплату
 * и доставку: их прячет `entryVisible`, сводка это не обходит.
 */
import type { AdminKey } from "@/app/i18n/admin";
import { entryVisible, settingsEntry, type SettingsShop } from "./registry";

export type SummaryChannel = { platform: string; expired?: boolean };

export type EnabledSummaryInput = {
  shop: SettingsShop;
  settings: Readonly<Record<string, string | undefined>>;
  telegramConnected: boolean;
  channels: readonly SummaryChannel[];
  activePaymentCountries: number;
  deliveryZones: number;
  watermark: boolean;
  courseInBot: boolean;
};

export type SummaryItem = { id: string; label: AdminKey };

const on = (settings: EnabledSummaryInput["settings"], key: string) => settings[key] === "true";

function visible(id: string, shop: SettingsShop): boolean {
  const entry = settingsEntry(id);
  return Boolean(entry && entryVisible(entry, shop));
}

function live(channels: readonly SummaryChannel[], platform: string): boolean {
  return channels.some((a) => a.platform === platform && !a.expired);
}

/** Что у этого магазина включено, в стабильном порядке. */
export function enabledSummary(input: EnabledSummaryInput): SummaryItem[] {
  const { shop, settings } = input;
  const items: SummaryItem[] = [];
  const add = (id: string, label: AdminKey, when: boolean, section = id) => {
    if (when && visible(section, shop)) items.push({ id, label });
  };

  add("telegram", "settings19.summary.telegram", input.telegramConnected);
  add(
    "instagram",
    "settings19.summary.instagram",
    live(input.channels, "instagram"),
    "instagram-whatsapp",
  );
  add(
    "whatsapp",
    "settings19.summary.whatsapp",
    live(input.channels, "whatsapp"),
    "instagram-whatsapp",
  );
  add("payment-methods", "settings19.summary.payCountries", input.activePaymentCountries > 0);
  add("robokassa", "settings19.summary.robokassa", on(settings, "robokassa_enabled"));
  add("kaspi", "settings19.summary.kaspi", on(settings, "kaspi_apipay_enabled"));
  add("stripe", "settings19.summary.stripe", on(settings, "stripe_enabled"));
  add("crypto", "settings19.summary.crypto", on(settings, "crypto_enabled"));
  add("prodamus", "settings19.summary.prodamus", on(settings, "prodamus_enabled"));
  const stars = Number(String(settings.stars_rate ?? "").replace(",", "."));
  add("stars", "settings19.summary.stars", stars > 0);
  add("fulfillment", "settings19.summary.pickup", settings.fulfillment_pickup_enabled !== "false");
  add(
    "fulfillment",
    "settings19.summary.delivery",
    settings.fulfillment_delivery_enabled !== "false",
  );
  add("zones", "settings19.summary.zones", input.deliveryZones > 0);
  add("shop", "settings19.summary.loyalty", shop.sells !== false && Boolean(shop.modules.loyalty));
  add("weekly", "settings19.summary.weekly", settings.weekly_report_enabled !== "false");
  add("smart-search", "settings19.summary.search", on(settings, "smart_search_enabled"));
  add("watermark", "settings19.summary.watermark", input.watermark);
  add("course-in-bot", "settings19.summary.course", input.courseInBot);
  add("auto-v3", "settings19.summary.auto", on(settings, "auto_messages_v3"));
  add("print3d", "settings19.summary.sheet", Boolean(settings.print3d_sheet_url?.trim()));
  return items;
}
