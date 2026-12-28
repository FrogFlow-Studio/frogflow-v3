import { describe, expect, it } from "vitest";
import { MONTHLY_PRICE } from "@/core/plans/registry";
import { ARTICLE_SLUGS, articleUrl } from "./articles";
import { CASE_SLUGS, caseUrl } from "./cases-links";
import { LEGAL_DOCS, legalUrl } from "./legal-links";
import { llmsTxt } from "./llms";
import { nichePageUrl, openNichePages } from "./niches";

describe("llms.txt", () => {
  const txt = llmsTxt();

  it("начинается с заголовка и цитаты-описания (формат llmstxt.org)", () => {
    const [h1, blank, quote] = txt.split("\n");
    expect(h1).toBe("# FrogFlow");
    expect(blank).toBe("");
    expect(quote?.startsWith("> ")).toBe(true);
  });

  it("называет каждую открытую страницу ниши, кейс, статью и документ", () => {
    for (const p of openNichePages()) expect(txt).toContain(nichePageUrl(p, "en"));
    for (const c of CASE_SLUGS) expect(txt).toContain(caseUrl(c, "en"));
    for (const s of ARTICLE_SLUGS) expect(txt).toContain(articleUrl(s, "en"));
    for (const d of LEGAL_DOCS) expect(txt).toContain(legalUrl(d, "en"));
  });

  it("цены те же, что в реестре тарифов", () => {
    const pro = MONTHLY_PRICE.pro.toLocaleString("en-US").replace(/,/g, " ");
    expect(txt).toContain(`Pro: ${pro} KZT`);
  });

  it("без пустых подстановок, неподставленных {var} и ключей словаря", () => {
    expect(txt).not.toMatch(/undefined|niche\.\w+\.\w+|\{[a-z_]+\}/i);
  });
});
