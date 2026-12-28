import { describe, expect, it } from "vitest";
import { verifyResultSignature, verifySuccessSignature } from "./robokassa";
import { verifyStripeSignature } from "./stripe";
import { verifyIpn } from "./nowpayments";
import { parsePhpForm } from "./prodamus";

describe("проверка подписей платежей на многобайтовом UTF-8 (без RangeError 500)", () => {
  it("Robokassa возвращает false вместо RangeError на 32 символах кириллицы", () => {
    const utf8Sig = "Я".repeat(32); // UTF-16 length === 32, UTF-8 byte length === 64
    expect(
      verifyResultSignature({
        outSum: "1000.00",
        invId: "42",
        signature: utf8Sig,
        pass2: "secret",
        shp: [],
      }),
    ).toBe(false);
    expect(
      verifySuccessSignature({
        outSum: "1000.00",
        invId: "42",
        signature: utf8Sig,
        pass1: "secret",
        shp: [],
      }),
    ).toBe(false);
  });

  it("Stripe возвращает false вместо RangeError на 64 символах кириллицы", () => {
    const now = 1_700_000_000;
    const utf8Sig = "я".repeat(64); // UTF-16 length === 64, UTF-8 byte length === 128
    expect(verifyStripeSignature("{}", `t=${now},v1=${utf8Sig}`, "whsec_test", now)).toBe(false);
  });

  it("NOWPayments возвращает false вместо RangeError на 128 символах кириллицы", () => {
    const utf8Sig = "я".repeat(128); // UTF-16 length === 128, UTF-8 byte length === 256
    expect(verifyIpn('{"payment_status":"finished"}', utf8Sig, "ipn_secret")).toBe(false);
  });

  it("parsePhpForm отклоняет __proto__, constructor и prototype без загрязнения Object.prototype", () => {
    expect(() => parsePhpForm("__proto__[polluted]=1")).toThrow();
    expect(() => parsePhpForm("a[constructor][prototype][x]=1")).toThrow();
    expect(() => parsePhpForm("a[prototype][y]=1")).toThrow();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(({} as Record<string, unknown>).x).toBeUndefined();
    expect(({} as Record<string, unknown>).y).toBeUndefined();
  });
});
