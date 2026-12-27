import { describe, expect, it } from "vitest";
import { addButton, setButtonWhen } from "@/core/builder/build/buttons";
import { removeStep } from "@/core/builder/build/edit";
import { hardIssues } from "@/core/builder/build/issues";
import { addStep, type StepKind } from "@/core/builder/build/palette";
import {
  buttonVars,
  conditionOps,
  removeColumn,
  removeTable,
  setSetting,
  stepSettings,
} from "@/core/builder/build/settings";
import { templateSpec } from "@/core/builder/build/templates";
import { varsBefore } from "@/core/builder/build/vars";
import { checkSpec } from "@/core/builder/check";
import type { BotSpec, Step } from "@/core/builder/spec";
import { MemoryStore, simChat } from "./sim";

const o = { utcOffset: "+05:00" };
const blank = () => templateSpec("blank", { locale: "ru", name: "Лавка", ...o });
const add = (s: BotSpec, kind: StepKind, after = "hello", slot = "button:new") =>
  addStep(s, after, slot, kind, o)!;
type Block = Extract<Step, { type: "block" }>;
const block = (s: BotSpec, name: string) =>
  Object.entries(s.steps).find(([, x]) => x.type === "block" && x.block === name) as [
    string,
    Block,
  ];
const set = (s: BotSpec, id: string, key: string, value: Parameters<typeof setSetting>[3]) => {
  const next = setSetting(s, id, key, value);
  if (!next) throw new Error(`не принял ${key}`);
  return next;
};

/** Каталог, за ним оплата, а потом между ними поставили расчёт. */
function shop() {
  const cart = add(blank(), "shop");
  const pay = add(cart.spec, "transfer", cart.last, cart.lastSlot);
  const terms = add(pay.spec, "terms", cart.last, cart.lastSlot);
  return { spec: terms.spec, terms: terms.id, pay: pay.id };
}

describe("оплата руками", () => {
  it("расчёт встаёт перед готовой оплатой: она берёт его итог, а убрали — прежнюю сумму", () => {
    const { spec, terms, pay } = shop();
    expect(spec.steps[terms]).toMatchObject({ params: { amount: "{order.total}" }, next: pay });
    expect(spec.steps[pay]).toMatchObject({ params: { amount: "{bill_1.now}" } });
    const back = removeStep(spec, terms)!;
    expect(back.steps[pay]).toMatchObject({ params: { amount: "{order.total}" } });
    expect(hardIssues(back)).toEqual([]);
  });

  it("в ту же оплату приходят другим путём: там сумма остаётся прежней", () => {
    const pay = add(blank(), "transfer");
    const spec = addButton(
      pay.spec,
      "hello",
      { ru: "Ещё", kk: "Тағы" },
      { kind: "go", to: pay.id },
    )!.spec;
    const slots = (spec.steps.hello as { buttons: Array<{ go?: string }> }).buttons;
    const first = slots.findIndex((b) => b.go === pay.id);
    const terms = add(spec, "terms", "hello", `button:${first}`);
    expect(terms.spec.steps[pay.id]).toMatchObject({ params: { amount: 5000 } });
    const to = (terms.spec.steps[terms.id] as { next: string }).next;
    expect(to).not.toBe(pay.id);
    expect(terms.spec.steps[to]).toMatchObject({ params: { amount: "{bill_1.now}" } });
    expect(hardIssues(terms.spec)).toEqual([]);
  });

  it("валюта у расчёта и счёта одна", () => {
    const { spec, terms, pay } = shop();
    const kgs = set(spec, terms, "currency", "KGS");
    expect(kgs.steps[pay]).toMatchObject({ params: { currency: "KGS" } });
    const uzs = set(kgs, pay, "currency", "UZS");
    expect(uzs.steps[terms]).toMatchObject({ params: { currency: "UZS" } });
  });

  it("скидка, промокод, чаевые и доставка, как их включил владелец, доходят до счёта", async () => {
    let { spec } = shop();
    const { terms } = shop();
    spec = set(spec, terms, "delivery", [
      { text: { ru: "Заберу", kk: "Аламын" }, price: 0 },
      { text: { ru: "Курьер", kk: "Курьер" }, price: 1000, ask: "address" },
    ]);
    spec = set(spec, block(spec, "shop.cart")[0], "storefront", false);
    spec = set(spec, terms, "discountPercent", 10);
    spec = set(spec, terms, "promo", true);
    spec = set(spec, terms, "tips", "5, 10");
    expect(setSetting(spec, terms, "tips", "много")).toBeNull();
    expect(setSetting(spec, terms, "delivery", [{ text: {}, price: -1 }])).toBeNull();
    expect(spec.tables.promo!.fields).toHaveProperty("until");
    // Таблица кодов нужна расчёту: её и её столбцы убрать нельзя.
    expect(removeTable(spec, "promo")).toBeNull();
    expect(removeColumn(spec, "promo", "percent")).toBeNull();
    expect(checkSpec(spec)).toMatchObject({ ok: true });
    const known = varsBefore(spec, block(spec, "pay.transfer")[0]).map((v) => v.ref);
    expect(known).toEqual(expect.arrayContaining(["bill_1.now", "bill_1.address", "bill_1.code"]));
    expect(known).not.toContain("bill_1.rest");

    const store = new MemoryStore({
      products: [{ name: "Ваза", price: 10000 }],
      promo: [{ code: "ЛЕТО", percent: 50, amount: null, limit: null, until: null }],
    });
    const chat = simChat(spec, { store, chatId: "1", now: () => new Date("2026-12-27T06:00:00Z") });
    await chat.command("start");
    await chat.press("Каталог");
    await chat.press("Ваза, 10 000 ₸");
    await chat.press("В корзину");
    await chat.press("🛒 Корзина (1)");
    await chat.press("Оформить заказ");
    await chat.send("+7 701 111 22 33");
    await chat.press("Курьер, 1 000 ₸");
    await chat.send("Абая 1, кв. 5");
    await chat.send("лето");
    await chat.press("10%");
    // 10 000 − 10 % = 9 000, промокод пополам 4 500, доставка 1 000, чаевые 450.
    expect((await store.listRows("invoices"))[0]).toMatchObject({ amount: 5950, code: "ЛЕТО" });
    expect((await store.listRows("orders"))[0]).toMatchObject({ address: "Абая 1, кв. 5" });
  });

  it("сертификат: таблица для него есть, владелец видит её и не может сломать", () => {
    const { spec, last } = add(blank(), "gift");
    const issue = spec.steps[last] as Block;
    expect(issue).toMatchObject({ block: "gift.issue", params: { table: "gifts" } });
    expect(removeTable(spec, "gifts")).toBeNull();
    expect(removeColumn(spec, "gifts", "left")).toBeNull();
    const days = set(spec, last, "giftDays", 90);
    expect(days.steps[last]).toMatchObject({ params: { days: 90 } });
    expect((set(days, last, "giftDays", null).steps[last] as Block).params).not.toHaveProperty(
      "days",
    );
    // Расчёт принимает сертификаты из той же таблицы.
    const cart = add(spec, "terms");
    const on = set(cart.spec, cart.id, "gifts", true);
    expect(on.steps[cart.id]).toMatchObject({ params: { gifts: "gifts" } });
    expect(Object.keys(on.tables)).toEqual(["gifts"]);
  });

  it("у карты выбирают кассу, у подписки Звёздами кассы и валюты нет", () => {
    const card = add(blank(), "card");
    const keys = (s: BotSpec, id: string) => stepSettings(s, id).map((x) => x.key);
    expect(keys(card.spec, card.id)).toEqual(expect.arrayContaining(["provider", "remindAfter"]));
    const one = set(card.spec, card.id, "provider", "robokassa");
    expect(one.steps[card.id]).toMatchObject({ params: { provider: "robokassa" } });
    expect((set(one, card.id, "provider", "").steps[card.id] as Block).params).not.toHaveProperty(
      "provider",
    );
    const club = add(blank(), "monthly");
    expect(keys(club.spec, club.id)).toEqual(["title", "amount", "description"]);
    expect(setSetting(club.spec, club.id, "amount", 10_001)).toBeNull();
    expect(checkSpec(club.spec)).toMatchObject({ ok: true });
  });

  it("кнопку можно показать только тем, кто платил", () => {
    expect(buttonVars(blank()).map((v) => v.name)).not.toContain("buyer.n");
    const { spec } = add(blank(), "transfer");
    const buyer = buttonVars(spec).find((v) => v.name === "buyer.n")!;
    expect(conditionOps(buyer)).toEqual(["gte", "lt"]);
    const next = setButtonWhen(spec, "hello", 0, { var: "buyer.n" })!;
    const when = (next.steps.hello as { buttons: Array<{ when?: unknown }> }).buttons[0]!.when;
    expect(when).toEqual({ var: "buyer", field: "n", op: "gte", value: 1 });
    expect(hardIssues(next)).toEqual([]);
  });
});
