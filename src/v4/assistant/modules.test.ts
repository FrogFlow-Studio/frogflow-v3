import { describe, expect, it } from "vitest";
import { ASSISTANT_ACTIONS, moduleClosed, type ActionCtx } from "./actions";

/**
 * Действие помощника закрыто без модуля тарифа, как кнопка в панели (опись модулей
 * v3 против v4, 06.12): список пар «действие → модуль» держит эта проверка.
 */
const EXPECTED: Record<string, string> = {
  list_promos: "coupons",
  create_promo: "coupons",
  set_promo_active: "coupons",
  broadcast: "broadcasts",
  profit_by_currency: "profit",
  send_tracking: "order_status",
  hand_to_courier: "courier",
  product_links: "upsell",
  set_product_links: "upsell",
  issue_gift: "gift_certificates",
  redeem_gift: "gift_certificates",
  set_quiet_hours: "notify_in_bot",
  list_giveaways: "giveaways",
  create_giveaway: "giveaways",
  close_giveaway: "giveaways",
  draw_giveaway: "giveaways",
  reroll_giveaway: "giveaways",
};

describe("модули тарифа у помощника v4", () => {
  it.each(Object.entries(EXPECTED))("%s — только с модулем %s", (name, mod) => {
    const action = ASSISTANT_ACTIONS.find((a) => a.name === name);
    expect(action?.module).toBe(mod);
    const ctx = (modules: Record<string, boolean>) => ({ modules }) as unknown as ActionCtx;
    expect(moduleClosed(action!, ctx({}))).toBe(true);
    expect(moduleClosed(action!, ctx({ [mod]: true }))).toBe(false);
  });
});
