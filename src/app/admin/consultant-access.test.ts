import { describe, expect, it } from "vitest";
import { requireConsultant } from "./consultant-access";

describe("настройки консультанта", () => {
  it("магазину отказ с понятной причиной, клиенту-консультанту — можно", () => {
    expect(() => requireConsultant("digital")).toThrow("отдельный продукт");
    expect(() => requireConsultant("flowers")).toThrow("отдельный продукт");
    expect(() => requireConsultant("consultant")).not.toThrow();
    expect(() => requireConsultant("consultant_universal")).not.toThrow();
  });
});
