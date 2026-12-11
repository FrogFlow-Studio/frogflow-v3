import { describe, expect, it } from "vitest";
import { buttonShop, liveMethods, type V4ShopFacts } from "./shop-hook";

/** Разбор 36.1: строка способа в v4 есть, а шлюз в настройках магазина выключен. */
const facts: V4ShopFacts = {
  methods: [
    { kind: "transfer", country: "KZ" },
    { kind: "prodamus", country: null },
    { kind: "robokassa", country: null },
  ],
  home: "KZ",
  physical: false,
};
const handover = { pickup: true, delivery: false, zones: [], dates: [], today: "2026-12-07" };
const tenant = { vertical: "courses" } as never;

describe("способы оплаты на карточке — только рабочие", () => {
  it("выключенный шлюз и сбой проверки прячут кнопку, перевод остаётся", async () => {
    const live = await liveMethods(facts, async (kind) => {
      if (kind === "prodamus") throw new Error("настройки не прочитались");
      return false;
    });
    const shop = buttonShop(tenant, live, handover);
    expect(shop.payMethods.map((m) => m.id)).toEqual(["transfer"]);
    expect(shop.payFor).toEqual({ KZ: ["transfer"] });
  });

  it("включённый шлюз остаётся на карточке", async () => {
    const live = await liveMethods(facts, async (kind) => kind === "prodamus");
    const shop = buttonShop(tenant, live, handover);
    expect(shop.payFor?.KZ).toEqual(["transfer", "prodamus"]);
  });
});

describe("подписи способов оплаты (33.3)", () => {
  it("ни один способ не показывается покупателю сырым ключом", async () => {
    const kinds = ["transfer", "apipay", "prodamus", "robokassa", "stripe", "nowpayments"];
    const shop = buttonShop(
      tenant,
      { methods: kinds.map((kind) => ({ kind, country: null })), home: "KZ", physical: false },
      handover,
    );
    for (const m of shop.payMethods)
      for (const label of Object.values(m.label)) expect(kinds).not.toContain(label);
  });
});

describe("модули тарифа доходят до хода покупателя", () => {
  it("buttonShop несёт модули магазина: ход по ним закрывает промокод, трек, воронки", () => {
    const facts: V4ShopFacts = { methods: [], home: "KZ", physical: false };
    const handover = { pickup: false, delivery: false, zones: [], dates: [], today: "2026-12-07" };
    const modules = { coupons: false, order_status: true } as const;
    expect(buttonShop({ vertical: "shop", modules } as never, facts, handover).modules).toEqual(
      modules,
    );
  });
});
