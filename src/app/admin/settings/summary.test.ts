import { describe, expect, it } from "vitest";
import { SETTINGS_THEMES } from "./registry";
import { enabledSummary, type EnabledSummaryInput } from "./summary";
import { visibleThemes } from "./nav";

const base = (over: Partial<EnabledSummaryInput> = {}): EnabledSummaryInput => ({
  shop: { role: "owner", sells: true, modules: {} },
  settings: {},
  telegramConnected: false,
  channels: [],
  activePaymentCountries: 0,
  deliveryZones: 0,
  watermark: false,
  courseInBot: false,
  ...over,
});

const ids = (input: EnabledSummaryInput) => enabledSummary(input).map((x) => x.id);

describe("сводка настроек", () => {
  it("семь тем реестра на месте", () => {
    expect(SETTINGS_THEMES).toEqual([
      "shop",
      "money",
      "payment",
      "channels",
      "bots",
      "team",
      "advanced",
    ]);
  });

  it("продающий магазин: включённое попадает в сводку", () => {
    expect(
      ids(
        base({
          shop: {
            role: "owner",
            sells: true,
            modules: { loyalty: true, kaspi_pay: true, instagram: true },
          },
          settings: { kaspi_apipay_enabled: "true", smart_search_enabled: "true" },
          telegramConnected: true,
          channels: [{ platform: "instagram" }],
          activePaymentCountries: 2,
          deliveryZones: 1,
          watermark: true,
        }),
      ),
    ).toEqual([
      "telegram",
      "instagram",
      "payment-methods",
      "kaspi",
      "fulfillment",
      "fulfillment",
      "zones",
      "shop",
      "weekly",
      "watermark",
    ]);
  });

  it("умный поиск без модуля в сводку не входит, даже если флаг стоит", () => {
    expect(ids(base({ settings: { smart_search_enabled: "true" } }))).not.toContain("smart-search");
  });

  it("консультант без продаж (BOVI): оплаты и доставки в сводке нет", () => {
    const shop = {
      role: "owner" as const,
      sells: false,
      modules: {
        loyalty: true,
        kaspi_pay: true,
        stripe: true,
        robokassa: true,
        instagram: true,
      },
    };
    const got = ids(
      base({
        shop,
        settings: {
          kaspi_apipay_enabled: "true",
          stripe_enabled: "true",
          robokassa_enabled: "true",
          fulfillment_pickup_enabled: "true",
        },
        telegramConnected: true,
        activePaymentCountries: 3,
        deliveryZones: 4,
        watermark: true,
      }),
    );
    expect(got).toContain("telegram");
    expect(got).toContain("weekly");
    for (const gone of ["payment-methods", "kaspi", "fulfillment", "zones", "shop", "watermark"])
      expect(got, gone).not.toContain(gone);
    expect(visibleThemes(shop)).not.toContain("payment");
  });

  it("студия print3d: оплаты и доставки нет, таблица — если ссылка задана", () => {
    const shop = {
      role: "owner" as const,
      vertical: "print3d",
      sells: true,
      modules: { kaspi_pay: true, loyalty: true, stripe: true, legal_docs: true },
    };
    const got = ids(
      base({
        shop,
        settings: {
          kaspi_apipay_enabled: "true",
          print3d_sheet_url: "https://docs.google.com/spreadsheets/d/abc",
        },
        telegramConnected: true,
        activePaymentCountries: 1,
        deliveryZones: 2,
      }),
    );
    expect(got).toEqual(["telegram", "print3d"]);
    expect(visibleThemes(shop)).not.toContain("payment");
    expect(visibleThemes(shop)).not.toContain("money");
  });
});
