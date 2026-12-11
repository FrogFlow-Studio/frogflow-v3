import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb } from "../../../tests/fake-db";
import type { TenantContext } from "@/core/tenant/resolve.server";
import {
  convertForTenant,
  convertForReceipt,
  defaultFxProvider,
  resetPricingCache,
  resolveListPrice,
  setFxProvider,
} from "./pricing";

/**
 * Числа — из настоящего каталога и объяснения продавца (перенесено из v1
 * tests/pricing.test.ts): в основном поле завышенная цена (1000 ₸), в цене
 * для Казахстана — настоящая (800 ₸), остальные страны считаются по курсу.
 */
const product = { price: 1000, currency: "KZT", country_prices: { KZ: 800 } };
const plain = { price: 1000, currency: "KZT", country_prices: null };

/** Курс фиксированный, чтобы проверять правило, а не сегодняшнюю цифру: 1000 ₸ = 160 ₽. */
const RATES = { USD: 1, KZT: 450, RUB: 72 };

function tenant(multiCurrency: boolean): TenantContext {
  const db = fakeDb();
  // Реквизиты клиента: Казахстан первым (домашняя страна), дальше Россия и «прочие».
  db.tables.payment_methods = [
    { country_code: "KZ", currency: "KZT", sort_order: 1, is_active: true },
    { country_code: "RU", currency: "RUB", sort_order: 2, is_active: true },
    { country_code: "OTHER", currency: "USD", sort_order: 99, is_active: true },
  ];
  return {
    tenant: { id: "t-pricing", modules: { multi_currency: multiCurrency } },
    db,
  } as unknown as TenantContext;
}

beforeEach(() => {
  resetPricingCache();
  setFxProvider(async () => RATES);
});

afterEach(() => {
  setFxProvider(defaultFxProvider);
  vi.restoreAllMocks();
});

describe("resolveListPrice", () => {
  const ctx = tenant(true);

  it("для Казахстана берёт ручную цену, а не основную", async () => {
    expect(await resolveListPrice(ctx, product, "KZ")).toEqual({ amount: 800, currency: "KZT" });
  });

  it("для России считает по курсу и показывает рубли", async () => {
    // Живой случай v1: покупатель из России видел цену в тенге.
    expect(await resolveListPrice(ctx, product, "RU")).toEqual({ amount: 160, currency: "RUB" });
  });

  it("при неизвестной стране считает по домашней стране продавца, а не по завышенной основной", async () => {
    expect(await resolveListPrice(ctx, product, null)).toEqual({ amount: 800, currency: "KZT" });
    expect(await resolveListPrice(ctx, product, undefined)).toEqual({
      amount: 800,
      currency: "KZT",
    });
  });

  it("товар без цен по странам считается по курсу от основной", async () => {
    expect(await resolveListPrice(ctx, plain, "RU")).toEqual({ amount: 160, currency: "RUB" });
    expect(await resolveListPrice(ctx, plain, "KZ")).toEqual({ amount: 1000, currency: "KZT" });
  });

  it("страна без реквизитов не роняет расчёт: валюта товара, сумма не выдумывается", async () => {
    expect(await resolveListPrice(ctx, product, "DE")).toEqual({ amount: 1000, currency: "KZT" });
  });

  it("курс недоступен — откатывается на базовую цену в её валюте, а не на чужой ярлык", async () => {
    setFxProvider(() => Promise.reject(new Error("network down")));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await resolveListPrice(ctx, plain, "RU")).toEqual({ amount: 1000, currency: "KZT" });
  });

  describe("вариант товара", () => {
    const variant = { price: 500 };

    it("подставляет цену варианта вместо базовой products.price", async () => {
      expect(await resolveListPrice(ctx, plain, "KZ", variant)).toEqual({
        amount: 500,
        currency: "KZT",
      });
    });

    it("курс всё ещё применяется к цене варианта для другой страны", async () => {
      expect(await resolveListPrice(ctx, plain, "RU", variant)).toEqual({
        amount: 80,
        currency: "RUB",
      });
    });

    it("ручная цена страны для варианта не ищется — сознательный обход", async () => {
      // Без варианта было бы 800 (ручная цена KZ); с вариантом она игнорируется.
      expect(await resolveListPrice(ctx, product, "KZ", variant)).toEqual({
        amount: 500,
        currency: "KZT",
      });
    });

    it("без модуля multi_currency — тоже цена варианта, без конвертации", async () => {
      expect(await resolveListPrice(tenant(false), plain, "RU", variant)).toEqual({
        amount: 500,
        currency: "KZT",
      });
    });
  });
});

describe("resolveListPrice без модуля multi_currency", () => {
  it("игнорирует ручную цену страны и конвертацию — всегда база", async () => {
    const ctx = tenant(false);
    for (const code of ["KZ", "RU", "DE", null]) {
      expect(await resolveListPrice(ctx, product, code)).toEqual({
        amount: 1000,
        currency: "KZT",
      });
    }
  });
});

describe("convertForTenant", () => {
  it("одна и та же валюта — без похода за курсом, просто округляет", async () => {
    const provider = vi.fn(() => Promise.reject(new Error("не должно вызываться")));
    setFxProvider(provider);
    expect(await convertForTenant(1000.4, "KZT", "kzt")).toBe(1000);
    expect(provider).not.toHaveBeenCalled();
  });

  it("API курсов недоступен и курса в памяти ещё не было — null, а не исходное число", async () => {
    setFxProvider(() => Promise.reject(new Error("network down")));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await convertForTenant(1000, "KZT", "RUB")).toBeNull();
  });

  describe("курс устарел, а API недоступен", () => {
    beforeEach(() => vi.useFakeTimers({ now: new Date("2026-09-26T10:00:00Z") }));
    afterEach(() => vi.useRealTimers());

    it("API недоступен, но есть кэш — считает по устаревшему курсу, не по null", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const provider = vi.fn(async () => ({ KZT: 500, RUB: 100 }));
      setFxProvider(provider);
      expect(await convertForTenant(1000, "KZT", "RUB")).toBe(200);

      vi.setSystemTime(new Date("2026-09-26T11:00:00Z")); // час спустя — TTL истёк
      provider.mockRejectedValue(new Error("network down"));
      expect(await convertForTenant(1000, "KZT", "RUB")).toBe(200);
      expect(provider).toHaveBeenCalledTimes(2);
    });

    it("после сбоя не долбит API на каждый запрос, а пробует снова через минуту", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const provider = vi.fn(async () => ({ KZT: 500, RUB: 100 }));
      setFxProvider(provider);
      await convertForTenant(1000, "KZT", "RUB");
      vi.setSystemTime(new Date("2026-09-26T11:00:00Z"));
      provider.mockRejectedValue(new Error("network down"));
      await convertForTenant(1000, "KZT", "RUB");
      await convertForTenant(1000, "KZT", "RUB");
      expect(provider).toHaveBeenCalledTimes(2);

      vi.setSystemTime(new Date("2026-09-26T11:01:01Z"));
      provider.mockResolvedValue({ KZT: 400, RUB: 100 });
      expect(await convertForTenant(1000, "KZT", "RUB")).toBe(250);
      expect(provider).toHaveBeenCalledTimes(3);
    });

    it("для чека курс старше суток не годится — null, чек смотрит продавец; витрина считает по нему", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const provider = vi.fn(async () => ({ KZT: 500, RUB: 100 }));
      setFxProvider(provider);
      expect(await convertForReceipt(1000, "KZT", "RUB")).toBe(200);
      provider.mockRejectedValue(new Error("network down"));

      vi.setSystemTime(new Date("2026-09-27T09:00:00Z")); // 23 часа — ещё годится
      expect(await convertForReceipt(1000, "KZT", "RUB")).toBe(200);

      vi.setSystemTime(new Date("2026-09-27T10:02:00Z")); // больше суток
      expect(await convertForReceipt(1000, "KZT", "RUB")).toBeNull();
      expect(await convertForTenant(1000, "KZT", "RUB")).toBe(200);
      // Одна валюта — курс не нужен.
      expect(await convertForReceipt(1000, "KZT", "KZT")).toBe(1000);
    });
  });
});

/**
 * AATeach 06.12, заказ #4242: товар 800 ₸ без цены для России, Продамус с формой
 * в тенге и курсом 3,75. Рубли считались по биржевому курсу (145 ₽), форма
 * списала 145 × 3,75 = 544 ₸ вместо 800. Рубли — по курсу продавца.
 */
describe("рубли по курсу Продамуса продавца", () => {
  const aateach = { price: 800, currency: "KZT", country_prices: { KZ: 600 } };
  /** Биржевой курс как в тот день: 800 ₸ ≈ 145 ₽. */
  const MARKET = { USD: 1, KZT: 551.7, RUB: 100 };

  function shop(opts: {
    formUrl?: string;
    rate?: string;
    prodamus?: boolean;
    secret?: boolean;
    enabled?: string;
  }): TenantContext {
    const ctx = tenant(true);
    (ctx.tenant.modules as Record<string, boolean>).prodamus = opts.prodamus ?? true;
    const db = ctx.db as unknown as ReturnType<typeof fakeDb>;
    db.tables.app_settings = [
      { key: "prodamus_enabled", value: opts.enabled ?? "true" },
      { key: "prodamus_form_url", value: opts.formUrl ?? "https://aa-teach.proeducation.kz/" },
      ...(opts.secret === false ? [] : [{ key: "prodamus_secret_key", value: "enc:xxx" }]),
      { key: "prodamus_currency", value: "RUB" },
      ...(opts.rate ? [{ key: "prodamus_rate", value: opts.rate }] : []),
    ];
    return ctx;
  }

  beforeEach(() => setFxProvider(async () => MARKET));

  it("цена для России = тенге ÷ курс продавца, и форма спишет почти ровно цену в тенге", async () => {
    const ctx = shop({ rate: "3.75" });
    const price = await resolveListPrice(ctx, aateach, "RU");
    expect(price).toEqual({ amount: 213, currency: "RUB" });
    // Настоящий путь до суммы списания: тот же курс в prodamusCharge.
    const { prodamusConfig, prodamusCharge } = await import("@/core/payments/prodamus");
    const cfg = prodamusConfig(
      {
        prodamus_enabled: "true",
        prodamus_form_url: "https://aa-teach.proeducation.kz/",
        prodamus_secret_key: "k",
        prodamus_rate: "3.75",
      },
      true,
    );
    if (!cfg.ready) throw new Error("касса не готова");
    expect(prodamusCharge(cfg, price.amount, price.currency)).toEqual({
      amount: 799,
      currency: "KZT",
    });
  });

  it("курс с запятой, как вводит продавец", async () => {
    expect(await resolveListPrice(shop({ rate: "3,75" }), aateach, "RU")).toEqual({
      amount: 213,
      currency: "RUB",
    });
  });

  it("ручная цена для России важнее курса", async () => {
    const ctx = shop({ rate: "3.75" });
    expect(
      await resolveListPrice(ctx, { ...aateach, country_prices: { KZ: 600, RU: 250 } }, "RU"),
    ).toEqual({ amount: 250, currency: "RUB" });
  });

  it("Казахстан и другие страны — как раньше: курс Продамуса только для рублей", async () => {
    const ctx = shop({ rate: "3.75" });
    expect(await resolveListPrice(ctx, aateach, "KZ")).toEqual({ amount: 600, currency: "KZT" });
    expect(await resolveListPrice(ctx, aateach, "OTHER")).toEqual({ amount: 1, currency: "USD" });
  });

  it("без курса, без модуля, выключенный или без ключа Продамус — биржевой курс, как раньше", async () => {
    for (const ctx of [
      shop({}),
      shop({ rate: "3.75", prodamus: false }),
      shop({ rate: "3.75", enabled: "false" }),
      shop({ rate: "3.75", secret: false }),
    ]) {
      resetPricingCache();
      expect(await resolveListPrice(ctx, aateach, "RU")).toEqual({ amount: 145, currency: "RUB" });
    }
  });

  it("касса в рублях (*.payform.ru): её курс — тенге за рубль кассы для заказов в тенге, цены в рублях не трогает", async () => {
    const ctx = shop({ rate: "3.75", formUrl: "https://shop.payform.ru" });
    expect(await resolveListPrice(ctx, aateach, "RU")).toEqual({ amount: 145, currency: "RUB" });
  });

  it("сбой чтения настроек — ошибка, а не молчаливый биржевой курс", async () => {
    const ctx = shop({ rate: "3.75" });
    const db = ctx.db as unknown as { from: (t: string) => unknown };
    const from = db.from.bind(db);
    db.from = (t: string) =>
      t === "app_settings"
        ? {
            select: () => ({
              in: async () => ({ data: null, error: { message: "timeout" } }),
            }),
          }
        : from(t);
    await expect(resolveListPrice(ctx, aateach, "RU")).rejects.toThrow();
  });
});
