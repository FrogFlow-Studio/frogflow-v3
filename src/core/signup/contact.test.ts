import { describe, expect, it } from "vitest";
import { signupContact } from "./contact";

describe("контакт при регистрации: телефон или Telegram", () => {
  it("принимает телефон в разной записи и оставляет как ввели, без лишних пробелов", () => {
    expect(signupContact("+7 747 167 80 56")).toBe("+7 747 167 80 56");
    expect(signupContact("  87471678056 ")).toBe("87471678056");
    expect(signupContact("+7 (705) 668-27-51")).toBe("+7 (705) 668-27-51");
    expect(signupContact("+996 555 123 456")).toBe("+996 555 123 456");
  });
  it("принимает @username и ссылку t.me, ссылку приводит к @username", () => {
    expect(signupContact("@VLD009")).toBe("@VLD009");
    expect(signupContact("https://t.me/frog_shop")).toBe("@frog_shop");
    expect(signupContact("t.me/frog_shop")).toBe("@frog_shop");
  });
  it("отказывает пустому и тому, по чему не связаться", () => {
    expect(signupContact(undefined)).toBeNull();
    expect(signupContact("   ")).toBeNull();
    expect(signupContact("F3s-38s-3Vp-Tf8")).toBeNull();
    expect(signupContact("12345")).toBeNull();
    expect(signupContact("@ab")).toBeNull();
    expect(signupContact("напишите в директ")).toBeNull();
  });
});
