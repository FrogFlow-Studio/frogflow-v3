import { describe, expect, it } from "vitest";
import { ADMIN_CATALOG, OPERATOR_CATALOG } from "@/app/assistant/catalog.gen";
import { confirmKind, isClosed } from "./policy";

const all = [...ADMIN_CATALOG, ...OPERATOR_CATALOG];
const byName = (name: string) => all.find((e) => e.name === name)!;
// Имена уникальны в своей области; в двух областях одно имя — disconnectZernioAccountFn.

describe("«Да» только в 4 случаях (Яков 29.11)", () => {
  it.each([
    ["deleteProductFn", "delete"],
    ["deletePromoCodeFn", "delete"],
    ["createBroadcastFn", "broadcast"],
    ["broadcastToOwnersFn", "broadcast"],
    ["refundOrderFn", "money"],
    ["adjustAiBalanceFn", "money"],
    ["savePaymentMethodFn", "requisites"],
    ["setPayoutRequisitesFn", "requisites"],
  ])("%s → %s", (name, kind) => {
    expect(confirmKind(byName(name))).toBe(kind);
  });

  it.each(["saveProductFn", "savePromoCodeFn", "orderNoteFn", "saveBotTextFn", "setPlanFn"])(
    "%s — без «Да»",
    (name) => {
      expect(confirmKind(byName(name))).toBeNull();
    },
  );

  it("чтение никогда не спрашивает «Да»", () => {
    for (const e of all.filter((x) => x.method === "GET")) expect(confirmKind(e)).toBeNull();
  });

  it("вход, пароли, 2FA, другой магазин, закрытие магазина и сам помощник закрыты", () => {
    for (const name of [
      "adminLogin",
      "adminLogout",
      "switchShopFn",
      "deleteShopFn",
      "acceptStaffInviteFn",
      "createApiKeyFn",
      "shopAssistantAskFn",
      "shopAssistantYesFn",
      "operatorLogin",
      "disableTwoFactorFn",
      "setAdminCredentialsFn",
    ])
      expect(isClosed(byName(name)), name).toBe(true);
    expect(isClosed(byName("saveProductFn"))).toBe(false);
  });
});

describe("списки политики не устарели", () => {
  it("каждое имя есть в каталоге", async () => {
    const { POLICY_NAMES, POLICY_FILES } = await import("./policy");
    const names = new Set(all.map((e) => e.name));
    expect(POLICY_NAMES.filter((n) => !names.has(n))).toEqual([]);
    const files = new Set(all.map((e) => e.file));
    // Модуль помощника оператора появится шагом 3.
    expect(
      POLICY_FILES.filter((f) => !files.has(f) && f !== "operator/operator-assistant.functions"),
    ).toEqual([]);
  });
});
