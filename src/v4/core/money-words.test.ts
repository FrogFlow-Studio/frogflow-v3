import { describe, expect, it } from "vitest";
import { amountInWords, parseVatRate, vatIncluded } from "./money-words";

describe("сумма прописью (вопрос 10)", () => {
  it("русский: род, падежи тысяч и валюты", () => {
    expect(amountInWords(2_000_000, "KZT", "ru")).toBe("Двадцать тысяч тенге 00 тиынов");
    expect(amountInWords(2_150_001, "KZT", "ru")).toBe(
      "Двадцать одна тысяча пятьсот тенге 01 тиын",
    );
    expect(amountInWords(102_300, "RUB", "ru")).toBe("Одна тысяча двадцать три рубля 00 копеек");
    expect(amountInWords(1_252, "RUB", "ru")).toBe("Двенадцать рублей 52 копейки");
    expect(amountInWords(200_000_000, "KZT", "ru")).toBe("Два миллиона тенге 00 тиынов");
    expect(amountInWords(0, "USD", "ru")).toBe("Ноль долларов США 00 центов");
    expect(amountInWords(12_345, "GBP", "ru")).toBe("Сто двадцать три GBP 45");
  });

  it("казахский, узбекский, английский", () => {
    expect(amountInWords(2_000_000, "KZT", "kk")).toBe("Жиырма мың теңге 00 тиын");
    expect(amountInWords(123_500, "KZT", "kk")).toBe("Мың екі жүз отыз бес теңге 00 тиын");
    expect(amountInWords(100_000, "KZT", "kk")).toBe("Мың теңге 00 тиын");
    expect(amountInWords(2_150_000, "UZS", "uz")).toBe("Yigirma bir ming besh yuz so'm 00 tiyin");
    expect(amountInWords(2_150_001, "USD", "en")).toBe(
      "Twenty-one thousand five hundred US dollars 01 cent",
    );
    expect(amountInWords(100, "EUR", "en")).toBe("One euro 00 cents");
  });

  it("НДС в том числе и ставка из настройки", () => {
    expect(vatIncluded(112_000, 12)).toBe(12_000);
    expect(vatIncluded(112_000, 0)).toBe(0);
    expect(parseVatRate("")).toBeNull();
    expect(parseVatRate("12")).toBe(12);
    expect(parseVatRate("12,5")).toBe(12.5);
    expect(parseVatRate("без")).toBeNull();
    expect(parseVatRate("45")).toBeNull();
  });
});
