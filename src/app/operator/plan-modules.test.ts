import { beforeEach, describe, expect, it, vi } from "vitest";
import { asPlanned } from "../../../tests/planned-module";
import { MODULE_KEYS } from "@/core/modules/registry";
import { planModules } from "@/core/plans/plans";
import { tenantFromRow, type TenantRow } from "@/core/tenant/directory";

/**
 * Оператор и модули клиента на плане. Модули клиента v2 на плане справочник
 * выводит из плана (core/tenant/directory), поэтому здесь проверяется, что
 * это не обходит запреты панели: модуль из плана выключается только сменой
 * плана, сверх плана — через «сохранённые» (billing.grandfathered).
 */
let row: TenantRow;

function patch(target: Record<string, unknown>, p: Record<string, unknown>) {
  for (const [k, v] of Object.entries(p)) {
    const prev = target[k];
    target[k] =
      v && typeof v === "object" && !Array.isArray(v) && prev && typeof prev === "object"
        ? { ...(prev as object), ...(v as object) }
        : v;
  }
}

vi.mock("@/core/tenant/resolve.server", () => ({
  tenantDirectory: async () => [tenantFromRow(row)],
  invalidateTenantDirectory: () => {},
  patchTenantSettings: async (_id: string, p: Record<string, unknown>) =>
    patch(row.settings as Record<string, unknown>, p),
}));
vi.mock("@/core/db/client.server", () => ({
  serviceDb: () => ({
    from: () => ({
      update: (v: { modules?: unknown }) => ({
        eq: async () => {
          if (v.modules) row = { ...row, modules: v.modules as TenantRow["modules"] };
          return { error: null };
        },
      }),
    }),
  }),
}));
vi.mock("./operator.server", () => ({ logEvent: async () => {} }));

const { adoptSuggestedPlan, setPlan, startTrial, toggleModuleOnPlan } =
  await import("./plans.server");
const payments: unknown[] = [];
vi.mock("./billing.server", () => ({
  addPayment: async (_id: string, p: unknown) => void payments.push(p),
}));

function client(
  plan: string | null,
  modules: Record<string, boolean> = { shop: true, courses: false },
) {
  row = {
    id: "b",
    bot_name: "Магазин",
    status: "active",
    vertical: "digital",
    // Флаги записаны, когда курсы были «в разработке».
    modules,
    settings: { served_by: "v2", billing: plan ? { plan } : {} },
    paused_message: null,
    owner_telegram_id: null,
    app_url: null,
    archived_at: null,
    bot_token: null,
  } as unknown as TenantRow;
}
const current = () => tenantFromRow(row);

describe("оператор и модули клиента на плане", () => {
  beforeEach(() => client("digital.pro"));

  it("модуль из плана выключить нельзя — и вывод из плана этого не обходит", async () => {
    expect(current().modules.courses).toBe(true);
    await expect(toggleModuleOnPlan(current(), "courses", false, "op")).rejects.toThrow(
      /смените план/,
    );
    expect(current().modules.courses).toBe(true);
  });

  it("сверх плана: включение и выключение через сохранённые", async () => {
    client("digital.basic");
    expect(current().modules.courses).toBe(false);
    await toggleModuleOnPlan(current(), "courses", true, "op");
    expect(current().settings.billing?.grandfathered).toContain("courses");
    expect(current().modules.courses).toBe(true);
    await toggleModuleOnPlan(current(), "courses", false, "op");
    expect(current().settings.billing?.grandfathered).not.toContain("courses");
    expect(current().modules.courses).toBe(false);
  });

  it("модуль «в разработке» не включается и сверх плана", async () => {
    await asPlanned("kaspi_pay", async () => {
      await expect(toggleModuleOnPlan(current(), "kaspi_pay", true, "op")).rejects.toThrow(
        /не реализован/,
      );
      expect(current().modules.kaspi_pay).toBe(false);
    });
  });
});

describe("канал на выбор в Pro", () => {
  it("оператор ставит WhatsApp вместо Instagram; смена срока выбор не сбрасывает", async () => {
    client("digital.pro", { shop: true, instagram: true, dm_shop: true });
    await setPlan("b", { tier: "pro", period: "month", addons: [], pro_channel: "whatsapp" }, "op");
    const channels = { whatsapp: true, wa_shop: true, instagram: false, dm_shop: false };
    expect(current().modules).toMatchObject(channels);
    expect(current().settings.billing?.grandfathered).toEqual([]);
    await setPlan("b", { tier: "pro", period: "year", addons: [] }, "op");
    expect(current().modules).toMatchObject(channels);
    // Выбранный канал входит в план: выключить его отдельно нельзя.
    await expect(toggleModuleOnPlan(current(), "whatsapp", false, "op")).rejects.toThrow(
      /смените план/,
    );
  });
});

describe("любое назначение плана сохраняет купленное сверх него", () => {
  // Сверх Pro цифровых товаров: Instagram с версии 2 входит в Pro, поэтому покупка — витрина.
  const bought = {
    shop: true,
    web_storefront: true,
    whatsapp: true,
    wa_shop: true,
    referral: true,
  };
  const kept = () => current().settings.billing?.grandfathered ?? [];

  it("выбор плана оператором (в том числе тот же план)", async () => {
    client("digital.pro", bought);
    await setPlan("b", { tier: "pro", period: "month", addons: [] }, "op");
    expect(kept()).toEqual(expect.arrayContaining(["web_storefront", "wa_shop", "referral"]));
    expect(row.modules).toMatchObject({ web_storefront: true, wa_shop: true, referral: true });
  });

  it("первый план после переезда и пробный период", async () => {
    client(null, bought);
    await setPlan("b", { tier: "basic", period: "month", addons: [] }, "op");
    expect(kept()).toEqual(expect.arrayContaining(["web_storefront", "wa_shop", "referral"]));
    client(null, bought);
    await startTrial("b", "op");
    expect(kept()).toEqual(expect.arrayContaining(["web_storefront", "wa_shop", "referral"]));
    expect(current().modules.web_storefront).toBe(true);
  });

  it("переход на подобранный план", async () => {
    client(null, bought);
    await adoptSuggestedPlan("b", "op");
    expect(current().modules).toMatchObject({
      web_storefront: true,
      wa_shop: true,
      referral: true,
    });
  });

  it("понижение плана выключает модули прежнего плана, но не купленные", async () => {
    client("digital.pro", bought);
    const proOnly = MODULE_KEYS.find(
      (k) => planModules("digital", "pro").has(k) && !planModules("digital", "basic").has(k),
    )!;
    row = { ...row, modules: { ...bought, [proOnly]: true } };
    await setPlan("b", { tier: "basic", period: "month", addons: [] }, "op");
    expect(current().modules[proOnly]).toBe(false);
    expect(current().modules.web_storefront).toBe(true);
  });
});

describe("пробный период нового магазина", () => {
  /** Бесплатные модули, с которыми регистрация создаёт магазин: «Склад» без «Остатков». */
  const fresh = { shop: true, giveaways: true, profit: true, bundles: true, warehouse: true };

  it("включается целиком: срок записан, «Склад» без «Остатков» не мешает (PULSE, 24.12)", async () => {
    client(null, fresh);
    payments.length = 0;
    await startTrial("b", "signup");
    expect(payments).toHaveLength(1);
    expect(current().settings.billing?.grandfathered).toEqual(
      expect.arrayContaining(["giveaways", "bundles"]),
    );
    expect(current().settings.billing?.grandfathered).not.toContain("warehouse");
    expect(row.modules).toMatchObject({ instagram: true, vip: true, warehouse: false });
  });

  it("магазин с застрявшим «Складом» в сохранённых можно перевести на план", async () => {
    client("digital.pro", fresh);
    row.settings = {
      served_by: "v2",
      billing: { plan: "digital.pro", trial_until: "2026-12-30", grandfathered: ["warehouse"] },
    } as unknown as TenantRow["settings"];
    await setPlan("b", { tier: "pro", period: "month", addons: [] }, "op");
    expect(row.modules).toMatchObject({ instagram: true, warehouse: false });
  });

  it("«Склад» вместе с «Остатками» сохраняется, как любой купленный модуль", async () => {
    client(null, { ...fresh, stock: true });
    await startTrial("b", "op");
    expect(row.modules).toMatchObject({ warehouse: true, stock: true });
  });
});
