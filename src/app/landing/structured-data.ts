/**
 * Разметка главной для поисковиков (https://schema.org): кто мы
 * (Organization) и что продаём (SoftwareApplication с ценами тарифов из
 * реестра планов). По ней Google и Яндекс показывают название, цену «от»
 * и контакты прямо в выдаче.
 */
import { MONTHLY_PRICE, PLAN_TIERS } from "@/core/plans/registry";
import { BRAND } from "./brand";
import { CONTACTS, SITE_URL } from "./config";

/** Квадратный знак 512×512 — logo для Organization (Google требует от 112 px). */
const LOGO = `${SITE_URL}/icon-512.png`;

export function landingJsonLd(o: {
  url: string;
  name: string;
  description: string;
  locale: string;
}): Record<string, unknown> {
  const prices = PLAN_TIERS.map((t) => MONTHLY_PRICE[t]);
  const sameAs = [
    CONTACTS.telegram ? `https://t.me/${CONTACTS.telegram}` : null,
    CONTACTS.whatsapp ? `https://wa.me/${CONTACTS.whatsapp}` : null,
    BRAND.studioUrl,
  ].filter((v): v is string => v !== null);
  const orgId = `${SITE_URL}/#organization`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": orgId,
        // Компания — FrogFlow Studio, продукт — FrogFlow.
        name: "FrogFlow Studio",
        alternateName: "FrogFlow",
        url: `${SITE_URL}/`,
        logo: { "@type": "ImageObject", url: LOGO, width: 512, height: 512 },
        areaServed: ["KZ", "KG", "UZ"],
        ...(sameAs.length ? { sameAs } : {}),
      },
      {
        "@type": "SoftwareApplication",
        name: o.name,
        description: o.description,
        url: o.url,
        inLanguage: o.locale,
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web, Telegram, WhatsApp, Instagram",
        publisher: { "@id": orgId },
        offers: {
          "@type": "AggregateOffer",
          priceCurrency: "KZT",
          lowPrice: Math.min(...prices),
          highPrice: Math.max(...prices),
          offerCount: prices.length,
        },
      },
    ],
  };
}

/** Разметка статьи: заголовок, язык, даты, картинка, автор и издатель (та же Organization, что на главной). */
export function articleJsonLd(o: {
  url: string;
  headline: string;
  description: string;
  locale: string;
  published: string;
  modified?: string;
}): Record<string, unknown> {
  const org = { "@type": "Organization", "@id": `${SITE_URL}/#organization`, name: "FrogFlow" };
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: o.headline,
    description: o.description,
    url: o.url,
    mainEntityOfPage: o.url,
    inLanguage: o.locale,
    datePublished: o.published,
    dateModified: o.modified ?? o.published,
    image: `${SITE_URL}/og.png`,
    author: org,
    publisher: { ...org, logo: { "@type": "ImageObject", url: LOGO } },
  };
}
