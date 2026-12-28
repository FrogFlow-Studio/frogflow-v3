/**
 * /llms.txt — краткая карта платформы для ИИ-поисковиков (формат llmstxt.org):
 * что такое FrogFlow, страницы ниш, статьи, тарифы, документы. Всё собирается
 * из тех же словарей и реестров, что и сами страницы, поэтому не расходится
 * с ними. Английский — основной язык файла, у каждой страницы есть версии
 * ru/kk/uz (ссылки ?lang=).
 */
import { landingT, type LandingKey } from "@/app/i18n/landing";
import { ARTICLES, ARTICLE_SLUGS, articleUrl } from "./articles";
import { CASE_META, CASE_SLUGS, caseUrl } from "./cases-links";
import { PLAN_PRICES, SETUP_FEES, SITE_URL, TRIAL_DAYS, type PlanKey } from "./config";
import { LEGAL_DOCS, LEGAL_META, legalUrl } from "./legal-links";
import { nichePageUrl, openNichePages } from "./niches";

const PLANS: PlanKey[] = ["basic", "pro", "business"];
const PLAN_NAME: Record<PlanKey, string> = { basic: "Basic", pro: "Pro", business: "Business" };

const tenge = (n: number) => `${n.toLocaleString("en-US").replace(/,/g, " ")} KZT`;

export function llmsTxt(): string {
  const t = landingT("en");
  const niche = (p: string, k: string, vars?: Record<string, string | number>) =>
    t(`niche.${p}.${k}` as LandingKey, vars);
  const lines: string[] = [
    "# FrogFlow",
    "",
    `> ${t("meta.description", { days: TRIAL_DAYS })}`,
    "",
    "FrogFlow (A FrogFlow Studio product) is a SaaS platform for small sellers in Kazakhstan and Central Asia: a Telegram bot for the shop, a web storefront, automatic replies in Instagram Direct and WhatsApp, order and payment intake (Kaspi, cards, transfers with receipt check), automatic delivery of digital goods and courses, and a seller panel. Interface and bots work in Russian, Kazakh, English and Uzbek.",
    "",
    `- Home: ${SITE_URL}/ (languages: ?lang=kk, ?lang=en, ?lang=uz)`,
    `- Sign up: ${SITE_URL}/signup`,
    "",
    "## Use cases",
    "",
    ...openNichePages().map(
      (p) =>
        `- [${niche(p, "h1")}](${nichePageUrl(p, "en")}): ${niche(p, "description", { days: TRIAL_DAYS })}`,
    ),
    "",
    "## Pricing (per month)",
    "",
    ...PLANS.map(
      (k) =>
        `- ${PLAN_NAME[k]}: ${tenge(PLAN_PRICES[k])}, one-off setup ${tenge(SETUP_FEES[k])} (free when paying for 3 months or more)`,
    ),
    `- Details: ${SITE_URL}/?lang=en#pricing`,
    "",
    "## Case studies",
    "",
    ...CASE_SLUGS.map(
      (s) => `- [${CASE_META[s].en.title}](${caseUrl(s, "en")}): ${CASE_META[s].en.description}`,
    ),
    "",
    "## Articles",
    "",
    ...ARTICLE_SLUGS.map(
      (s) => `- [${ARTICLES[s].en.title}](${articleUrl(s, "en")}): ${ARTICLES[s].en.description}`,
    ),
    "",
    "## Legal",
    "",
    ...LEGAL_DOCS.map((d) => `- [${LEGAL_META[d].en.title}](${legalUrl(d, "en")})`),
    "",
  ];
  return lines.join("\n");
}
