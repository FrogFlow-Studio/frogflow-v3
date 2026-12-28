import { landingHeaders } from "@/app/landing/page-headers";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { z } from "zod";
import { OG_IMAGE_META, OG_LOCALE, CONTACTS } from "@/app/landing/config";
import { LEGAL, LEGAL_UI, LEGAL_UPDATED } from "@/app/landing/legal";
import { LEGAL_META, isLegalDoc, legalUrl } from "@/app/landing/legal-links";
import { landingFontLinks } from "@/app/landing/sections";
import { ContentHero, ContentPage, TocText, dotDate } from "@/app/landing/content-page";
import { withLang } from "@/app/landing/legal-links";
import { signupEnabledFn } from "@/app/signup/signup.functions";
import { SUPPORTED_LOCALES, isLocale, type Locale } from "@/core/i18n/locale";

/**
 * Правовые документы платформы: /legal/privacy и /legal/terms, язык — `?lang=`
 * (русский без параметра). Тексты — app/landing/legal; страницы входят в
 * /sitemap-pages.xml и ссылками стоят в подвале главной и страниц ниш.
 */
export const Route = createFileRoute("/legal/$doc")({
  headers: landingHeaders,
  validateSearch: z.object({ lang: z.string().optional() }),
  staleTime: 5 * 60_000,
  loader: async ({ params }) => {
    if (!isLegalDoc(params.doc)) throw notFound();
    const res = await signupEnabledFn().catch(() => null);
    return { signup: res?.enabled === true, doc: params.doc };
  },
  head: ({ match, loaderData }) => {
    if (!loaderData) return {};
    const raw = match.search.lang;
    const locale: Locale = isLocale(raw) ? raw : "ru";
    const { doc } = loaderData;
    const d = LEGAL_META[doc][locale];
    const url = legalUrl(doc, locale);
    return {
      meta: [
        { title: d.title },
        { name: "description", content: d.description },
        { property: "og:title", content: d.title },
        { property: "og:description", content: d.description },
        { property: "og:type", content: "website" },
        { property: "og:url", content: url },
        { property: "og:locale", content: OG_LOCALE[locale] },
        { property: "og:site_name", content: "FrogFlow" },
        ...OG_IMAGE_META,
      ],
      links: [
        { rel: "canonical", href: url },
        ...SUPPORTED_LOCALES.map((l) => ({
          rel: "alternate",
          hrefLang: l,
          href: legalUrl(doc, l),
        })),
        { rel: "alternate", hrefLang: "x-default", href: legalUrl(doc, "ru") },
        ...landingFontLinks(locale),
      ],
    };
  },
  component: LegalView,
});

function LegalView() {
  const { signup, doc } = Route.useLoaderData();
  const { lang } = Route.useSearch();
  const locale: Locale = isLocale(lang) ? lang : "ru";
  const d = LEGAL[doc][locale];
  const ui = LEGAL_UI[locale];
  return (
    <ContentPage
      locale={locale}
      signup={signup}
      final={false}
      langHref={(l) => withLang(`/legal/${doc}`, l)}
    >
      <ContentHero title={d.h1} lead={d.lead} kicker={`${ui.updated} ${dotDate(LEGAL_UPDATED)}`} />
      <TocText
        locale={locale}
        sections={d.sections}
        after={
          (CONTACTS.telegram || CONTACTS.whatsapp) && (
            <div className="rounded-3xl border border-line bg-surface p-6 md:p-8">
              <h2 className="font-display text-2xl">{ui.contact}</h2>
              <p className="mt-4 flex flex-wrap gap-3">
                {CONTACTS.telegram && (
                  <a
                    href={`https://t.me/${CONTACTS.telegram}`}
                    className="btn-secondary px-5 py-2.5 text-sm"
                  >
                    Telegram
                  </a>
                )}
                {CONTACTS.whatsapp && (
                  <a
                    href={`https://wa.me/${CONTACTS.whatsapp}`}
                    className="btn-secondary px-5 py-2.5 text-sm"
                  >
                    WhatsApp
                  </a>
                )}
              </p>
            </div>
          )
        }
      />
    </ContentPage>
  );
}
