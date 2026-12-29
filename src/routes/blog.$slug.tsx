import { landingHeaders } from "@/app/landing/page-headers";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useEffect } from "react";
import { z } from "zod";
import { signupEnabledFn } from "@/app/signup/signup.functions";
import { landingT } from "@/app/i18n/landing";
import { rememberWebSource } from "@/app/storefront/source";
import {
  ARTICLES,
  ARTICLES_PUBLISHED,
  ARTICLES_UPDATED,
  ARTICLE_SLUGS,
  articleUrl,
  isArticleSlug,
  type ArticleSlug,
} from "@/app/landing/articles";
import { OG_IMAGE_META, OG_LOCALE } from "@/app/landing/config";
import type { NichePage } from "@/app/landing/niches";
import { landingFontLinks, langSearch, signupSearch } from "@/app/landing/sections";
import {
  CONTENT_UI,
  ContentHero,
  ContentPage,
  TocText,
  dotDate,
  readingMinutes,
} from "@/app/landing/content-page";
import { withLang } from "@/app/landing/legal-links";
import { articleJsonLd } from "@/app/landing/structured-data";
import { SUPPORTED_LOCALES, isLocale, type Locale } from "@/core/i18n/locale";
import { PLATFORM_SOURCE_SLUG } from "@/core/signup/origin";
import { jsonLdScript } from "@/core/storefront/seo";

/** Со статьи о школе регистрация идёт с нишей «Онлайн-школа»; у остальных ниши нет. */
const SIGNUP_NICHE: Partial<Record<ArticleSlug, NichePage>> = { "online-school-bot": "courses" };

/**
 * SEO-статья платформы: /blog/<slug>, язык — `?lang=` (русский без параметра,
 * как у главной). Тексты — app/landing/articles; страницы входят в
 * /sitemap-pages.xml.
 */
export const Route = createFileRoute("/blog/$slug")({
  headers: landingHeaders,
  validateSearch: z.object({ lang: z.string().optional() }),
  staleTime: 5 * 60_000,
  loader: async ({ params }) => {
    if (!isArticleSlug(params.slug)) throw notFound();
    // Как на главной: сбой запроса не роняет страницу.
    const res = await signupEnabledFn().catch(() => null);
    return { signup: res?.enabled === true, slug: params.slug };
  },
  head: ({ match, loaderData }) => {
    if (!loaderData) return {};
    const raw = match.search.lang;
    const locale: Locale = isLocale(raw) ? raw : "ru";
    const { slug } = loaderData;
    const a = ARTICLES[slug][locale];
    const url = articleUrl(slug, locale);
    return {
      meta: [
        { title: a.title },
        { name: "description", content: a.description },
        { property: "og:title", content: a.title },
        { property: "og:description", content: a.description },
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
            headline: a.h1,
            description: a.description,
            locale,
            published: ARTICLES_PUBLISHED,
            modified: ARTICLES_UPDATED,
          }),
        ),
      ],
      links: [
        { rel: "canonical", href: url },
        ...SUPPORTED_LOCALES.map((l) => ({
          rel: "alternate",
          hrefLang: l,
          href: articleUrl(slug, l),
        })),
        { rel: "alternate", hrefLang: "x-default", href: articleUrl(slug, "ru") },
        ...landingFontLinks(locale),
      ],
    };
  },
  component: ArticleView,
});

function ArticleView() {
  const { signup, slug } = Route.useLoaderData();
  const { lang } = Route.useSearch();
  const locale: Locale = isLocale(lang) ? lang : "ru";
  const t = landingT(locale);
  const a = ARTICLES[slug][locale];
  const ui = CONTENT_UI[locale];
  // utm и ref рекламы запоминаются и уйдут с регистрацией (core/signup/origin).
  useEffect(() => rememberWebSource(PLATFORM_SOURCE_SLUG, window.location.search), []);
  const minutes = readingMinutes([a.lead, ...a.sections.flatMap((x) => x.p)]);

  return (
    <ContentPage
      locale={locale}
      signup={signup}
      final={false}
      langHref={(l) => withLang(`/blog/${slug}`, l)}
    >
      <ContentHero
        title={a.h1}
        lead={a.lead}
        kicker={
          <span className="flex flex-wrap gap-x-4 gap-y-1">
            <Link
              to="/blog"
              search={langSearch(locale)}
              className="text-fg underline-offset-4 hover:underline"
            >
              {ui.all}
            </Link>
            <span>{ui.minutes(minutes)}</span>
            <span>
              {ui.updated} {dotDate(ARTICLES_UPDATED)}
            </span>
          </span>
        }
      />
      <TocText
        locale={locale}
        sections={a.sections}
        after={
          <>
            {signup ? (
              <Link
                to="/signup"
                search={signupSearch(SIGNUP_NICHE[slug], locale)}
                className="btn-primary px-7 py-4 text-base"
              >
                {a.cta}
              </Link>
            ) : (
              <Link to="/admin/login" className="btn-primary px-7 py-4 text-base">
                {t("hero.ctaLogin")}
              </Link>
            )}
            <nav aria-label={t("articles.linksLabel")} className="mt-14 border-t border-line pt-8">
              <ul className="grid gap-4">
                {ARTICLE_SLUGS.filter((s) => s !== slug).map((s) => (
                  <li key={s}>
                    <Link
                      to="/blog/$slug"
                      params={{ slug: s }}
                      search={langSearch(locale)}
                      className="font-display text-xl leading-tight underline decoration-[var(--lime)] decoration-[3px] underline-offset-[6px] hover:decoration-[var(--ink)]"
                    >
                      {ARTICLES[s][locale].h1}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          </>
        }
      />
    </ContentPage>
  );
}
