import { describe, expect, it } from "vitest";
import { parseDate, parseNumber, parsePhone, render } from "@/core/builder/engine";

describe("разбор ввода", () => {
  it("числа", () => {
    expect(parseNumber("12")).toBe(12);
    expect(parseNumber(" 1 500,5 ")).toBe(1500.5);
    expect(parseNumber("двенадцать")).toBeNull();
  });

  it("телефоны KZ, KG, UZ", () => {
    expect(parsePhone("+7 (701) 123-45-67")).toBe("+77011234567");
    expect(parsePhone("87011234567")).toBe("+77011234567");
    expect(parsePhone("+996 555 123 456")).toBe("+996555123456");
    expect(parsePhone("+998 90 123 45 67")).toBe("+998901234567");
    expect(parsePhone("12345")).toBeNull();
    expect(parsePhone("позвоните мне")).toBeNull();
  });

  it("даты", () => {
    expect(parseDate("25.12.2026")).toBe("2026-12-25");
    expect(parseDate("1/2/2027")).toBe("2027-02-01");
    expect(parseDate("2026-11-09")).toBe("2026-11-09");
    expect(parseDate("31.02.2026")).toBeNull();
    expect(parseDate("завтра")).toBeNull();
  });

  it("шаблоны", () => {
    expect(
      render("{name}, {service.name} за {service.price}", {
        name: "Аля",
        service: { name: "Стрижка", price: 5000 },
      }),
    ).toBe("Аля, Стрижка за 5000");
    expect(render("{missing}{name.x}", { name: "Аля" })).toBe("");
  });
});
