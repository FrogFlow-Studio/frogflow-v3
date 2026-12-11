import { describe, expect, it } from "vitest";
import {
  afterEdit,
  catalogCard,
  deliverPlan,
  fitButtons,
  lessonCard,
  moneyWord,
  orderCard,
  productCard,
  voiceCard,
} from "./card";

describe("карточка в чате", () => {
  it("товар: фото, цена, купить и назад; открыть — только если есть магазин", () => {
    const card = productCard({
      title: "Палитра",
      totalMinor: 170000,
      currency: "KZT",
      offerId: "ABCDEFGH",
      photoUrl: "https://cdn.test/p.jpg",
      productId: "11111111-1111-4111-8111-111111111111",
      shopBase: "https://shop.test/s/palette",
    });
    expect(card.photoUrl).toBe("https://cdn.test/p.jpg");
    expect(card.text).toContain("1700.00 KZT");
    expect(card.buttons.map((b) => b.label)).toEqual(["Купить", "Назад", "Открыть"]);
    expect(card.buttons[0]?.data).toBe("offer:ABCDEFGH");
    expect(card.buttons[2]?.webAppUrl).toContain("/p/");
    const chatOnly = productCard({
      title: "Палитра",
      totalMinor: 170000,
      currency: "KZT",
      offerId: "ABCDEFGH",
    });
    expect(chatOnly.photoUrl).toBeUndefined();
    expect(chatOnly.buttons.map((b) => b.label)).toEqual(["Купить", "Назад"]);
  });

  it("каталог страницей названий: номера по всему каталогу, в Direct — листать (9.8)", () => {
    const items = Array.from({ length: 14 }, (_, i) => ({
      id: `p${i + 1}`,
      title: `Товар ${i + 1}`,
    }));
    const second = catalogCard({ items, page: 1 });
    expect(second.text.split("\n").slice(0, 7)).toEqual([
      "2/3",
      "7. Товар 7",
      "8. Товар 8",
      "9. Товар 9",
      "10. Товар 10",
      "11. Товар 11",
      "12. Товар 12",
    ]);
    expect(second.buttons.map((b) => b.data)).toEqual([
      "open:p7",
      "open:p8",
      "open:p9",
      "open:p10",
      "open:p11",
      "open:p12",
      "nav:0",
      "nav:2",
    ]);
    expect(fitButtons("instagram", second.buttons).map((b) => b.data)).toEqual([
      "nav:0",
      "nav:2",
      "open:p7",
    ]);
    const last = catalogCard({ items, page: 9 });
    expect(last.text.split("\n").slice(0, 3)).toEqual(["3/3", "13. Товар 13", "14. Товар 14"]);
    expect(last.buttons.map((b) => b.data)).toEqual(["open:p13", "open:p14", "nav:1"]);
    expect(catalogCard({ items: [], page: 0 }).text).toBe("1/1\n—");
  });

  it("листание каталога правит то же сообщение", () => {
    const first = catalogCard({
      items: [
        { id: "a", title: "А" },
        { id: "b", title: "Б" },
      ],
      page: 0,
    });
    const next = deliverPlan(
      "telegram",
      catalogCard({
        items: [
          { id: "a", title: "А" },
          { id: "b", title: "Б" },
        ],
        page: 1,
      }),
      "91",
    );
    expect(deliverPlan("telegram", first, null).op).toBe("send");
    expect(next).toMatchObject({ op: "edit", messageId: "91" });
    expect(afterEdit("failed")).toBe("send_new");
    expect(afterEdit("unknown")).toBe("keep");
    expect(first.text).toContain("А");
  });

  it("Instagram и WhatsApp: не больше трёх кнопок и без окна Mini App", () => {
    const card = productCard({
      title: "Палитра",
      totalMinor: 100,
      currency: "KZT",
      offerId: "ABCDEFGH",
      productId: "11111111-1111-4111-8111-111111111111",
      shopBase: "https://shop.test/s/palette",
    });
    for (const channel of ["instagram", "whatsapp"] as const) {
      const sent = deliverPlan(channel, card, "91");
      expect(sent.op).toBe("send");
      if (sent.op === "send") {
        expect(sent.card.buttons.length).toBeLessThanOrEqual(3);
        expect(sent.card.buttons.some((b) => b.webAppUrl)).toBe(false);
        expect(sent.card.buttons.some((b) => b.data.startsWith("offer:"))).toBe(true);
      }
    }
    expect(fitButtons("instagram", card.buttons).length).toBeLessThanOrEqual(3);
  });

  it("карточка статуса с id правит то же сообщение в Instagram и WhatsApp", () => {
    const order = orderCard({
      no: 4,
      state: "unpaid",
      paidMinor: 0,
      dueMinor: 1000,
      currency: "KZT",
    });
    for (const channel of ["instagram", "whatsapp"] as const) {
      expect(deliverPlan(channel, order, "mid-1")).toMatchObject({
        op: "edit",
        messageId: "mid-1",
      });
      expect(deliverPlan(channel, order, null).op).toBe("send");
    }
    expect(deliverPlan("telegram", order, "91")).toMatchObject({ op: "edit", messageId: "91" });
  });

  it("кнопка карточки заказа ведёт в каталог и так и называется (10.6)", () => {
    for (const [lang, label] of [
      ["ru", "Каталог"],
      ["kk", "Каталог"],
      ["en", "Catalog"],
      ["uz", "Katalog"],
    ] as const) {
      const order = orderCard({
        no: 4,
        state: "unpaid",
        paidMinor: 0,
        dueMinor: 1000,
        currency: "KZT",
        lang,
      });
      const toCatalog = order.buttons.find((b) => b.data === "cart");
      expect(toCatalog?.label).toBe(label);
      expect(order.buttons.map((b) => b.label)).not.toContain("Корзина");
    }
  });

  it("задаток не называется оплачено, чужая валюта видна", () => {
    const partial = orderCard({
      no: 4,
      state: "partial",
      paidMinor: 5000,
      dueMinor: 5000,
      currency: "KZT",
      others: [{ currency: "USD", amountMinor: 100 }],
      step: "accepted",
    });
    expect(partial.text).toContain("Задаток");
    expect(partial.text).not.toContain("Оплачено");
    expect(partial.text).toContain("Осталось оплатить: 50.00 KZT");
    expect(partial.text).toContain("Пришло в другой валюте: 1.00 USD");
    expect(partial.text).toContain("Принят");
    expect(moneyWord("paid", "en")).toBe("Paid");
    const paid = orderCard({
      no: 4,
      state: "paid",
      paidMinor: 10000,
      dueMinor: 0,
      currency: "KZT",
    });
    expect(paid.text).toContain("Оплачено");
    expect(paid.text).not.toContain("Осталось оплатить");
    expect(paid.text.split("\n").some((line) => line.trim() === "0.00 KZT")).toBe(false);
  });

  it("голос и реакция заказ не создают, урок — карточка с кнопкой", () => {
    expect(voiceCard("kk").buttons).toEqual([]);
    expect(voiceCard("kk").text).toContain("мекенжай");
    expect(voiceCard().text).toContain("адрес");
    expect(voiceCard().text).not.toMatch(/offer:/);
    expect(lessonCard({ title: "Урок 1", lessonId: "L1" }).buttons[0]?.data).toBe("lesson:L1");
  });

  it("подписи карточки на ru, kk, en, uz", () => {
    const words = {
      ru: ["Купить", "Назад", "Открыть", "Не оплачено", "Задаток", "Оплачено", "Переплата"],
      kk: ["Сатып алу", "Артқа", "Ашу", "Төленбеген", "Алдын ала төлем", "Төленді", "Артық төлем"],
      en: ["Buy", "Back", "Open", "Unpaid", "Deposit", "Paid", "Overpaid"],
      uz: [
        "Sotib olish",
        "Orqaga",
        "Ochish",
        "To'lanmagan",
        "Oldindan to'lov",
        "To'landi",
        "Ortiqcha to'lov",
      ],
    } as const;
    for (const lang of ["ru", "kk", "en", "uz"] as const) {
      const product = productCard({
        title: "Палитра",
        totalMinor: 100,
        currency: "KZT",
        offerId: "ABCDEFGH",
        lang,
        productId: "11111111-1111-4111-8111-111111111111",
        shopBase: "https://shop.test/s/palette",
      });
      expect(product.buttons.map((b) => b.label)).toEqual(words[lang].slice(0, 3));
      const order = orderCard({
        no: 1,
        state: "unpaid",
        paidMinor: 0,
        dueMinor: 100,
        currency: "KZT",
        lang,
      });
      expect(order.text).toContain(words[lang][3]);
      expect(order.buttons.map((b) => b.data)).toEqual(["cart", "back", "human"]);
      expect(moneyWord("partial", lang)).toBe(words[lang][4]);
      expect(moneyWord("paid", lang)).toBe(words[lang][5]);
      expect(moneyWord("overpaid", lang)).toBe(words[lang][6]);
      expect(voiceCard(lang).text.length).toBeGreaterThan(10);
    }
  });
});
