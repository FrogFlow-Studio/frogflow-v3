import { landingHeaders } from "@/app/landing/page-headers";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useEffect } from "react";
import { z } from "zod";
import { landingT } from "@/app/i18n/landing";
import { OG_IMAGE_META, OG_LOCALE, CONTACTS } from "@/app/landing/config";
import { LEGAL, LEGAL_UI, LEGAL_UPDATED } from "@/app/landing/legal";
import { LEGAL_META, isLegalDoc, legalUrl } from "@/app/landing/legal-links";
import { Footer, Header, LANDING_FONT_LINKS, langSearch } from "@/app/landing/sections";
import { SUPPORTED_LOCALES, isLocale, type Locale } from "@/core/i18n/locale";

/**
 * Правовые документы платформы: /legal/privacy и /legal/terms, язык — `?lang=`
 * (русский без параметра). Тексты — app/landing/legal; страницы входят в
 * /sitemap-pages.xml и ссылками стоят в подвале главной и страниц ниш.
 */
export const Route = createFileRoute("/legal/$doc")({
  headers: landingHeaders,
  validateSearch: z.object({ lang: z.string().optional() }),
  loaderDeps: ({ search }) => ({ lang: search.lang }),
  loader: ({ params, deps }) => {
    if (!isLegalDoc(params.doc)) throw notFound();
    const locale: Locale = isLocale(deps.lang) ? deps.lang : "ru";
    return { locale, doc: params.doc };
  },
  head: ({ loaderData }) => {
    if (!loaderData) return {};
    const { locale, doc } = loaderData;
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
        ...LANDING_FONT_LINKS,
      ],
    };
  },
  component: LegalView,
});

function LegalView() {
  const { locale, doc } = Route.useLoaderData();
  const t = landingT(locale);
  const d = LEGAL[doc][locale];
  const ui = LEGAL_UI[locale];
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  const [y, m, day] = LEGAL_UPDATED.split("-");

  return (
    <div className="theme-night flex min-h-screen flex-col bg-bg text-fg">
      <Header t={t} locale={locale} legal={doc} />
      <main>
        <article className="mx-auto w-full max-w-3xl px-4 pt-10 pb-14 md:pt-16">
          <Link to="/" search={langSearch(locale)} className="text-sm text-muted hover:text-fg">
            ← {ui.back}
          </Link>
          <h1 className="mt-4 font-display text-3xl leading-[1.15] font-bold tracking-tight text-balance md:text-[40px]">
            {d.h1}
          </h1>
          <p className="mt-3 text-sm text-muted">
            {ui.updated} {`${day}.${m}.${y}`}
          </p>
          <p className="mt-5 text-lg text-muted">{d.lead}</p>
          {d.sections.map((s) => (
            <section key={s.h} className="mt-10">
              <h2 className="font-display text-xl leading-tight font-bold text-balance md:text-2xl">
                {s.h}
              </h2>
              {s.p.map((text) => (
                <p key={text} className="mt-3 leading-relaxed">
                  {text}
                </p>
              ))}
            </section>
          ))}
          {(CONTACTS.telegram || CONTACTS.whatsapp) && (
            <section className="mt-10 border-t border-line pt-6">
              <h2 className="font-display text-lg font-bold">{ui.contact}</h2>
              <p className="mt-3 flex flex-wrap gap-x-5 gap-y-2 font-semibold text-accent">
                {CONTACTS.telegram && (
                  <a
                    href={`https://t.me/${CONTACTS.telegram}`}
                    className="underline underline-offset-4"
                  >
                    Telegram
                  </a>
                )}
                {CONTACTS.whatsapp && (
                  <a
                    href={`https://wa.me/${CONTACTS.whatsapp}`}
                    className="underline underline-offset-4"
                  >
                    WhatsApp
                  </a>
                )}
              </p>
            </section>
          )}
        </article>
      </main>
      <Footer t={t} locale={locale} article />
    </div>
  );
}
