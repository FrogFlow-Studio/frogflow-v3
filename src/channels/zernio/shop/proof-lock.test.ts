import { describe, expect, it } from "vitest";
import type { DmButton } from "../api.server";
import { isLockedAction, linksText, lockButtons, type ProofLock } from "./proof-lock";
import { PROOF_LOCK_COPY } from "./proof-lock-copy";

const both: ProofLock = {
  orderId: 82,
  no: 82,
  links: { bot: "test_shop_bot", store: "https://app.test/s/test-shop" },
};
const none: ProofLock = { orderId: 82, no: 82, links: { bot: null, store: null } };

const pb = (payload: string): DmButton => ({ type: "postback", title: payload, payload });

describe("после чека скрывать каталог: что закрыто", () => {
  it("каталог, товар, корзина, оформление закрыты; заказы, баллы, оплата — нет", () => {
    for (const c of [
      "catalog",
      "CATALOG",
      "PROD:5",
      "CBUY:abc",
      "CART",
      "BUY:1",
      "CHECKOUT",
      "REORDER",
    ])
      expect(isLockedAction(c), c).toBe(true);
    for (const c of ["ORDERS", "orders", "POINTS", "LANG:ru", "PAY:82", null, undefined, ""])
      expect(isLockedAction(c), String(c)).toBe(false);
  });
});

describe("после чека скрывать каталог: кнопки", () => {
  it("в Instagram закрытые кнопки уходят, на их место — бот и сайт, не больше трёх", () => {
    const out = lockButtons([pb("ORDERS"), pb("CATALOG"), pb("CART")], both, "ru", "instagram");
    expect(out?.map((b) => b.title)).toEqual([
      "ORDERS",
      PROOF_LOCK_COPY.ru.botBtn,
      PROOF_LOCK_COPY.ru.storeBtn,
    ]);
    expect(out?.[1]).toMatchObject({ type: "url", url: "https://t.me/test_shop_bot" });
  });

  it("в WhatsApp ссылок-кнопок нет: закрытые просто убраны", () => {
    const out = lockButtons([pb("ORDERS"), pb("CATALOG")], both, "ru", "whatsapp");
    expect(out?.map((b) => b.title)).toEqual(["ORDERS"]);
  });

  it("ничего закрытого нет — кнопки те же", () => {
    const buttons = [pb("ORDERS"), pb("POINTS")];
    expect(lockButtons(buttons, both, "ru", "instagram")).toBe(buttons);
  });
});

describe("после чека скрывать каталог: строка про ссылки", () => {
  it("нет ни бота, ни сайта — пусто", () => {
    expect(linksText(none, "ru", true)).toBe("");
  });

  it("со ссылками текстом — адреса построчно, без стрелки", () => {
    const text = linksText(both, "ru", true);
    expect(text).toContain("https://t.me/test_shop_bot\nhttps://app.test/s/test-shop");
    expect(text).not.toContain("👇");
  });

  it("строки и подписи кнопок есть на всех четырёх языках, подписи не длиннее 20", () => {
    for (const locale of ["ru", "kk", "en", "uz"] as const) {
      const c = PROOF_LOCK_COPY[locale];
      expect(c.locked(7)).toContain("7");
      for (const v of [c.note, c.linksBoth, c.linksBot, c.linksStore])
        expect(v.length).toBeGreaterThan(0);
      expect(c.botBtn.length).toBeLessThanOrEqual(20);
      expect(c.storeBtn.length).toBeLessThanOrEqual(20);
    }
  });
});
