import { landingHeaders } from "@/app/landing/page-headers";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useEffect } from "react";
import { z } from "zod";
import { signupEnabledFn } from "@/app/signup/signup.functions";
import { CASES, CASES_UI } from "@/app/landing/cases";
import { CASE_META, CASE_SLUGS, caseClient, caseUrl, isCaseSlug } from "@/app/landing/cases-links";
import { CLIENTS_AS_OF, OG_IMAGE_META, OG_LOCALE, SITE_URL } from "@/app/landing/config";
import { landingFontLinks, langSearch } from "@/app/landing/sections";
import { ContentHero, ContentPage, TocText } from "@/app/landing/content-page";
import { WRAP } from "@/app/landing/home";
import { withLang } from "@/app/landing/legal-links";
import { articleJsonLd } from "@/app/landing/structured-data";
import { rememberWebSource } from "@/app/storefront/source";
import { SUPPORTED_LOCALES, isLocale, type Locale } from "@/core/i18n/locale";
import { PLATFORM_SOURCE_SLUG } from "@/core/signup/origin";
import { breadcrumbJsonLd, jsonLdScript } from "@/core/storefront/seo";

const CLIENTS_AS_OF_ISO = (() => {
  const [dd, mm, yyyy] = CLIENTS_AS_OF.split(".");
  return yyyy && mm && dd ? `${yyyy}-${mm}-${dd}` : CLIENTS_AS_OF;
})();

/**
 * Кейс клиента: /cases/<клиент>, язык — `?lang=`. Тексты — app/landing/cases,
 * цифра и ссылка клиента — те же, что на главной (CLIENTS). В карте сайта.
 */
export const Route = createFileRoute("/cases/$slug")({
  headers: landingHeaders,
  validateSearch: z.object({ lang: z.string().optional() }),
  staleTime: 5 * 60_000,
  loader: async ({ params }) => {
    if (!isCaseSlug(params.slug)) throw notFound();
    const res = await signupEnabledFn().catch(() => null);
    return { signup: res?.enabled === true, slug: params.slug };
  },
  head: ({ match, loaderData }) => {
    if (!loaderData) return {};
    const raw = match.search.lang;
    const locale: Locale = isLocale(raw) ? raw : "ru";
    const { slug } = loaderData;
    const m = CASE_META[slug][locale];
    const url = caseUrl(slug, locale);
    return {
      meta: [
        { title: m.title },
        { name: "description", content: m.description },
        { property: "og:title", content: m.title },
        { property: "og:description", content: m.description },
        { property: "og:type", content: "article" },
        { property: "og:url", content: url },
        { property: "og:locale", content: OG_LOCALE[locale] },
        { property: "og:site_name", content: "FrogFlow" },
        ...OG_IMAGE_META,
      ],
      scripts: [
        jsonLdScript(
          articleJsonLd({
            url,
            headline: CASES[slug][locale].h1,
            description: m.description,
            locale,
            published: CLIENTS_AS_OF_ISO,
          }),
        ),
        jsonLdScript(
          breadcrumbJsonLd([
            { name: "FrogFlow", url: `${SITE_URL}${withLang("/", locale)}`, categoryId: null },
            { name: CASES[slug][locale].h1, url, categoryId: null },
          ]),
        ),
      ],
      links: [
        { rel: "canonical", href: url },
        ...SUPPORTED_LOCALES.map((l) => ({
          rel: "alternate",
          hrefLang: l,
          href: caseUrl(slug, l),
        })),
        { rel: "alternate", hrefLang: "x-default", href: caseUrl(slug, "ru") },
        ...landingFontLinks(locale),
      ],
    };
  },
  component: CaseView,
});

function CaseView() {
  const { signup, slug } = Route.useLoaderData();
  const { lang } = Route.useSearch();
  const locale: Locale = isLocale(lang) ? lang : "ru";
  const c = CASES[slug][locale];
  const ui = CASES_UI[locale];
  const client = caseClient(slug);
  useEffect(() => rememberWebSource(PLATFORM_SOURCE_SLUG, window.location.search), []);

  // Главное на странице — цифра клиента: крупно, с лаймовой меткой, как «продаёт сам» на главной.
  const stat = client?.stat && (
    <div className="rounded-[32px] border border-line bg-surface p-7 shadow-sm md:p-9">
      <p className="relative inline-block font-display text-[72px] leading-none md:text-[96px]">
        <span className="relative z-10">{client.stat.value}</span>
        <span
          aria-hidden
          className="ev-mark absolute inset-x-[-6px] bottom-[0.08em] z-0 h-[0.3em] -skew-x-12 rounded-sm bg-[var(--lime)]"
        />
      </p>
      <p className="mt-3 text-lg font-semibold">{client.stat.label[locale]}</p>
      <p className="mt-1 text-sm text-muted">
        {ui.asOf} {CLIENTS_AS_OF}
      </p>
      {client.url && (
        <a
          href={client.url}
          target="_blank"
          rel="noreferrer"
          className="mt-6 inline-block font-semibold underline decoration-[var(--lime)] decoration-[3px] underline-offset-[6px] hover:decoration-[var(--ink)]"
        >
          {client.name}
        </a>
      )}
    </div>
  );

  return (
    <ContentPage locale={locale} signup={signup} langHref={(l) => withLang(`/cases/${slug}`, l)}>
      <ContentHero title={c.h1} lead={c.lead} aside={stat} />
      <section className={`${WRAP} pt-12 md:pt-16`}>
        <h2 className="text-sm font-semibold">{ui.setup}</h2>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {c.setup.map((x) => (
            <li
              key={x}
              className="flex gap-3 rounded-2xl bg-[var(--lime-soft)] p-4 text-[15px] leading-snug"
            >
              <span aria-hidden className="mt-0.5 font-bold text-[var(--lime-ink)]">
                ✓
              </span>
              {x}
            </li>
          ))}
        </ul>
      </section>
      <TocText
        locale={locale}
        sections={c.sections}
        after={
          <nav aria-label={ui.others} className="border-t border-line pt-8">
            <h2 className="text-sm font-semibold">{ui.others}</h2>
            <ul className="mt-4 grid gap-3">
              {CASE_SLUGS.filter((s) => s !== slug).map((s) => (
                <li key={s}>
                  <Link
                    to="/cases/$slug"
                    params={{ slug: s }}
                    search={langSearch(locale)}
                    className="font-display text-xl underline decoration-[var(--lime)] decoration-[3px] underline-offset-[6px] hover:decoration-[var(--ink)]"
                  >
                    {CASE_META[s][locale].link}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        }
      />
    </ContentPage>
  );
}
