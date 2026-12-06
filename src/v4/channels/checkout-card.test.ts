import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { emptyDraft, pressCheckout, typeCheckout, type CheckoutShop } from "./checkout-card";

const shop = (over: Partial<CheckoutShop> = {}): CheckoutShop => ({
  physical: false,
  flowers: false,
  countries: [
    { id: "KZ", label: { ru: "Казахстан", kk: "Қазақстан", en: "Kazakhstan", uz: "Qozog'iston" } },
  ],
  payMethods: [{ id: "kaspi", label: { ru: "Kaspi", kk: "Kaspi", en: "Kaspi", uz: "Kaspi" } }],
  zones: [{ id: "center", label: { ru: "Центр", kk: "Орталық", en: "Centre", uz: "Markaz" } }],
  dates: ["2026-12-01", "2026-11-01"],
  minDate: "2026-12-01",
  ...over,
});

describe("оформление кнопками", () => {
  it("цифровой товар: язык, страна, оплата — и больше печатать не нужно", () => {
    const two = shop({
      countries: [
        {
          id: "KZ",
          label: { ru: "Казахстан", kk: "Қазақстан", en: "Kazakhstan", uz: "Qozog'iston" },
        },
        { id: "RU", label: { ru: "Россия", kk: "Ресей", en: "Russia", uz: "Rossiya" } },
      ],
    });
    let view = pressCheckout(emptyDraft(), "lang:en", two);
    expect(view.card.text).toBe("Country");
    view = pressCheckout(view.draft, "country:KZ", two);
    view = pressCheckout(view.draft, "pay:kaspi", shop());
    expect(view.done).toBe(true);
    expect(view.needText).toBe(false);
    const ignored = typeCheckout(view.draft, "улица 1", shop());
    expect(ignored.draft.address).toBeNull();
  });

  it("страна оплаты одна — шаг страны пропускается, «Назад» с оплаты оставляет язык", () => {
    let view = pressCheckout(emptyDraft(), "lang:kk", shop());
    expect(view.card.text).toBe("Төлем");
    expect(view.draft.country).toBe("KZ");
    expect(view.draft.lang).toBe("kk");
    view = pressCheckout(view.draft, "back", shop());
    expect(view.draft.lang).toBe("kk");
    expect(view.card.text).toBe("Ел");
    expect(view.card.buttons.map((b) => b.data)).toContain("country:KZ");
    expect(view.card.buttons.some((b) => b.data.startsWith("lang:"))).toBe(false);
    view = pressCheckout(view.draft, "back", shop());
    expect(view.draft.lang).toBeNull();
    expect(view.card.buttons.some((b) => b.data.startsWith("lang:"))).toBe(true);
  });

  it("цветы «сегодня»: дата — день магазина, даже если его нет в рабочих", () => {
    const flowers = shop({
      physical: true,
      flowers: true,
      dates: ["2026-12-20"],
      minDate: "2026-12-09",
      zones: [],
      handover: ["delivery"],
    });
    let view = pressCheckout(emptyDraft(), "lang:ru", flowers);
    view = pressCheckout(view.draft, "pay:kaspi", flowers);
    expect(view.card.text).toBe("Когда");
    view = pressCheckout(view.draft, "urgent:today", flowers);
    expect(view.draft.urgency).toBe("today");
    expect(view.draft.date).toBe("2026-12-09");
    expect(view.card.text).toBe("Напишите адрес и пожелание одним сообщением.");
    expect(view.card.buttons.some((b) => b.data.startsWith("date:"))).toBe(false);
    view = pressCheckout(view.draft, "back", flowers);
    expect(view.card.text).toBe("Когда");
    expect(view.draft.lang).toBe("ru");
    expect(view.draft.urgency).toBeNull();
  });

  it("доставка: дата не раньше срока, адрес — одно сообщение, цветы держат свои поля", () => {
    const physical = shop({ physical: true, flowers: true });
    let view = pressCheckout(emptyDraft(), "lang:ru", physical);
    view = pressCheckout(view.draft, "country:KZ", physical);
    view = pressCheckout(view.draft, "pay:kaspi", physical);
    view = pressCheckout(view.draft, "get:delivery", physical);
    view = pressCheckout(view.draft, "urgent:later", physical);
    view = pressCheckout(view.draft, "slot:evening", physical);
    view = pressCheckout(view.draft, "date:2026-11-01", physical);
    expect(view.draft.date).toBeNull();
    view = pressCheckout(view.draft, "date:2026-12-01", physical);
    view = pressCheckout(view.draft, "zone:center", physical);
    expect(view.needText).toBe(true);
    view = typeCheckout(view.draft, "Абая 1, открытка маме", physical);
    expect(view.done).toBe(true);
    expect(view.draft.address).toBe("Абая 1, открытка маме");
    expect(view.draft.urgency).toBe("later");
    expect(view.draft.slot).toBe("evening");
  });

  it("человек открывает дело, кнопки оплаты остаются", () => {
    const view = pressCheckout(emptyDraft(), "human", shop());
    expect(view.handoff).toBe(true);
    expect(view.card.buttons.some((b) => b.data.startsWith("lang:"))).toBe(true);
  });

  it("в исходнике нет режимов awaiting_", () => {
    const src = readFileSync("src/v4/channels/checkout-card.ts", "utf8");
    expect(src).not.toMatch(/awaiting_/);
    expect(src).not.toMatch(/step === "phone"|напишите номер/);
  });
});

describe("юр. документы на шаге оплаты (legal_docs, опись 03.12)", () => {
  const legal = {
    offer: "https://shop.example/s/demo/legal/offer",
    privacy: "https://shop.example/s/demo/legal/privacy",
  };

  it("опубликованы оферта и политика — на шаге оплаты строка согласия со ссылками, на 4 языках", () => {
    const want: Record<string, string> = {
      ru: "Оплачивая заказ, вы принимаете условия оферты",
      kk: "Тапсырысты төлей отырып, сіз оферта шарттарын",
      en: "By paying for the order you accept the terms of the offer",
      uz: "Buyurtma uchun to'lab, siz oferta shartlarini",
    };
    for (const lang of ["ru", "kk", "en", "uz"]) {
      const view = pressCheckout(emptyDraft(), `lang:${lang}`, shop({ legal }));
      expect(view.card.buttons.some((b) => b.data === "pay:kaspi")).toBe(true);
      expect(view.card.text).toContain(want[lang]);
      expect(view.card.text).toContain(legal.offer);
      expect(view.card.text).toContain(legal.privacy);
    }
  });

  it("только оферта — одна ссылка, без политики; после выбора оплаты строки нет", () => {
    const only = shop({ legal: { offer: legal.offer, privacy: null } });
    const view = pressCheckout(emptyDraft(), "lang:ru", only);
    expect(view.card.text).toBe(
      `Оплата\n\nОплачивая заказ, вы принимаете условия оферты (${legal.offer}).`,
    );
    const done = pressCheckout(view.draft, "pay:kaspi", only);
    expect(done.card.text).not.toContain("оферт");
  });

  it("документов нет — шаг оплаты как раньше", () => {
    expect(pressCheckout(emptyDraft(), "lang:ru", shop()).card.text).toBe("Оплата");
  });
});
