import { landingHeaders } from "@/app/landing/page-headers";
import { createFileRoute, Link } from "@tanstack/react-router";
import { z } from "zod";
import { signupEnabledFn } from "@/app/signup/signup.functions";
import { ARTICLES, ARTICLE_SLUGS, BLOG_INDEX, blogIndexUrl } from "@/app/landing/articles";
import { OG_IMAGE_META, OG_LOCALE } from "@/app/landing/config";
import { LANDING_FONT_LINKS, langSearch } from "@/app/landing/sections";
import { CONTENT_UI, ContentHero, ContentPage, readingMinutes } from "@/app/landing/content-page";
import { WRAP } from "@/app/landing/home";
import { withLang } from "@/app/landing/legal-links";
import { SUPPORTED_LOCALES, isLocale, type Locale } from "@/core/i18n/locale";

/** Список статей платформы: /blog, язык — `?lang=`. Статьи — app/landing/articles. */
export const Route = createFileRoute("/blog/")({
  headers: landingHeaders,
  validateSearch: z.object({ lang: z.string().optional() }),
  loaderDeps: ({ search }) => ({ lang: search.lang }),
  loader: async ({ deps }) => {
    const res = await signupEnabledFn().catch(() => null);
    const locale: Locale = isLocale(deps.lang) ? deps.lang : "ru";
    return { signup: res?.enabled === true, locale };
  },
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
  const { signup, locale } = Route.useLoaderData();
  const ui = CONTENT_UI[locale];
  return (
    <ContentPage locale={locale} signup={signup} langHref={(l) => withLang("/blog", l)}>
      <ContentHero title={BLOG_INDEX[locale].h1} lead={BLOG_INDEX[locale].description} />
      <ol className={`${WRAP} mt-6 grid`}>
        {ARTICLE_SLUGS.map((slug) => {
          const a = ARTICLES[slug][locale];
          const minutes = readingMinutes([a.lead, ...a.sections.flatMap((x) => x.p)]);
          return (
            <li key={slug} className="border-b border-line">
              <Link
                to="/blog/$slug"
                params={{ slug }}
                search={langSearch(locale)}
                className="group grid gap-3 py-8 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-10 md:py-10"
              >
                <h2 className="font-display text-[26px] leading-[1.08] text-balance md:text-[34px]">
                  <span className="bg-[linear-gradient(var(--lime),var(--lime))] bg-[length:0%_0.3em] bg-[position:0_88%] bg-no-repeat transition-[background-size] duration-500 group-hover:bg-[length:100%_0.3em] group-focus-visible:bg-[length:100%_0.3em]">
                    {a.h1}
                  </span>
                </h2>
                <div className="grid content-start gap-3">
                  <p className="text-[17px] leading-relaxed text-muted">{a.description}</p>
                  <p className="text-sm font-semibold">{ui.minutes(minutes)}</p>
                </div>
              </Link>
            </li>
          );
        })}
      </ol>
    </ContentPage>
  );
}
