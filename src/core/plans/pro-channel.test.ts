import { describe, expect, it } from "vitest";
import { calculate, quoteTier } from "./calculator";
import {
  availableAddons,
  billableAddons,
  effectiveModules,
  keptModules,
  missingRequirements,
  planModules,
} from "./plans";
import { PLAN_NICHES, hasProChannelChoice, parsePlan, proChannelOf } from "./registry";
import { monthlyRevenue } from "./revenue";
import { tenantFromRow, type TenantRow } from "@/core/tenant/directory";

/** Pro: один канал на выбор, Instagram или WhatsApp (решение Якова 23.12.2026). */
const CHOICE = ["confectionery", "digital", "courses"] as const;
const WA = { pro_channel: "whatsapp" } as const;

describe("канал на выбор в Pro", () => {
  it("выбор есть там, где Instagram входит с Pro, а WhatsApp с Business", () => {
    expect(PLAN_NICHES.filter(hasProChannelChoice)).toEqual([...CHOICE]);
  });

  it("без выбора — Instagram, как у действующих клиентов", () => {
    for (const n of CHOICE) {
      const m = effectiveModules(parsePlan(`${n}.pro`), undefined)!;
      expect([m.instagram, m.dm_shop, m.whatsapp, m.wa_shop], n).toEqual([
        true,
        true,
        false,
        false,
      ]);
    }
  });

  it("WhatsApp вместо Instagram: остальное в Pro то же, зависимости на месте", () => {
    for (const n of CHOICE) {
      const base = effectiveModules(parsePlan(`${n}.pro`), undefined)!;
      const m = effectiveModules(parsePlan(`${n}.pro`), WA)!;
      expect(m, n).toEqual({
        ...base,
        instagram: false,
        dm_shop: false,
        whatsapp: true,
        wa_shop: true,
      });
      expect(missingRequirements(m), n).toEqual([]);
    }
  });

  it("в Basic и Business выбор ничего не меняет; у цветов и консультанта его нет", () => {
    for (const n of PLAN_NICHES)
      for (const t of ["basic", "business"] as const)
        expect(effectiveModules(parsePlan(`${n}.${t}`), WA), `${n}.${t}`).toEqual(
          effectiveModules(parsePlan(`${n}.${t}`), undefined),
        );
    for (const n of ["flowers", "consultant_universal"] as const) {
      expect(planModules(n, "pro", undefined, undefined, "whatsapp")).toEqual(
        planModules(n, "pro"),
      );
      expect(proChannelOf(n, "pro", WA)).toBeNull();
    }
  });

  it("второй канал докупается, выбранный — нет ни в продаже, ни в счёте, ни в выручке", () => {
    expect(availableAddons("digital", "pro", "whatsapp")).toEqual(["instagram"]);
    expect(availableAddons("digital", "pro")).toEqual(["whatsapp"]);
    const both = ["whatsapp", "instagram"] as const;
    expect(billableAddons("digital", "pro", both, "whatsapp")).toEqual(["instagram"]);
    expect(billableAddons("digital", "pro", both)).toEqual(["whatsapp"]);
    expect(monthlyRevenue("digital.pro", { ...WA, addons: ["whatsapp"] })).toBe(19_900);
    expect(monthlyRevenue("digital.pro", { ...WA, addons: ["instagram"] })).toBe(24_900);
  });

  it("смена канала выключает прежний, а не сохраняет его бесплатно", () => {
    const pro = parsePlan("digital.pro");
    expect(keptModules(pro, undefined, effectiveModules(pro, undefined)!)).toEqual([]);
    expect(keptModules(pro, WA, effectiveModules(pro, WA)!)).toEqual([]);
  });

  it("выбор читается из настроек клиента, мусор — нет", () => {
    const row = (pro_channel: unknown) =>
      tenantFromRow({
        id: "t",
        bot_name: "t",
        status: "active",
        vertical: "digital",
        modules: {},
        settings: { served_by: "v2", billing: { plan: "digital.pro", pro_channel } },
      } as unknown as TenantRow);
    expect(row("whatsapp").settings.billing?.pro_channel).toBe("whatsapp");
    expect(row("whatsapp").modules).toMatchObject({ whatsapp: true, instagram: false });
    expect(row("telegram").settings.billing?.pro_channel).toBeUndefined();
    expect(row("telegram").modules).toMatchObject({ whatsapp: false, instagram: true });
  });

  it("калькулятор: один любой канал в Pro без доплаты, оба — плюс 5 000 ₸", () => {
    expect(quoteTier("digital", "pro", ["whatsapp"], false)).toMatchObject({
      included: ["whatsapp"],
      extra: [],
      monthly: 19_900,
    });
    expect(quoteTier("digital", "pro", ["instagram"], false).monthly).toBe(19_900);
    expect(quoteTier("digital", "pro", ["instagram", "whatsapp"], false).monthly).toBe(24_900);
    expect(calculate("digital", ["whatsapp"], false).recommended).toBe("basic");
  });
});
