import { describe, expect, it } from "vitest";
import { caseLinkOf, isPanelAction } from "./actions";
import { CASE_ACTIONS } from "./screens";

/** Кнопки дел на «Сегодня (v4)» (22.9): у каждой есть действие, переход или поле ответа. */
describe("кнопки дел ведут туда, где это делают", () => {
  it("переходы: заказ — всем, способы оплаты — владельцу, каналы — владельцу и администратору", () => {
    expect(caseLinkOf("open_order", "viewer")).toEqual({ to: "/admin/v4-orders" });
    expect(caseLinkOf("payment_settings", "owner")).toEqual({
      to: "/admin/v4-today",
      hash: "methods",
    });
    expect(caseLinkOf("payment_settings", "admin")).toBeNull();
    expect(caseLinkOf("check_channel", "admin")).toEqual({ to: "/admin/settings" });
    expect(caseLinkOf("check_channel", "manager")).toBeNull();
  });

  it("каждая кнопка что-то делает; «Пополнить» ждёт ИИ магазина v4", () => {
    // reply_buyer — поле ответа под делом (v4-case-row), top_up_ai — ИИ v4 выключен.
    const parked = new Set(["reply_buyer", "top_up_ai"]);
    const dead = CASE_ACTIONS.filter(
      (a) => !isPanelAction(a) && caseLinkOf(a, "owner") === null && !parked.has(a),
    );
    expect(dead).toEqual([]);
  });
});
