/**
 * Общие блоки главной `/` и страниц ниш `/for/<ниша>`: шапка, три шага,
 * тарифы, вопросы, призыв и подвал. Тексты — `src/app/i18n/landing.ts`,
 * цены — `./config` (реестр планов).
 */
import { CASES_NAV_LABEL, CASE_SLUGS, CASE_META, type CaseSlug } from "./cases-links";
import { LEGAL_DOCS, LEGAL_META, LEGAL_NAV_LABEL, type LegalDoc } from "./legal-links";
import { Link } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import type { LandingKey, LandingT } from "@/app/i18n/landing";
import { SUPPORTED_LOCALES, type Locale } from "@/core/i18n/locale";
import { CALC_CHANNELS, calculate, type CalcChannel } from "@/core/plans/calculator";
import {
  ADDONS,
  ADDON_MONTHLY_PRICE,
  TIER_TITLES,
  TRIAL_TIER,
  addonForNiche,
  tierLimits,
} from "@/core/plans/registry";
import {
  CONTACTS,
  FEATURED_PLAN,
  PLAN_NICHE,
  PLAN_PRICES,
  ADDON_PRICE,
  ANNUAL_FREE_MONTHS,
  SETUP_FEES,
  TRIAL_DAYS,
  formatTenge,
  planFeatureKeys,
  type PlanKey,
  type PricingNiche,
} from "./config";
import { ARTICLES, ARTICLE_SLUGS, BLOG_INDEX, type ArticleSlug } from "./articles";
import { NICHE_VERTICAL, openNichePages, type NichePage } from "./niches";
import { trackEvent } from "./google-ads";
import type { VerticalKey } from "@/core/verticals/registry";

const PRICING_TO_VERTICAL: Partial<Record<PricingNiche, VerticalKey>> = {
  dig: "digital",
  cake: "confectionery",
  flow: "flowers",
};

/** Параметры ссылки на регистрацию: со страницы ниши — её ниша, откуда пришли и язык. */
export const signupSearch = (niche?: NichePage, locale?: Locale, pricingNiche?: PricingNiche) => ({
  ...(niche
    ? { vertical: NICHE_VERTICAL[niche], from: niche }
    : pricingNiche && PRICING_TO_VERTICAL[pricingNiche]
      ? { vertical: PRICING_TO_VERTICAL[pricingNiche] }
      : {}),
  ...(locale && locale !== "ru" ? { lang: locale } : {}),
});

const LANG_LABELS: Record<Locale, string> = { ru: "RU", kk: "KZ", en: "EN", uz: "UZ" };
const PLANS: PlanKey[] = ["basic", "pro", "business"];

/** Параметр языка в адресе: русский — без него. */
export const langSearch = (l: Locale) => ({ lang: l === "ru" ? undefined : l });

/** Шрифты публичных страниц по языку: латиница для en/uz, кириллица для ru/kk. */
export function landingFontLinks(locale: Locale) {
  const subset = locale === "en" || locale === "uz" ? "latin" : "cyrillic";
  return [`exo2-${subset}`, `onest-${subset}`].map((f) => ({
    rel: "preload",
    href: `/fonts/${f}.woff2`,
    as: "font",
    type: "font/woff2",
    crossOrigin: "anonymous" as const,
  }));
}

/** Шрифты публичных страниц: Exo 2 (как в логотипе) для заголовков, Onest для текста. */
export const LANDING_FONT_LINKS = landingFontLinks("ru");

/** Знак FrogFlow: лягушка с иконки студии. */
export function FrogMark({ className = "" }: { className?: string }) {
  return (
    <img
      src="/brand/frog-mark.webp"
      alt=""
      width={240}
      height={191}
      className={`aspect-[240/191] shrink-0 object-cover ${className}`}
    />
  );
}

/** Подпись «FrogFlow» как на логотипе: Flow лаймом. */
export function Wordmark() {
  return (
    <span className="font-display">
      Frog<span className="text-accent">Flow</span>
    </span>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h2 className="font-display text-2xl leading-tight font-bold text-balance md:text-[32px]">
      {children}
    </h2>
  );
}

/** Шапка; на странице ниши переключатель языка остаётся на ней же. */
export function Header({
  t,
  locale,
  niche,
  article,
  legal,
  caseSlug,
  blog,
}: {
  t: LandingT;
  locale: Locale;
  niche?: NichePage;
  article?: ArticleSlug;
  legal?: LegalDoc;
  caseSlug?: CaseSlug;
  blog?: boolean;
}) {
  // На статье, кейсе, списке статей и правовой странице якорей главной нет: ссылки ведут на главную.
  const anchorBase = article || legal || caseSlug || blog ? "/" : "";
  const links = (
    <>
      <a href={`${anchorBase}#how`} className="text-muted hover:text-fg">
        {t("nav.how")}
      </a>
      <a href={`${anchorBase}#pricing`} className="text-muted hover:text-fg">
        {t("nav.pricing")}
      </a>
      <a href={`${anchorBase}#faq`} className="text-muted hover:text-fg">
        {t("nav.faq")}
      </a>
    </>
  );
  const langClass = (l: Locale) =>
    `px-2 py-1.5 font-medium ${l === locale ? "bg-accent/15 text-fg" : "text-muted hover:text-fg"}`;
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-bg/90 backdrop-blur">
      <div className="mx-auto flex w-full max-w-[1440px] items-center gap-6 px-4 xl:px-8 py-3">
        <Link
          to="/"
          search={langSearch(locale)}
          aria-label="FrogFlow"
          className="flex items-center gap-2.5 text-xl"
        >
          <FrogMark className="w-11 rounded-[10px]" />
          <Wordmark />
        </Link>
        <nav className="hidden gap-5 text-sm md:flex">{links}</nav>
        <div className="ml-auto flex items-center gap-3">
          <div
            role="group"
            aria-label={t("nav.language")}
            className="flex overflow-hidden rounded-md border border-line text-xs"
          >
            {SUPPORTED_LOCALES.map((l) =>
              blog ? (
                <Link
                  key={l}
                  to="/blog"
                  search={langSearch(l)}
                  hrefLang={l}
                  aria-current={l === locale ? "true" : undefined}
                  className={langClass(l)}
                >
                  {LANG_LABELS[l]}
                </Link>
              ) : caseSlug ? (
                <Link
                  key={l}
                  to="/cases/$slug"
                  params={{ slug: caseSlug }}
                  search={langSearch(l)}
                  hrefLang={l}
                  aria-current={l === locale ? "true" : undefined}
                  className={langClass(l)}
                >
                  {LANG_LABELS[l]}
                </Link>
              ) : legal ? (
                <Link
                  key={l}
                  to="/legal/$doc"
                  params={{ doc: legal }}
                  search={langSearch(l)}
                  hrefLang={l}
                  aria-current={l === locale ? "true" : undefined}
                  className={langClass(l)}
                >
                  {LANG_LABELS[l]}
                </Link>
              ) : article ? (
                <Link
                  key={l}
                  to="/blog/$slug"
                  params={{ slug: article }}
                  search={langSearch(l)}
                  hrefLang={l}
                  aria-current={l === locale ? "true" : undefined}
                  className={langClass(l)}
                >
                  {LANG_LABELS[l]}
                </Link>
              ) : niche ? (
                <Link
                  key={l}
                  to="/for/$niche"
                  params={{ niche }}
                  search={langSearch(l)}
                  hrefLang={l}
                  aria-current={l === locale ? "true" : undefined}
                  className={langClass(l)}
                >
                  {LANG_LABELS[l]}
                </Link>
              ) : (
                <Link
                  key={l}
                  to="/"
                  search={langSearch(l)}
                  hrefLang={l}
                  aria-current={l === locale ? "true" : undefined}
                  className={langClass(l)}
                >
                  {LANG_LABELS[l]}
                </Link>
              ),
            )}
          </div>
          <Link to="/admin/login" className="text-sm font-semibold hover:text-accent">
            {t("nav.login")}
          </Link>
        </div>
      </div>
      <nav className="flex gap-5 overflow-x-auto px-4 pb-3 text-sm whitespace-nowrap md:hidden">
        {links}
      </nav>
    </header>
  );
}

/** Ширина и заголовок блока тарифов по умолчанию; главная передаёт свои. */
const DEFAULT_WRAP = "mx-auto w-full max-w-[1440px] px-4 xl:px-8";
type BlockLook = { wrap?: string; Title?: (p: { children: ReactNode }) => ReactNode };

/** Свои шаги страницы: у конструктора нет товаров и витрины. */
export type OwnSteps = { title: string; steps: Array<{ title: string; text: string }> };

export function Steps({
  t,
  wrap = DEFAULT_WRAP,
  Title = SectionTitle,
  own,
}: { t: LandingT; own?: OwnSteps } & BlockLook) {
  return (
    <section id="how" className="scroll-mt-20 border-y border-line bg-surface">
      <div className={`${wrap} py-16`}>
        <Title>{own?.title ?? t("steps.title")}</Title>
        <ol className="mt-9 grid gap-0.5 overflow-hidden rounded-3xl bg-line md:grid-cols-3">
          {([1, 2, 3] as const).map((n) => (
            <li key={n} className="grid content-start gap-2 bg-bg p-7">
              <span className="font-display text-4xl leading-none font-bold text-accent">{n}</span>
              {!own && (
                <span className="text-sm font-semibold text-accent">
                  {t(`steps.${n}.time` as LandingKey)}
                </span>
              )}
              <h3 className="font-display text-xl leading-tight">
                {own?.steps[n - 1]?.title ?? t(`steps.${n}.title` as LandingKey)}
              </h3>
              <p className="text-sm text-muted">
                {own?.steps[n - 1]?.text ?? t(`steps.${n}.text` as LandingKey)}
              </p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

const CHANNEL_LABEL: Record<CalcChannel, LandingKey> = {
  telegram: "calc.telegram",
  instagram: "calc.instagram",
  whatsapp: "calc.whatsapp",
};

/** Калькулятор тарифа: только расчёт по реестру и кнопка регистрации, ничего не пишет. */
function TariffCalculator({
  t,
  signup,
  niche,
  page,
  locale,
}: {
  t: LandingT;
  signup: boolean;
  niche: PricingNiche;
  page?: NichePage;
  locale?: Locale;
}) {
  const [channels, setChannels] = useState<CalcChannel[]>(["telegram"]);
  const [annual, setAnnual] = useState(false);
  const { quotes, recommended } = calculate(PLAN_NICHE[niche], channels, annual);
  const best = quotes.find((q) => q.tier === recommended)!;
  const names = (keys: string[]) =>
    keys.map((k) => ADDONS[k as keyof typeof ADDONS].title).join(", ");
  const toggle = (c: CalcChannel) =>
    setChannels((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]));
  return (
    <div className="mt-8 rounded-2xl border border-line bg-surface p-6" data-testid="tariff-calc">
      <h3 className="font-display text-xl font-bold">{t("calc.title")}</h3>
      <p className="mt-1 text-sm text-muted">{t("calc.sub")}</p>
      <fieldset className="mt-4">
        <legend className="text-sm font-semibold">{t("calc.channels")}</legend>
        <div className="mt-2 flex flex-wrap gap-3">
          {CALC_CHANNELS.map((c) => (
            <label
              key={c}
              className="flex cursor-pointer items-center gap-2 rounded-full border border-line px-4 py-2 text-sm"
            >
              <input
                type="checkbox"
                checked={channels.includes(c)}
                disabled={c === "telegram"}
                onChange={() => toggle(c)}
              />
              {t(CHANNEL_LABEL[c])}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="mt-4 flex cursor-pointer items-center gap-2 text-sm">
        <input type="checkbox" checked={annual} onChange={() => setAnnual((v) => !v)} />
        {t("calc.annual", { free: ANNUAL_FREE_MONTHS })}
      </label>
      <div className="mt-5 grid gap-1" aria-live="polite">
        <div className="font-display text-2xl font-bold">
          {t("calc.reco", { tier: TIER_TITLES[best.tier] })}
        </div>
        <div className="text-lg font-semibold tabular-nums">
          {t(annual ? "calc.perMonthYear" : "calc.perMonth", { price: formatTenge(best.perMonth) })}
        </div>
        {annual && (
          <div className="text-sm text-muted tabular-nums">
            {t("calc.year", {
              price: formatTenge(best.yearTotal),
              saving: formatTenge(best.yearSaving),
            })}
          </div>
        )}
        <div className="text-sm text-muted tabular-nums">
          {best.connection === 0
            ? t("calc.setupFree")
            : t("calc.setup", { price: formatTenge(best.connection) })}
        </div>
        {best.included.length > 0 && (
          <div className="text-sm text-muted">
            {t("calc.included", { list: names(best.included) })}
          </div>
        )}
        {best.extra.length > 0 && (
          <div className="text-sm text-muted tabular-nums">
            {t("calc.extras", { list: names(best.extra), price: formatTenge(ADDON_PRICE) })}
          </div>
        )}
      </div>
      <div className="mt-4">
        <div className="text-sm font-semibold">{t("calc.all")}</div>
        <ul className="mt-1 grid gap-1 text-sm text-muted tabular-nums">
          {quotes.map((q) => (
            <li key={q.tier}>
              {`${TIER_TITLES[q.tier]}: ${t("calc.perMonth", { price: formatTenge(q.perMonth) })}`}
            </li>
          ))}
        </ul>
      </div>
      <div className="mt-5">
        {signup ? (
          <Link
            to="/signup"
            search={signupSearch(page, locale, niche)}
            className="btn-primary px-5 py-2.5"
          >
            {t("calc.cta")}
          </Link>
        ) : (
          <Link to="/admin/login" className="btn-primary px-5 py-2.5">
            {t("calc.cta")}
          </Link>
        )}
      </div>
      <p className="mt-3 text-xs text-muted">{t("calc.note")}</p>
    </div>
  );
}

const PRICING_NICHES: PricingNiche[] = ["dig", "cake", "flow", "ai"];

/** Лимиты тарифа строками карточки — из реестра, не из текста. У консультанта ИИ платится с баланса. */
function limitLines(t: LandingT, niche: PricingNiche, plan: PlanKey): string[] {
  const l = tierLimits(plan);
  const out = [
    l.receiptChecks === null
      ? t("pricing.limit.receiptsUnlimited")
      : t("pricing.limit.receipts", { n: l.receiptChecks.toLocaleString("ru-RU") }),
  ];
  if (niche === "ai") out.push(t("pricing.ai.balance"));
  return out;
}

/** Тарифы; с `niche` — только этой ниши, без вкладок. */
export function Pricing({
  t,
  signup,
  niche: fixed,
  page,
  locale,
  wrap = DEFAULT_WRAP,
  Title = SectionTitle,
}: {
  t: LandingT;
  signup: boolean;
  niche?: PricingNiche;
  /** Страница ниши: регистрация откроется с её нишей. */
  page?: NichePage;
  locale?: Locale;
} & BlockLook) {
  const [picked, setNiche] = useState<PricingNiche>("dig");
  const niche = fixed ?? picked;
  return (
    <section id="pricing" className={`${wrap} scroll-mt-20 py-16`}>
      <Title>{t("pricing.title")}</Title>
      <p className="mt-2 max-w-2xl text-muted">
        {t("pricing.sub", { days: TRIAL_DAYS, tier: TIER_TITLES[TRIAL_TIER] })}
      </p>
      {!fixed && (
        <div
          role="group"
          aria-label={t("pricing.nicheLabel")}
          className="mt-6 flex flex-wrap gap-2"
        >
          {PRICING_NICHES.map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={n === niche}
              onClick={() => setNiche(n)}
              className={`rounded-full border px-4 py-2 text-sm font-medium ${
                n === niche
                  ? "border-fg bg-fg text-bg"
                  : "border-line bg-surface text-fg hover:bg-surface-2"
              }`}
            >
              {t(`pricing.niche.${n}` as LandingKey)}
            </button>
          ))}
        </div>
      )}
      <div className="mt-5 grid gap-4 md:grid-cols-3">
        {PLANS.map((p) => {
          const featured = p === FEATURED_PLAN;
          return (
            <div
              key={p}
              className={`flex flex-col rounded-2xl bg-surface p-6 ${
                featured ? "border-2 border-accent" : "border border-line"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-lg font-bold">
                  {p === "basic" ? "Basic" : p === "pro" ? "Pro" : "Business"}
                </h3>
                {featured && (
                  <span className="rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-accent-fg">
                    {t("pricing.featured")}
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm text-muted">{t(`pricing.${p}.for` as LandingKey)}</p>
              <div className="mt-4 font-display text-3xl font-bold tabular-nums">
                {t("pricing.from", { price: formatTenge(PLAN_PRICES[p]) })}
              </div>
              <div className="text-sm text-muted">{t("pricing.perMonth")}</div>
              <div className="mt-1 text-sm text-muted tabular-nums">
                {t("pricing.setup", { price: formatTenge(SETUP_FEES[p]) })}
              </div>
              <ul className="mt-5 mb-6 grid gap-2 text-sm">
                {planFeatureKeys(niche, p).map((k) => (
                  <li key={k}>
                    <span className="font-bold text-accent">✓</span> {t(k)}
                  </li>
                ))}
                {limitLines(t, niche, p).map((line) => (
                  <li key={line} className="text-muted">
                    <span className="font-bold text-accent">✓</span> {line}
                  </li>
                ))}
              </ul>
              {signup ? (
                <Link
                  to="/signup"
                  search={signupSearch(page, locale, niche)}
                  className={`mt-auto ${featured ? "btn-primary" : "btn-secondary"} py-2.5`}
                >
                  {t("pricing.cta")}
                </Link>
              ) : (
                <Link
                  to="/admin/login"
                  className={`mt-auto ${featured ? "btn-primary" : "btn-secondary"} py-2.5`}
                >
                  {t("pricing.cta")}
                </Link>
              )}
            </div>
          );
        })}
      </div>
      <p className="mt-4 text-sm text-muted">
        {ANNUAL_FREE_MONTHS > 0 && <>{t("pricing.annual", { free: ANNUAL_FREE_MONTHS })} </>}
        {t("pricing.addon", { price: formatTenge(ADDON_PRICE) })}{" "}
        {addonForNiche("vip", PLAN_NICHE[niche]) && (
          <>
            {t("pricing.vipAddon", {
              price: formatTenge(PLAN_PRICES.basic + ADDON_MONTHLY_PRICE.vip),
            })}{" "}
          </>
        )}
      </p>
      {/* Калькулятор тарифа открыт сразу: помогает оценить стоимость каналов и года до клика. */}
      <details
        open
        className="group mt-8"
        onToggle={(e) => {
          if (e.currentTarget.open) trackEvent("calculator_use", { niche, page });
        }}
      >
        <summary className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-md border border-line px-4 py-2 text-sm font-semibold hover:border-accent">
          {t("calc.open")}
          <span aria-hidden className="transition-transform group-open:rotate-180">
            ▾
          </span>
        </summary>
        <TariffCalculator t={t} signup={signup} niche={niche} page={page} locale={locale} />
      </details>
    </section>
  );
}

export function Faq({ t, own }: { t: LandingT; own?: Array<{ q: string; a: string }> }) {
  const list =
    own ??
    ([1, 2, 3, 4, 5] as const).map((n) => ({
      q: t(`faq.${n}.q` as LandingKey),
      a: t(`faq.${n}.a` as LandingKey),
    }));
  return (
    <section id="faq" className="mx-auto w-full max-w-3xl scroll-mt-20 px-4 py-16">
      <SectionTitle>{t("faq.title")}</SectionTitle>
      <div className="mt-6 border-b border-line">
        {list.map((x, i) => (
          <details key={x.q} className="group border-t border-line" open={i === 0}>
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 font-semibold [&::-webkit-details-marker]:hidden">
              {x.q}
              <span
                aria-hidden
                className="text-xl text-muted group-open:rotate-45 motion-safe:transition-transform"
              >
                +
              </span>
            </summary>
            <p className="pb-4 text-muted">{x.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

export function FinalCta({ t, signup, page }: { t: LandingT; signup: boolean; page?: NichePage }) {
  const contacts = [
    CONTACTS.telegram && {
      label: "Telegram",
      value: `@${CONTACTS.telegram}`,
      href: `https://t.me/${CONTACTS.telegram}`,
      color: "#1f7ab0",
    },
    CONTACTS.whatsapp && {
      label: "WhatsApp",
      value: `+${CONTACTS.whatsapp}`,
      href: `https://wa.me/${CONTACTS.whatsapp}`,
      color: "#1e8449",
    },
  ].filter((c): c is { label: string; value: string; href: string; color: string } => !!c);
  return (
    <section className="mx-auto w-full max-w-[1440px] px-4 xl:px-8">
      <div
        className={`grid items-center gap-8 rounded-[30px] border border-line bg-[radial-gradient(120%_140%_at_0%_0%,var(--night-moss,var(--surface))_0%,var(--bg)_62%)] px-6 py-10 md:px-12 ${
          contacts.length > 0 ? "md:grid-cols-[auto_1.2fr_1fr]" : "md:grid-cols-[auto_1fr]"
        }`}
      >
        <FrogMark className="hidden w-28 rounded-3xl md:block" />
        <div>
          <h2 className="font-display text-3xl leading-tight font-bold md:text-[40px]">
            {t("final.title")}
          </h2>
          <p className="mt-3 max-w-xl text-muted">
            {t("final.text")} {contacts.length > 0 && t("final.textContacts")}
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            {signup && (
              <Link
                to="/signup"
                search={signupSearch(page)}
                className="btn-primary px-5 py-2.5 text-base"
              >
                {page === "builder" ? t("niche.builder.cta") : t("final.cta")}
              </Link>
            )}
            <Link to="/admin/login" className="btn-secondary px-5 py-2.5 text-base">
              {t("final.login")}
            </Link>
          </div>
        </div>
        {contacts.length > 0 && (
          <div className="grid gap-3">
            {contacts.map((c) => (
              <a
                key={c.label}
                href={c.href}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 hover:border-accent"
              >
                <span
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-xs font-bold text-white"
                  style={{ background: c.color }}
                >
                  {c.label === "Telegram" ? "TG" : "WA"}
                </span>
                <span>
                  <span className="block text-xs text-muted">{c.label}</span>
                  <span className="font-semibold">{c.value}</span>
                </span>
              </a>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

/** Ссылки на кейсы клиентов (/cases/*). */
export function CaseLinks({ locale, className }: { locale: Locale; className?: string }) {
  return (
    <nav aria-label={CASES_NAV_LABEL[locale]} className={className}>
      {CASE_SLUGS.map((slug) => (
        <Link
          key={slug}
          to="/cases/$slug"
          params={{ slug }}
          search={langSearch(locale)}
          className="hover:text-fg"
        >
          {CASE_META[slug][locale].link}
        </Link>
      ))}
    </nav>
  );
}

/** Ссылки на правовые документы платформы (/legal/*). */
export function LegalLinks({ locale, className }: { locale: Locale; className?: string }) {
  return (
    <nav aria-label={LEGAL_NAV_LABEL[locale]} className={className}>
      {LEGAL_DOCS.map((doc) => (
        <Link
          key={doc}
          to="/legal/$doc"
          params={{ doc }}
          search={langSearch(locale)}
          className="hover:text-fg"
        >
          {LEGAL_META[doc][locale].link}
        </Link>
      ))}
    </nav>
  );
}

/** Ссылки на страницы ниш; текущая (`except`) не повторяется. */
export function NicheLinks({
  t,
  locale,
  except,
  className,
}: {
  t: LandingT;
  locale: Locale;
  except?: NichePage;
  className?: string;
}) {
  const pages = openNichePages().filter((p) => p !== except);
  if (pages.length === 0) return null;
  return (
    <nav aria-label={t("niche.linksLabel")} className={className}>
      {pages.map((p) => (
        <Link
          key={p}
          to="/for/$niche"
          params={{ niche: p }}
          search={langSearch(locale)}
          className="hover:text-fg"
        >
          {t(`niche.${p}.link` as LandingKey)}
        </Link>
      ))}
    </nav>
  );
}

export function Footer({ t, locale, article }: { t: LandingT; locale: Locale; article?: boolean }) {
  const anchorBase = article ? "/" : "";
  return (
    <footer className="mt-16 border-t border-line">
      <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 xl:px-8 py-6 text-sm text-muted">
        <span className="flex items-center gap-2.5">
          <FrogMark className="w-9 rounded-lg" />
          <span>
            © <Wordmark /> · {t("footer.tagline")}
          </span>
        </span>
        <NicheLinks t={t} locale={locale} className="flex flex-wrap gap-x-5 gap-y-2" />
        <nav aria-label={t("articles.linksLabel")} className="flex flex-wrap gap-x-5 gap-y-2">
          <Link to="/blog" search={langSearch(locale)} className="hover:text-fg">
            {BLOG_INDEX[locale].h1}
          </Link>
          {ARTICLE_SLUGS.map((slug) => (
            <Link
              key={slug}
              to="/blog/$slug"
              params={{ slug }}
              search={langSearch(locale)}
              className="hover:text-fg"
            >
              {ARTICLES[slug][locale].link}
            </Link>
          ))}
        </nav>
        <span className="flex gap-5">
          <a href={`${anchorBase}#pricing`} className="hover:text-fg">
            {t("nav.pricing")}
          </a>
          <a href={`${anchorBase}#faq`} className="hover:text-fg">
            {t("nav.faq")}
          </a>
          <Link to="/admin/login" className="hover:text-fg">
            {t("footer.login")}
          </Link>
        </span>
        <CaseLinks locale={locale} className="flex flex-wrap gap-x-5 gap-y-2" />
        <LegalLinks locale={locale} className="flex flex-wrap gap-x-5 gap-y-2" />
      </div>
    </footer>
  );
}
