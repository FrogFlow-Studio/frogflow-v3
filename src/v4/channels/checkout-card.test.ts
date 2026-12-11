import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  emptyDraft,
  parseDate,
  parsePhone,
  pressCheckout,
  typeCheckout,
  typeDate,
  type CheckoutShop,
} from "./checkout-card";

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
    expect(view.card.text).toBe("Напишите адрес доставки одним сообщением.");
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
    view = typeCheckout(view.draft, "Абая 1", physical);
    expect(view.done).toBe(false);
    expect(view.draft.address).toBe("Абая 1");
    expect(view.card.text).toBe("Напишите телефон для курьера.");
    view = typeCheckout(view.draft, "+7 (701) 123-45-67", physical);
    expect(view.draft.phone).toBe("+77011234567");
    expect(view.card.text).toContain("Пожелание к букету");
    view = typeCheckout(view.draft, "открытка маме", physical);
    expect(view.done).toBe(true);
    expect(view.draft.address).toBe("Абая 1");
    expect(view.draft.note).toBe("открытка маме");
    expect(view.draft.urgency).toBe("later");
    expect(view.draft.slot).toBe("evening");
  });

  it("дата словами на шаге даты: из списка — принята, не из списка — просьба выбрать (11.7)", () => {
    const week = shop({
      physical: true,
      dates: ["2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28"],
      minDate: "2026-12-24",
    });
    let view = pressCheckout(emptyDraft(), "lang:ru", week);
    view = pressCheckout(view.draft, "pay:kaspi", week);
    view = pressCheckout(view.draft, "get:pickup", week);
    expect(view.card.text).toBe("Дата");
    // Не дата — фраза идёт дальше (null), шаг не меняется.
    expect(typeDate(view.draft, "когда можно?", week)).toBeNull();
    const missing = typeDate(view.draft, "30.12", week)!;
    expect(missing.draft.date).toBeNull();
    expect(missing.card.text).toContain("Этой даты нет в списке");
    const typed = typeDate(view.draft, "27.12", week)!;
    expect(typed.draft.date).toBe("2026-12-27");
    expect(typed.done).toBe(true);
    // Не на шаге даты — не трогаем (например, адрес «12.5» не дата).
    expect(typeDate(typed.draft, "28.12", week)).toBeNull();
  });

  it("дата читается из «24.12», «24.12.2026», «24/12/26», «2026-12-24»; несуществующей нет", () => {
    expect(parseDate("24.12", "2026-12-20")).toBe("2026-12-24");
    expect(parseDate("24.12.2026", "2026-12-20")).toBe("2026-12-24");
    expect(parseDate("24/12/26", "2026-12-20")).toBe("2026-12-24");
    expect(parseDate("2026-12-24", "2026-12-20")).toBe("2026-12-24");
    // Без года и уже прошло — ближайший будущий год.
    expect(parseDate("05.01", "2026-12-20")).toBe("2027-01-05");
    expect(parseDate("31.02", "2026-12-20")).toBeNull();
    expect(parseDate("13.13", "2026-12-20")).toBeNull();
    expect(parseDate("завтра", "2026-12-20")).toBeNull();
  });

  it("человек открывает дело, кнопки оплаты остаются", () => {
    const view = pressCheckout(emptyDraft(), "human", shop());
    expect(view.handoff).toBe(true);
    expect(view.card.buttons.some((b) => b.data.startsWith("lang:"))).toBe(true);
  });

  it("в исходнике нет режимов awaiting_", () => {
    const src = readFileSync("src/v4/channels/checkout-card.ts", "utf8");
    expect(src).not.toMatch(/awaiting_/);
  });
});

describe("телефон для курьера и пожелание к букету (разбор 11.5)", () => {
  const goods = shop({ physical: true, zones: [], handover: ["delivery"] });

  function toPhone(over: CheckoutShop = goods) {
    let view = pressCheckout(emptyDraft(), "lang:ru", over);
    view = pressCheckout(view.draft, "pay:kaspi", over);
    if (over.flowers) view = pressCheckout(view.draft, "urgent:today", over);
    else view = pressCheckout(view.draft, "date:2026-12-01", over);
    return typeCheckout(view.draft, "Абая 1, кв 5", over);
  }

  it("номер разбирается: «+» и 7–15 цифр, пробелы и скобки убираются", () => {
    expect(parsePhone("8 701 123 45 67")).toBe("87011234567");
    expect(parsePhone("+998 (90) 123-45-67")).toBe("+998901234567");
    expect(parsePhone("12345")).toBeNull();
    expect(parsePhone("звоните на 8701")).toBeNull();
    expect(parsePhone("+1234567890123456")).toBeNull();
  });

  it("доставка без телефона не оформляется: неверный номер — просьба написать цифрами", () => {
    let view = toPhone();
    expect(view.needText).toBe(true);
    expect(view.done).toBe(false);
    view = typeCheckout(view.draft, "позвоните мне", goods);
    expect(view.done).toBe(false);
    expect(view.draft.phone).toBeNull();
    expect(view.card.text).toBe(
      "Не похоже на номер. Напишите телефон цифрами, например +7 701 123 45 67.\n\nНапишите телефон для курьера.",
    );
    view = typeCheckout(view.draft, "87011234567", goods);
    expect(view.done).toBe(true);
    expect(view.draft.phone).toBe("87011234567");
  });

  it("«Назад» с готовой карточки снимает телефон, потом адрес", () => {
    let view = typeCheckout(toPhone().draft, "87011234567", goods);
    view = pressCheckout(view.draft, "back", goods);
    expect(view.draft.phone).toBeNull();
    expect(view.draft.address).toBe("Абая 1, кв 5");
    view = pressCheckout(view.draft, "back", goods);
    expect(view.draft.address).toBeNull();
    expect(view.draft.date).toBe("2026-12-01");
  });

  it("самовывоз телефона не спрашивает", () => {
    const pickup = shop({ physical: true, zones: [], handover: ["pickup"] });
    let view = pressCheckout(emptyDraft(), "lang:ru", pickup);
    view = pressCheckout(view.draft, "pay:kaspi", pickup);
    view = pressCheckout(view.draft, "date:2026-12-01", pickup);
    expect(view.done).toBe(true);
    expect(view.draft.phone).toBeNull();
  });

  it("цветы: пожелание можно пропустить кнопкой, «Назад» возвращает к нему", () => {
    const flowers = shop({
      physical: true,
      flowers: true,
      zones: [],
      handover: ["delivery"],
      minDate: "2026-12-09",
    });
    let view = typeCheckout(toPhone(flowers).draft, "+77011234567", flowers);
    expect(view.card.buttons.map((b) => b.data)).toContain("note:none");
    view = pressCheckout(view.draft, "note:none", flowers);
    expect(view.done).toBe(true);
    expect(view.draft.note).toBe("");
    view = pressCheckout(view.draft, "back", flowers);
    expect(view.draft.note).toBeNull();
    expect(view.draft.phone).toBe("+77011234567");
    view = pressCheckout(view.draft, "back", flowers);
    expect(view.draft.phone).toBeNull();
  });

  it("на 4 языках есть шаги телефона и пожелания", () => {
    for (const lang of ["ru", "kk", "en", "uz"]) {
      let view = pressCheckout(emptyDraft(), `lang:${lang}`, goods);
      view = pressCheckout(view.draft, "pay:kaspi", goods);
      view = pressCheckout(view.draft, "date:2026-12-01", goods);
      view = typeCheckout(view.draft, "Abay 1", goods);
      expect(view.needText).toBe(true);
      expect(view.card.text.length).toBeGreaterThan(10);
      expect(view.card.text).not.toBe("phone");
    }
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
