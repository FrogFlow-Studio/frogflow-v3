import { describe, expect, it } from "vitest";
import { fakeDb } from "../../../tests/fake-db";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { setCustomerCountry, type Customer } from "./customers";

/** Смена страны покупателя из карточки: точечно, без затирания того, что пишет бот. */
function setup(state: Record<string, unknown>) {
  const db = fakeDb();
  db.tables.bot_users = [{ id: "u1", user_key: "tg_1", telegram_id: 1, state }];
  const ctx = { tenant: { id: "b" }, db } as unknown as TenantContext;
  const customer = { userKey: "tg_1", state: {} } as unknown as Customer;
  const current = () => db.tables.bot_users![0]!.state as Record<string, unknown>;
  return { ctx, customer, current };
}

describe("setCustomerCountry", () => {
  it("меняет страну и оставляет остальное состояние", async () => {
    const { ctx, customer, current } = setup({
      mode: "awaiting_email",
      locale: "kk",
      country_code: "RU",
      country_name: "Россия",
      cart_note: "x",
    });
    const next = await setCustomerCountry(ctx, customer, { code: "KZ", name: "Казахстан" });
    expect(current()).toEqual({
      mode: "awaiting_email",
      locale: "kk",
      country_code: "KZ",
      country_name: "Казахстан",
      cart_note: "x",
    });
    expect(next.state.country_code).toBe("KZ");
  });

  it("страны ещё не было — записывается", async () => {
    const { ctx, customer, current } = setup({ locale: "ru" });
    await setCustomerCountry(ctx, customer, { code: "KG", name: "Кыргызстан" });
    expect(current()).toMatchObject({
      locale: "ru",
      country_code: "KG",
      country_name: "Кыргызстан",
    });
  });
});
