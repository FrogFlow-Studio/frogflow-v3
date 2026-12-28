import { landingHeaders } from "@/app/landing/page-headers";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect } from "react";
import { z } from "zod";
import { landingT } from "@/app/i18n/landing";
import { ARTICLES, ARTICLE_SLUGS, BLOG_INDEX, blogIndexUrl } from "@/app/landing/articles";
import { OG_IMAGE_META, OG_LOCALE } from "@/app/landing/config";
import { Footer, Header, LANDING_FONT_LINKS, langSearch } from "@/app/landing/sections";
import { SUPPORTED_LOCALES, isLocale, type Locale } from "@/core/i18n/locale";

/** Список статей платформы: /blog, язык — `?lang=`. Статьи — app/landing/articles. */
export const Route = createFileRoute("/blog/")({
  headers: landingHeaders,
  validateSearch: z.object({ lang: z.string().optional() }),
  loaderDeps: ({ search }) => ({ lang: search.lang }),
  loader: ({ deps }) => ({ locale: (isLocale(deps.lang) ? deps.lang : "ru") as Locale }),
  head: ({ loaderData }) => {
    if (!loaderData) return {};
    const { locale } = loaderData;
    const b = BLOG_INDEX[locale];
    const url = blogIndexUrl(locale);
    return {
      meta: [
        { title: b.title },
        { name: "description", content: b.description },
        { property: "og:title", content: b.title },
        { property: "og:description", content: b.description },
        { property: "og:type", content: "website" },
        { property: "og:url", content: url },
        { property: "og:locale", content: OG_LOCALE[locale] },
        { property: "og:site_name", content: "FrogFlow" },
        ...OG_IMAGE_META,
      ],
      links: [
        { rel: "canonical", href: url },
        ...SUPPORTED_LOCALES.map((l) => ({ rel: "alternate", hrefLang: l, href: blogIndexUrl(l) })),
        { rel: "alternate", hrefLang: "x-default", href: blogIndexUrl("ru") },
        ...LANDING_FONT_LINKS,
      ],
    };
  },
  component: BlogIndex,
});

function BlogIndex() {
  const { locale } = Route.useLoaderData();
  const t = landingT(locale);
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  return (
    <div className="theme-night flex min-h-screen flex-col bg-bg text-fg">
      <Header t={t} locale={locale} blog />
      <main className="mx-auto w-full max-w-3xl px-4 pt-10 pb-14 md:pt-16">
        <h1 className="font-display text-3xl font-bold tracking-tight md:text-[40px]">
          {BLOG_INDEX[locale].h1}
        </h1>
        <p className="mt-4 text-lg text-muted">{BLOG_INDEX[locale].description}</p>
        <ul className="mt-10 grid gap-6">
          {ARTICLE_SLUGS.map((slug) => {
            const a = ARTICLES[slug][locale];
            return (
              <li key={slug} className="rounded-xl border border-line p-6">
                <h2 className="font-display text-xl font-bold">
                  <Link
                    to="/blog/$slug"
                    params={{ slug }}
                    search={langSearch(locale)}
                    className="hover:text-accent"
                  >
                    {a.h1}
                  </Link>
                </h2>
                <p className="mt-2 text-muted">{a.description}</p>
              </li>
            );
          })}
        </ul>
      </main>
      <Footer t={t} locale={locale} article />
    </div>
  );
}
