import { describe, expect, it } from "vitest";
import {
  consultantOn,
  isConsultantVertical,
  isFlowersVertical,
  isCoursesVertical,
  isPhysicalShopVertical,
  verticalDef,
} from "./registry";

describe("ниши: витрина, физический чекаут и консультант, как в v1", () => {
  it("digital — магазин без физического чекаута", () => {
    expect(verticalDef("digital").mode).toBe("shop");
    expect(isPhysicalShopVertical("digital")).toBe(false);
  });

  it("confectionery — магазин с физическим чекаутом", () => {
    expect(verticalDef("confectionery").mode).toBe("shop");
    expect(isPhysicalShopVertical("confectionery")).toBe(true);
  });

  it("consultant — физические товары, но без чекаута кондитерской", () => {
    expect(verticalDef("consultant").defaultFulfillment).toBe("physical");
    expect(isConsultantVertical("consultant")).toBe(true);
    expect(isPhysicalShopVertical("consultant")).toBe(false);
  });

  it("flowers — магазин с физическим чекаутом и WhatsApp в мастере подключения", () => {
    expect(isPhysicalShopVertical("flowers")).toBe(true);
    expect(isFlowersVertical("flowers")).toBe(true);
    expect(verticalDef("flowers").suggestedModules).toContain("whatsapp");
  });

  it("courses — онлайн-школа: цифровой магазин с курсами и закрытым каналом", () => {
    expect(verticalDef("courses").mode).toBe("shop");
    expect(verticalDef("courses").defaultFulfillment).toBe("digital");
    expect(isPhysicalShopVertical("courses")).toBe(false);
    expect(isCoursesVertical("courses")).toBe(true);
    expect(verticalDef("courses").suggestedModules).toEqual(["courses", "vip", "manager_chat"]);
  });
});

describe("print3d — студия 3D-печати (3D simple)", () => {
  it("своя ниша: физическая, без подсказанных модулей, не консультант", () => {
    expect(verticalDef("print3d").title).toBe("Студия 3D-печати");
    expect(isConsultantVertical("print3d")).toBe(false);
    expect(verticalDef("print3d").suggestedModules).toEqual([]);
  });
});

describe("ИИ-консультант — отдельный продукт, не функция магазина (решение Якова 23.12.2026)", () => {
  it("у обычного магазина консультанта нет, даже если старый тумблер остался включён", () => {
    for (const v of ["digital", "courses", "confectionery", "flowers", "print3d"] as const) {
      expect(consultantOn(v, "true"), v).toBe(false);
      expect(consultantOn(v, null), v).toBe(false);
    }
  });

  it("у ниш консультанта включён по умолчанию, выключается тумблером", () => {
    for (const v of ["consultant", "consultant_universal"] as const) {
      expect(consultantOn(v, null), v).toBe(true);
      expect(consultantOn(v, "true"), v).toBe(true);
      expect(consultantOn(v, "false"), v).toBe(false);
    }
  });
});
