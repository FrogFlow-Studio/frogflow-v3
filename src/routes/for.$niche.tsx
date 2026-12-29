import { landingHeaders } from "@/app/landing/page-headers";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { rememberWebSource } from "@/app/storefront/source";
import { loadGoogleAds, trackEvent } from "@/app/landing/google-ads";
import { PLATFORM_SOURCE_SLUG } from "@/core/signup/origin";
import { z } from "zod";
import { signupEnabledFn } from "@/app/signup/signup.functions";
import { landingT, type LandingKey, type LandingT } from "@/app/i18n/landing";
import { homeT } from "@/app/i18n/home";
import { BRAND } from "@/app/landing/brand";
import { DEMO_URL, TRIAL_DAYS } from "@/app/landing/config";
import {
  HomeFinal,
  HomeFooter,
  HomeHeader,
  StickyCta,
  useStickyCta,
  type HomeProps,
} from "@/app/landing/home";
import { withLang } from "@/app/landing/legal-links";
import {
  NICHE_PRICING,
  coursesFromTier,
  trialCoversNiche,
  isNichePage,
  nichePageOpen,
  nichePageUrl,
} from "@/app/landing/niches";
import {
  Faq,
  landingFontLinks,
  NicheLinks,
  Pricing,
  SectionTitle,
  Steps,
  signupSearch,
} from "@/app/landing/sections";
import { SUPPORTED_LOCALES, isLocale, type Locale } from "@/core/i18n/locale";
import { jsonLdScript } from "@/core/storefront/seo";
import { landingJsonLd } from "@/app/landing/structured-data";
import { OG_IMAGE_META, OG_LOCALE } from "@/app/landing/config";
import { TIER_TITLES } from "@/core/plans/registry";

/**
 * Страница главной под нишу (`app/landing/niches`): свой заголовок и
 * описание для поиска и рекламы, тарифы ниши из реестра планов.
 */
export const Route = createFileRoute("/for/$niche")({
  headers: landingHeaders,
  validateSearch: z.object({ lang: z.string().optional() }),
  staleTime: 5 * 60_000,
  loader: async ({ params }) => {
    const niche = params.niche;
    if (!isNichePage(niche) || !nichePageOpen(niche)) throw notFound();
    // Как на главной: сбой запроса не роняет страницу.
    const res = await signupEnabledFn().catch(() => null);
    // «Свой бот» в регистрации закрыт — обещать конструктор нечестно.
    if (niche === "builder" && res && !res.builder) throw notFound();
    return { signup: res?.enabled === true, niche };
  },
  head: ({ match, loaderData }) => {
    if (!loaderData) return {};
    const raw = match.search.lang;
    const locale: Locale = isLocale(raw) ? raw : "ru";
    const { niche } = loaderData;
    const t = landingT(locale);
    const title = t(`niche.${niche}.title` as LandingKey);
    const description = t(`niche.${niche}.description` as LandingKey, { days: TRIAL_DAYS });
    const url = nichePageUrl(niche, locale);
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { property: "og:url", content: url },
        { property: "og:locale", content: OG_LOCALE[locale] },
        { property: "og:site_name", content: "FrogFlow" },
        ...OG_IMAGE_META,
      ],
      scripts: [jsonLdScript(landingJsonLd({ url, name: title, description, locale }))],
      links: [
        { rel: "canonical", href: url },
        ...SUPPORTED_LOCALES.map((l) => ({
          rel: "alternate",
          hrefLang: l,
          href: nichePageUrl(niche, l),
        })),
        { rel: "alternate", hrefLang: "x-default", href: nichePageUrl(niche, "ru") },
        ...landingFontLinks(locale),
      ],
    };
  },
  component: NichePageView,
});

const BotDemo = lazy(() => import("@/app/landing/bot-demo"));

/** Живой бот грузится отдельно и только в браузере: место под него занято сразу. */
function Demo({ t, locale }: { t: LandingT; locale: Locale }) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const place = <div className="mx-auto min-h-[660px] w-full max-w-sm" aria-hidden />;
  return ready ? (
    <Suspense fallback={place}>
      <BotDemo t={t} locale={locale} />
    </Suspense>
  ) : (
    place
  );
}

function NichePageView() {
  const { signup, niche } = Route.useLoaderData();
  const { lang } = Route.useSearch();
  const locale: Locale = isLocale(lang) ? lang : "ru";
  const t = landingT(locale);
  const k = (s: string, vars?: Record<string, string | number>) =>
    t(`niche.${niche}.${s}` as LandingKey, vars);
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  // utm и ref рекламы запоминаются и уйдут с регистрацией (core/signup/origin).
  useEffect(() => rememberWebSource(PLATFORM_SOURCE_SLUG, window.location.search), []);
  useEffect(() => loadGoogleAds(), []);
  const heroCta = useRef<HTMLDivElement>(null);
  const finalRef = useRef<HTMLDivElement>(null);
  const sticky = useStickyCta(heroCta, finalRef);
  const tier = niche === "courses" ? coursesFromTier() : null;
  const own = niche === "builder";
  const homeProps: HomeProps = {
    t: homeT(locale, BRAND.name),
    lt: t,
    locale,
    signup,
  };
  const langHref = (l: Locale) => withLang(`/for/${niche}`, l);

  return (
    <div className="theme-enveriq flex min-h-screen flex-col bg-bg text-fg">
      <HomeHeader {...homeProps} langHref={langHref} />

      <main className="flex-1 overflow-x-clip">
        <section
          className={`mx-auto w-full max-w-[1440px] px-4 xl:px-8 pt-10 pb-14 md:pt-16 md:pb-20 ${
            own ? "grid items-center gap-10 lg:grid-cols-[1.2fr_1fr]" : ""
          }`}
        >
          <div>
            <h1 className="max-w-3xl font-display text-3xl leading-[1.15] font-bold tracking-tight text-balance md:text-[42px]">
              {k("h1")}
            </h1>
            <p className="mt-5 max-w-2xl text-lg text-muted">{k("lead")}</p>
            {tier && (
              <p className="mt-3 text-sm font-semibold text-accent">
                {t("niche.courses.fromTier", { tier: TIER_TITLES[tier] })}
              </p>
            )}
            <div ref={heroCta} className="mt-7 flex flex-wrap gap-3">
              {signup ? (
                <Link
                  to="/signup"
                  search={signupSearch(niche, locale)}
                  className="btn-primary px-5 py-3 text-base"
                >
                  {own
                    ? k("cta")
                    : trialCoversNiche(niche)
                      ? t("hero.ctaSignup", { days: TRIAL_DAYS })
                      : t("final.cta")}
                </Link>
              ) : (
                <Link to="/admin/login" className="btn-primary px-5 py-3 text-base">
                  {t("hero.ctaLogin")}
                </Link>
              )}
              {DEMO_URL && !own && (
                <a
                  href={DEMO_URL}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => trackEvent("demo_bot_click", { place: `niche_${niche}` })}
                  className="btn-secondary px-5 py-3 text-base"
                >
                  {t("hero.ctaDemo")}
                </a>
              )}
            </div>
          </div>
          {own && <Demo t={t} locale={locale} />}
        </section>

        <section className="border-y border-line bg-surface">
          <div className="mx-auto w-full max-w-[1440px] px-4 xl:px-8 py-16">
            <SectionTitle>{t("niche.featuresTitle")}</SectionTitle>
            <ul className="mt-8 grid gap-6 sm:grid-cols-2">
              {([1, 2, 3, 4] as const).map((n) => (
                <li key={n} className="grid content-start gap-1.5">
                  <h3 className="font-semibold">
                    <span className="font-bold text-accent">✓</span> {k(`f${n}.title`)}
                  </h3>
                  <p className="text-sm text-muted">{k(`f${n}.text`)}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="mx-auto w-full max-w-[1440px] px-4 xl:px-8 py-16">
          <SectionTitle>{t("scen.title")}</SectionTitle>
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-line p-6">
              <h3 className="text-xs font-semibold tracking-widest text-muted uppercase">
                {t("scen.now")}
              </h3>
              <ul className="mt-3 grid list-disc gap-2 pl-5">
                {["b1", "b2", "b3"].map((s) => (
                  <li key={s}>{k(s)}</li>
                ))}
              </ul>
            </div>
            <div className="rounded-xl bg-accent/10 p-6">
              <h3 className="text-xs font-semibold tracking-widest text-accent uppercase">
                {t("scen.with")}
              </h3>
              <ul className="mt-3 grid list-disc gap-2 pl-5">
                {["a1", "a2", "a3"].map((s) => (
                  <li key={s}>{k(s)}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <Steps
          t={t}
          {...(own && {
            own: {
              title: k("stepsTitle"),
              steps: [1, 2, 3].map((n) => ({ title: k(`s${n}.title`), text: k(`s${n}.text`) })),
            },
          })}
        />
        {own ? (
          <section
            id="pricing"
            className="mx-auto w-full max-w-[1440px] scroll-mt-20 px-4 xl:px-8 pt-16"
          >
            <SectionTitle>{k("priceTitle")}</SectionTitle>
            <p className="mt-4 max-w-2xl text-lg text-muted">
              {k("priceText", { days: TRIAL_DAYS })}
            </p>
            <Link
              to="/"
              search={{ lang: locale === "ru" ? undefined : locale }}
              hash="pricing"
              className="mt-3 inline-block font-semibold text-accent underline underline-offset-4"
            >
              {k("priceLink")}
            </Link>
          </section>
        ) : (
          <Pricing
            t={t}
            locale={locale}
            signup={signup}
            niche={NICHE_PRICING[niche]}
            page={niche}
          />
        )}
        <Faq
          t={t}
          own={
            own
              ? [1, 2, 3, 4].map((n) => ({ q: k(`q${n}.q`), a: k(`q${n}.a`) }))
              : // Свои вопросы ниши первыми, из общих — только про программиста и пробный период:
                // так страница ниши не повторяет главную (аудит 28.12, совпадение 48–60 %).
                [
                  ...[1, 2, 3].map((n) => ({ q: k(`faq${n}.q`), a: k(`faq${n}.a`) })),
                  ...([1, 5] as const).map((n) => ({
                    q: t(`faq.${n}.q` as LandingKey),
                    a: t(`faq.${n}.a` as LandingKey),
                  })),
                ]
          }
        />

        <section className="mx-auto w-full max-w-[1440px] px-4 xl:px-8 pb-16">
          <h2 className="font-semibold">{t("niche.others")}</h2>
          <NicheLinks
            t={t}
            locale={locale}
            except={niche}
            className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold text-accent underline-offset-4 [&>a]:underline"
          />
          <Link
            to="/"
            search={{ lang: locale === "ru" ? undefined : locale }}
            className="mt-3 inline-block text-sm text-muted hover:text-fg"
          >
            {t("niche.allPlatform")}
          </Link>
        </section>

        <div ref={finalRef}>
          <HomeFinal {...homeProps} niche={niche} />
        </div>
      </main>

      <HomeFooter {...homeProps} langHref={langHref} hasSticky />
      <StickyCta {...homeProps} niche={niche} visible={sticky} />
    </div>
  );
}
