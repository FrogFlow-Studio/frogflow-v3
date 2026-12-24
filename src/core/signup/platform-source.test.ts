import { describe, expect, it } from "vitest";
import { GOOGLE_ADS_SOURCE, platformSource, signupOriginLabel } from "./origin";

const from = (q: string) => platformSource(new URLSearchParams(q));

describe("источник посетителя сайта платформы", () => {
  it("переход по объявлению Google узнаётся по gclid, gbraid и wbraid", () => {
    for (const k of ["gclid", "gbraid", "wbraid"])
      expect(from(`${k}=Cj0KCQiA_x-1`)).toBe(GOOGLE_ADS_SOURCE);
    // Сам идентификатор клика не сохраняем.
    expect(from("gclid=SECRET")).not.toContain("SECRET");
  });

  it("явные метки важнее; пустой gclid и обычный заход — без источника", () => {
    expect(from("utm_source=google&utm_campaign=spring&gclid=x")).toBe("site:google/spring");
    expect(from("ref=anna&gclid=x")).toBe("site:ref-anna");
    expect(from("gclid=")).toBeNull();
    expect(from("lang=kk")).toBeNull();
  });

  it("подпись для оператора", () => {
    expect(signupOriginLabel({ source: GOOGLE_ADS_SOURCE, page: "cakes" })).toBe(
      "Google Реклама · страница «для кондитерских»",
    );
  });
});
