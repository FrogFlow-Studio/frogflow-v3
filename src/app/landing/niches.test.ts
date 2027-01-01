import { CASE_SLUGS } from "./cases-links";
import { LEGAL_DOCS } from "./legal-links";
import { describe, expect, it } from "vitest";
import { LANDING_KEYS, landingT } from "@/app/i18n/landing";
import {
  COURSES_SALE,
  MONTHLY_PRICE,
  CONNECTION_PRICE,
  ADDON_MONTHLY_PRICE,
  ANNUAL_BILLED_MONTHS,
  PLAN_TIERS,
  TRIAL_TIER,
} from "@/core/plans/registry";
import {
  ADDON_PRICE,
  ANNUAL_FREE_MONTHS,
  PLAN_PRICES,
  SETUP_FEES,
  planFeatureKeys,
} from "./config";
import { ARTICLE_SLUGS } from "./articles";
import {
  NICHE_PAGES,
  NICHE_PRICING,
  coursesFromTier,
  isNichePage,
  landingSitemapLocs,
  nichePageOpen,
  nichePageUrl,
  openNichePages,
  trialCoversNiche,
} from "./niches";

describe("страницы ниш", () => {
  it("адреса: русский без параметра, остальные с ?lang", () => {
    expect(nichePageUrl("cakes", "ru")).toBe("https://www.frogflow.tech/for/cakes");
    expect(nichePageUrl("courses", "kk")).toBe("https://www.frogflow.tech/for/courses?lang=kk");
  });

  it("неизвестная ниша не страница", () => {
    expect(isNichePage("cakes")).toBe(true);
    expect(isNichePage("florists-unknown")).toBe(false);
    expect(isNichePage("__proto__")).toBe(false);
  });

  it("у каждой страницы есть все тексты на всех языках, и заголовки у страниц разные", () => {
    const parts = ["link", "title", "description", "h1", "lead"];
    for (const i of [1, 2, 3, 4]) parts.push(`f${i}.title`, `f${i}.text`);
    for (const s of ["b1", "b2", "b3", "a1", "a2", "a3"]) parts.push(s);
    for (const p of NICHE_PAGES)
      for (const part of parts) expect(LANDING_KEYS).toContain(`niche.${p}.${part}`);
    for (const l of ["ru", "kk", "en", "uz"] as const) {
      const t = landingT(l);
      const titles = NICHE_PAGES.map((p) => t(`niche.${p}.title` as never));
      expect(new Set(titles).size, l).toBe(NICHE_PAGES.length);
      expect(titles).not.toContain(t("meta.title"));
    }
  });

  it("цены главной и страниц ниш — из реестра планов", () => {
    expect(PLAN_PRICES).toEqual(MONTHLY_PRICE);
    expect(SETUP_FEES).toEqual(CONNECTION_PRICE);
    expect(ANNUAL_FREE_MONTHS).toBe(12 - ANNUAL_BILLED_MONTHS);
    expect(ADDON_PRICE).toBe(Math.min(...Object.values(ADDON_MONTHLY_PRICE)));
  });

  it("страница курсов следует реестру: есть, только пока курсы входят в план, и с того же тарифа", () => {
    const inPlan = COURSES_SALE === "plan";
    expect(nichePageOpen("courses")).toBe(inPlan);
    // У школы свои планы (`courses.*`): курсы входят в любой уровень, с Basic.
    expect(NICHE_PRICING.courses).toBe("school");
    expect(coursesFromTier()).toBe(inPlan ? "basic" : null);
    if (inPlan)
      expect(planFeatureKeys(NICHE_PRICING.courses, "basic")).toContain("pricing.courses");
    expect(openNichePages()).toEqual(
      inPlan
        ? [
            "cakes",
            "flowers",
            "materials",
            "courses",
            "instagram",
            "whatsapp",
            "ai-consultant",
            "kaspi",
            "builder",
          ]
        : [
            "cakes",
            "flowers",
            "materials",
            "instagram",
            "whatsapp",
            "ai-consultant",
            "kaspi",
            "builder",
          ],
    );
  });

  it("пробный период обещан, только если его тариф даёт то, что продаёт страница", () => {
    expect(trialCoversNiche("cakes")).toBe(true);
    expect(trialCoversNiche("materials")).toBe(true);
    const from = coursesFromTier();
    expect(trialCoversNiche("courses")).toBe(
      from !== null && PLAN_TIERS.indexOf(from) <= PLAN_TIERS.indexOf(TRIAL_TIER),
    );
    // Курсы школы входят с Basic, как и пробный период: на странице курсов он обещан.
    if (coursesFromTier() === "basic") expect(trialCoversNiche("courses")).toBe(true);
    for (const l of ["ru", "kk", "en", "uz"] as const)
      expect(landingT(l)("niche.courses.description")).not.toMatch(/\{days\}|7/);
  });

  it("карта сайта платформы: главная и открытые страницы ниш на всех языках", () => {
    const locs = landingSitemapLocs();
    expect(locs).toContain("https://www.frogflow.tech/");
    expect(locs).toContain("https://www.frogflow.tech/?lang=kk");
    expect(locs).toContain("https://www.frogflow.tech/for/cakes?lang=uz");
    expect(locs).toContain("https://www.frogflow.tech/blog/online-school-bot?lang=uz");
    // Плюс список статей, кейсы и правовые документы (аудит 28.12).
    expect(locs).toContain("https://www.frogflow.tech/legal/privacy?lang=en");
    expect(locs).toContain("https://www.frogflow.tech/cases/bovi");
    expect(locs).toHaveLength(
      4 +
        openNichePages().length * 4 +
        (ARTICLE_SLUGS.length + 1) * 4 +
        CASE_SLUGS.length * 4 +
        LEGAL_DOCS.length * 4,
    );
    expect(new Set(locs).size).toBe(locs.length);
  });
});
