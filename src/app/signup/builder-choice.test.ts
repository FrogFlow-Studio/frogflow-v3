import { describe, expect, it } from "vitest";
import { signupChoice } from "./builder-choice";

describe("регистрация «Свой бот»", () => {
  it("пункт открыт: цифровая ниша и раздел конструктора", () => {
    expect(signupChoice("flowers", true, true)).toEqual({ vertical: "digital", builder: true });
  });
  it("пункт закрыт: обычная регистрация в выбранной нише", () => {
    expect(signupChoice("flowers", true, false)).toEqual({ vertical: "flowers", builder: false });
    expect(signupChoice("flowers", false, true)).toEqual({ vertical: "flowers", builder: false });
  });
  it("товар не из списка: цифровая ниша и вид товара; «Свой бот» важнее", () => {
    expect(signupChoice("digital", false, true, "clothing")).toEqual({
      vertical: "digital",
      builder: false,
      goods: "clothing",
    });
    expect(signupChoice("digital", true, true, "other")).toEqual({
      vertical: "digital",
      builder: true,
    });
    expect(signupChoice("flowers", false, true, "weapons")).toEqual({
      vertical: "flowers",
      builder: false,
    });
  });
});
