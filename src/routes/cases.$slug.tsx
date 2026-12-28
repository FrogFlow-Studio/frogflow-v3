import { landingHeaders } from "@/app/landing/page-headers";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useEffect } from "react";
import { z } from "zod";
import { landingT } from "@/app/i18n/landing";
import { signupEnabledFn } from "@/app/signup/signup.functions";
import { CASES, CASES_UI } from "@/app/landing/cases";
import { CASE_META, CASE_SLUGS, caseClient, caseUrl, isCaseSlug } from "@/app/landing/cases-links";
import { CLIENTS_AS_OF, OG_IMAGE_META, OG_LOCALE } from "@/app/landing/config";
import { Footer, Header, LANDING_FONT_LINKS, langSearch } from "@/app/landing/sections";
import { rememberWebSource } from "@/app/storefront/source";
import { SUPPORTED_LOCALES, isLocale, type Locale } from "@/core/i18n/locale";
import { PLATFORM_SOURCE_SLUG } from "@/core/signup/origin";

/**
 * Кейс клиента: /cases/<клиент>, язык — `?lang=`. Тексты — app/landing/cases,
 * цифра и ссылка клиента — те же, что на главной (CLIENTS). В карте сайта.
 */
export const Route = createFileRoute("/cases/$slug")({
  headers: landingHeaders,
  validateSearch: z.object({ lang: z.string().optional() }),
  loaderDeps: ({ search }) => ({ lang: search.lang }),
  loader: async ({ params, deps }) => {
    if (!isCaseSlug(params.slug)) throw notFound();
    const res = await signupEnabledFn().catch(() => null);
    const locale: Locale = isLocale(deps.lang) ? deps.lang : "ru";
    return { signup: res?.enabled === true, locale, slug: params.slug };
  },
  head: ({ loaderData }) => {
    if (!loaderData) return {};
    const { locale, slug } = loaderData;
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
      links: [
        { rel: "canonical", href: url },
        ...SUPPORTED_LOCALES.map((l) => ({
          rel: "alternate",
          hrefLang: l,
          href: caseUrl(slug, l),
        })),
        { rel: "alternate", hrefLang: "x-default", href: caseUrl(slug, "ru") },
        ...LANDING_FONT_LINKS,
      ],
    };
  },
  component: CaseView,
});

function CaseView() {
  const { signup, locale, slug } = Route.useLoaderData();
  const t = landingT(locale);
  const c = CASES[slug][locale];
  const ui = CASES_UI[locale];
  const client = caseClient(slug);
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  useEffect(() => rememberWebSource(PLATFORM_SOURCE_SLUG, window.location.search), []);

  return (
    <div className="theme-night flex min-h-screen flex-col bg-bg text-fg">
      <Header t={t} locale={locale} caseSlug={slug} />
      <main>
        <article className="mx-auto grid w-full max-w-5xl gap-10 px-4 pt-10 pb-14 md:grid-cols-[1fr_280px] md:pt-16">
          <div>
            <h1 className="font-display text-3xl leading-[1.15] font-bold tracking-tight text-balance md:text-[40px]">
              {c.h1}
            </h1>
            <p className="mt-5 text-lg text-muted">{c.lead}</p>
            {c.sections.map((s) => (
              <section key={s.h} className="mt-10">
                <h2 className="font-display text-xl leading-tight font-bold md:text-2xl">{s.h}</h2>
                {s.p.map((text) => (
                  <p key={text} className="mt-3 leading-relaxed">
                    {text}
                  </p>
                ))}
              </section>
            ))}
            <div className="mt-10">
              {signup ? (
                <Link to="/signup" className="btn-primary px-5 py-3 text-base">
                  {ui.cta}
                </Link>
              ) : (
                <Link to="/admin/login" className="btn-primary px-5 py-3 text-base">
                  {t("hero.ctaLogin")}
                </Link>
              )}
            </div>
          </div>
          <aside className="grid content-start gap-5 rounded-xl border border-line p-6">
            {client?.stat && (
              <div>
                <div className="font-display text-4xl font-bold text-accent">
                  {client.stat.value}
                </div>
                <div className="text-sm text-muted">{client.stat.label[locale]}</div>
                <div className="mt-1 text-xs text-muted">
                  {ui.asOf} {CLIENTS_AS_OF}
                </div>
              </div>
            )}
            {client?.url && (
              <a
                href={client.url}
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-accent underline underline-offset-4"
              >
                {client.name}
              </a>
            )}
            <div>
              <h2 className="text-xs font-semibold tracking-widest text-muted uppercase">
                {ui.setup}
              </h2>
              <ul className="mt-3 grid list-disc gap-2 pl-5 text-sm">
                {c.setup.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </div>
          </aside>
        </article>
        <nav
          aria-label={ui.others}
          className="mx-auto w-full max-w-5xl border-t border-line px-4 pt-6 pb-14"
        >
          <h2 className="font-semibold">{ui.others}</h2>
          <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold text-accent">
            {CASE_SLUGS.filter((s) => s !== slug).map((s) => (
              <li key={s}>
                <Link
                  to="/cases/$slug"
                  params={{ slug: s }}
                  search={langSearch(locale)}
                  className="underline underline-offset-4"
                >
                  {CASE_META[s][locale].link}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </main>
      <Footer t={t} locale={locale} article />
    </div>
  );
}
