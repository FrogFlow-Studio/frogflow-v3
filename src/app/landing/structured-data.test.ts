import { describe, expect, it } from "vitest";
import { MONTHLY_PRICE } from "@/core/plans/registry";
import { landingJsonLd } from "./structured-data";

describe("landingJsonLd", () => {
  const ld = landingJsonLd({
    url: "https://www.frogflow.tech/?lang=kk",
    name: "FrogFlow",
    description: "Бот",
    locale: "kk",
  });
  const graph = ld["@graph"] as Array<Record<string, unknown>>;

  it("организация и приложение, связанные по @id", () => {
    const org = graph.find((n) => n["@type"] === "Organization")!;
    const app = graph.find((n) => n["@type"] === "SoftwareApplication")!;
    expect(app.publisher).toEqual({ "@id": org["@id"] });
    expect(app.url).toBe("https://www.frogflow.tech/?lang=kk");
    expect(app.inLanguage).toBe("kk");
  });

  it("цены — из реестра планов, в тенге", () => {
    const app = graph.find((n) => n["@type"] === "SoftwareApplication")!;
    const offers = app.offers as Record<string, unknown>;
    expect(offers.priceCurrency).toBe("KZT");
    expect(offers.lowPrice).toBe(MONTHLY_PRICE.basic);
    expect(offers.highPrice).toBe(MONTHLY_PRICE.business);
  });
});

describe("разметка: логотип и автор (аудит 28.12)", () => {
  it("у Organization есть logo и ссылка на студию", async () => {
    const { landingJsonLd } = await import("./structured-data");
    const g = landingJsonLd({ url: "u", name: "n", description: "d", locale: "ru" })[
      "@graph"
    ] as Record<string, unknown>[];
    const org = g.find((n) => n["@type"] === "Organization")!;
    expect((org.logo as { url: string }).url).toMatch(/icon-512\.png$/);
    expect(org.sameAs).toContain("https://frogflow-studio.tech");
  });

  it("у статьи есть автор, картинка и дата изменения", async () => {
    const { articleJsonLd } = await import("./structured-data");
    const a = articleJsonLd({
      url: "u",
      headline: "h",
      description: "d",
      locale: "ru",
      published: "2026-10-03",
    });
    expect(a.author).toMatchObject({ "@type": "Organization" });
    expect(a.image).toMatch(/og\.png$/);
    expect(a.dateModified).toBe("2026-10-03");
  });
});
