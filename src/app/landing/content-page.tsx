/**
 * Страницы-тексты платформы в виде главной («светлый пруд», theme-enveriq):
 * статьи и их список, кейсы клиентов, правовые документы. Шапка и подвал —
 * те же, что у главной; первый экран появляется одной последовательностью
 * (ev-rise), а оглавление сбоку подсвечивает раздел, до которого дочитали.
 * Остальное без анимаций: текст читают, а не смотрят.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { homeT } from "@/app/i18n/home";
import { landingT } from "@/app/i18n/landing";
import type { Locale } from "@/core/i18n/locale";
import { BRAND } from "./brand";
import { HomeFinal, HomeFooter, HomeHeader, WRAP, type HomeProps } from "./home";
import { delay, useReveal } from "./motion";

/** Подписи страниц-текстов на четырёх языках. */
export const CONTENT_UI: Record<
  Locale,
  { toc: string; minutes: (n: number) => string; updated: string; all: string }
> = {
  ru: {
    toc: "Содержание",
    minutes: (n) => `${n} мин чтения`,
    updated: "Обновлено",
    all: "Все статьи",
  },
  kk: {
    toc: "Мазмұны",
    minutes: (n) => `${n} мин оқу`,
    updated: "Жаңартылды",
    all: "Барлық мақала",
  },
  en: { toc: "Contents", minutes: (n) => `${n} min read`, updated: "Updated", all: "All articles" },
  uz: {
    toc: "Mundarija",
    minutes: (n) => `${n} daqiqa o‘qish`,
    updated: "Yangilangan",
    all: "Barcha maqolalar",
  },
};

/** Минуты чтения: 180 слов в минуту, не меньше одной. */
export function readingMinutes(texts: string[]): number {
  const words = texts.join(" ").split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 180));
}

/** «2026-12-28» → «28.12.2026». */
export function dotDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
}

/** Каркас страницы: шапка главной, содержимое, общий призыв (если `final`) и подвал. */
export function ContentPage({
  locale,
  signup,
  langHref,
  final = true,
  children,
}: {
  locale: Locale;
  signup: boolean;
  langHref: (l: Locale) => string;
  final?: boolean;
  children: ReactNode;
}) {
  const p: HomeProps = { t: homeT(locale, BRAND.name), lt: landingT(locale), locale, signup };
  const root = useRef<HTMLDivElement>(null);
  useReveal(root);
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  return (
    <div ref={root} className="theme-enveriq flex min-h-screen flex-col bg-bg text-fg">
      <HomeHeader {...p} langHref={langHref} />
      <main className="flex-1">{children}</main>
      {final && (
        <div className="mt-20">
          <HomeFinal {...p} />
        </div>
      )}
      <HomeFooter {...p} langHref={langHref} />
    </div>
  );
}

/**
 * Первый экран страницы-текста: точки и лаймовое свечение, как у главной.
 * `kicker` — строка над заголовком (дата, время чтения), `aside` — справа.
 */
export function ContentHero({
  title,
  lead,
  kicker,
  aside,
}: {
  title: ReactNode;
  lead?: string;
  kicker?: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <section className="relative overflow-hidden border-b border-line">
      <div aria-hidden className="enveriq-dots pointer-events-none absolute inset-0" />
      <div
        aria-hidden
        className="pointer-events-none absolute -top-48 right-[-12%] h-[560px] w-[560px] rounded-full bg-[radial-gradient(closest-side,rgb(140_207_46/0.3),transparent)] blur-2xl"
      />
      <div
        className={`${WRAP} relative grid gap-10 pt-12 pb-14 md:pt-20 md:pb-20 ${aside ? "lg:grid-cols-[1.4fr_1fr] lg:items-end" : ""}`}
      >
        <div className="min-w-0 max-w-3xl">
          {kicker && <p className="ev-rise text-sm font-medium text-muted">{kicker}</p>}
          <h1
            style={delay(90)}
            className="ev-rise mt-4 font-display text-[36px] leading-[1.02] text-balance sm:text-[46px] md:text-[58px]"
          >
            {title}
          </h1>
          {lead && (
            <p
              style={delay(220)}
              className="ev-rise mt-6 max-w-2xl text-[17px] leading-relaxed text-muted md:text-lg"
            >
              {lead}
            </p>
          )}
        </div>
        {aside && (
          <div style={delay(320)} className="ev-rise">
            {aside}
          </div>
        )}
      </div>
    </section>
  );
}

export type TextSection = { h: string; p: string[] };

const sectionId = (i: number) => `s${i + 1}`;

/**
 * Текст с оглавлением: на широком экране оглавление липнет слева и
 * подсвечивает раздел, который сейчас читают; на телефоне его нет —
 * разделы и так идут подряд. `after` — блок под текстом (кнопка, ссылки).
 */
export function TocText({
  locale,
  sections,
  after,
}: {
  locale: Locale;
  sections: TextSection[];
  after?: ReactNode;
}) {
  const [active, setActive] = useState(0);
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const els = sections
      .map((_, i) => document.getElementById(sectionId(i)))
      .filter((e): e is HTMLElement => e !== null);
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(Number(e.target.id.slice(1)) - 1);
      },
      { rootMargin: "-20% 0px -70% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [sections]);

  return (
    <div className={`${WRAP} grid gap-12 pt-12 md:pt-16 lg:grid-cols-[240px_minmax(0,1fr)]`}>
      <nav aria-label={CONTENT_UI[locale].toc} className="hidden lg:block">
        <div className="sticky top-24">
          <p className="text-sm font-semibold">{CONTENT_UI[locale].toc}</p>
          <ol className="mt-4 grid gap-1 border-l border-line">
            {sections.map((s, i) => (
              <li key={s.h}>
                <a
                  href={`#${sectionId(i)}`}
                  aria-current={i === active ? "location" : undefined}
                  className={`-ml-px block border-l-2 py-1.5 pl-4 text-sm leading-snug transition-colors ${
                    i === active
                      ? "border-[var(--lime)] font-semibold text-fg"
                      : "border-transparent text-muted hover:text-fg"
                  }`}
                >
                  {s.h}
                </a>
              </li>
            ))}
          </ol>
        </div>
      </nav>
      <div className="min-w-0 max-w-[68ch]">
        {sections.map((s, i) => (
          <section key={s.h} id={sectionId(i)} className="scroll-mt-24 [&+&]:mt-12">
            <h2 className="font-display text-[26px] leading-[1.1] text-balance md:text-[32px]">
              {s.h}
            </h2>
            <span
              aria-hidden
              className="mt-3 block h-1 w-10 -skew-x-12 rounded-sm bg-[var(--lime)]"
            />
            {s.p.map((text) => (
              <p key={text} className="mt-4 text-[17px] leading-[1.7]">
                {text}
              </p>
            ))}
          </section>
        ))}
        {after && <div className="mt-12">{after}</div>}
      </div>
    </div>
  );
}
