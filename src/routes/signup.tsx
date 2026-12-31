import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { readPlatformAttribution, readWebSource, rememberWebSource } from "@/app/storefront/source";
import { PLATFORM_SOURCE_SLUG, SIGNUP_PAGES } from "@/core/signup/origin";
import { signupEnabledFn, signupFn } from "@/app/signup/signup.functions";
import { SIGNUP_VERTICALS, type SignupVertical } from "@/app/signup/builder-choice";
import { CHALLENGE_MIN_FILL_MS, solveChallenge } from "@/app/signup/challenge-solve";
import { loadGoogleAds, reportSignupConversion, trackEvent } from "@/app/landing/google-ads";
import { BrandLogo } from "@/app/landing/home";
import { CONTACTS } from "@/app/landing/config";
import { langSearch } from "@/app/landing/sections";
import { VERTICALS } from "@/core/verticals/registry";
import { ErrorBox, Field, ThemeToggle, useAction } from "@/app/ui";
import { SUPPORTED_LOCALES, isLocale, type Locale } from "@/core/i18n/locale";
import { signupErrorText, signupT, signupVerticalTitle } from "@/app/signup/i18n";

/** Пункт «Свой бот» в выборе ниши: виден, пока открыт BUILDER_SIGNUP. */
const BUILDER_CHOICE = "builder";
const LOCALE_LABELS: Record<Locale, string> = { ru: "RU", kk: "KZ", en: "EN", uz: "UZ" };

export const Route = createFileRoute("/signup")({
  headers: () => ({
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "frame-ancestors 'none'",
  }),
  head: ({ match }) => ({
    meta: [
      { title: signupT(isLocale(match.search.lang) ? match.search.lang : "ru")("meta.title") },
    ],
  }),
  // Со страницы ниши лендинга: какая ниша выбрана и откуда пришли. Чужое — молча отбрасывается.
  validateSearch: z.object({
    vertical: z
      .string()
      .optional()
      .catch(undefined)
      .transform((v) =>
        (SIGNUP_VERTICALS as readonly string[]).includes(v ?? "") || v === BUILDER_CHOICE
          ? (v as SignupVertical | typeof BUILDER_CHOICE)
          : undefined,
      ),
    /** Язык главной, с которой пришли: форма и ошибки — на нём. */
    lang: z.enum(SUPPORTED_LOCALES).optional().catch(undefined),
    from: z.enum(SIGNUP_PAGES).optional().catch(undefined),
    partner: z
      .string()
      .regex(/^[a-z0-9][a-z0-9-]{2,29}$/)
      .optional()
      .catch(undefined),
    /** Ссылка-приглашение от другого автора (core/invites); проверяет сервер. */
    invite: z.string().max(80).optional().catch(undefined),
  }),
  loader: () => signupEnabledFn(),
  component: SignupPage,
});

function SignupPage() {
  const { enabled, challenge: initialChallenge, builder } = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = useNavigate();
  const locale: Locale = search.lang ?? "ru";
  const t = signupT(locale);
  const [challenge, setChallenge] = useState(initialChallenge);
  const [challengeAt, setChallengeAt] = useState(() => Date.now());
  const [showPass, setShowPass] = useState(false);
  const [username, setUsername] = useState("");
  const startedRef = useRef(false);
  const solvedRef = useRef<{ challenge: string; promise: Promise<string> } | null>(null);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  useEffect(() => rememberWebSource(PLATFORM_SOURCE_SLUG, window.location.search), []);
  useEffect(() => loadGoogleAds(), []);

  // Запускаем решение PoW в фоне, как только пользователь начал заполнять форму,
  // чтобы нажатие «Попробовать» не тормозило на слабых телефонах.
  const warmChallenge = (ch: string) => {
    if (!ch || solvedRef.current?.challenge === ch) return;
    solvedRef.current = { challenge: ch, promise: solveChallenge(ch) };
  };

  const onFormFocus = () => {
    if (!startedRef.current) {
      startedRef.current = true;
      trackEvent("signup_start", { vertical: search.vertical ?? "digital", from: search.from });
    }
    warmChallenge(challenge);
  };

  const {
    run,
    busy,
    error: rawError,
  } = useAction(async (f: FormData) => {
    // Если браузер автозаполнил форму быстрее 3 с — мягко дожидаемся остатка CHALLENGE_MIN_FILL_MS.
    const elapsed = Date.now() - challengeAt;
    if (elapsed < CHALLENGE_MIN_FILL_MS) {
      await new Promise((r) => setTimeout(r, CHALLENGE_MIN_FILL_MS - elapsed + 100));
    }
    warmChallenge(challenge);
    const answer = await solvedRef.current!.promise;
    const own = String(f.get("vertical")) === BUILDER_CHOICE;
    const attr = readPlatformAttribution();
    try {
      const done = await signupFn({
        data: {
          name: String(f.get("name")),
          username: String(f.get("username")).trim().toLowerCase(),
          password: String(f.get("password")),
          vertical: own ? "digital" : (String(f.get("vertical")) as SignupVertical),
          ...(own ? { builder: true } : {}),
          contact: String(f.get("contact") || "") || undefined,
          website: String(f.get("website") || ""),
          challenge,
          answer,
          locale,
          source: attr?.source ?? readWebSource(PLATFORM_SOURCE_SLUG),
          page: search.from,
          gclid: attr?.gclid,
          gbraid: attr?.gbraid,
          wbraid: attr?.wbraid,
          yclid: attr?.yclid,
          fbclid: attr?.fbclid,
          utm_medium: attr?.utm_medium,
          utm_term: attr?.utm_term,
          utm_content: attr?.utm_content,
          landing: attr?.landing,
          partner: search.partner,
          invite: search.invite,
        },
      });
      // Только после успешного ответа: передаём transaction_id и контакт (Enhanced Conversions).
      await reportSignupConversion(undefined, undefined, {
        transactionId: done.botId,
        value: 19900,
        currency: "KZT",
        contact: String(f.get("contact") || "") || undefined,
      });
      await navigate({ to: done.builder ? "/admin/builder" : "/admin" });
    } catch (err) {
      trackEvent("signup_error", { from: search.from });
      // Обновляем challenge после любой ошибки, чтобы повторная отправка никогда не падала по устаревшему nonce.
      void signupEnabledFn()
        .then((fresh) => {
          if (fresh.enabled && fresh.challenge) {
            setChallenge(fresh.challenge);
            setChallengeAt(Date.now());
            solvedRef.current = null;
          }
        })
        .catch(() => {});
      throw err;
    }
  });
  const error = rawError ? new Error(signupErrorText(locale, rawError)) : null;

  const helpLinks = (
    <span className="inline-flex items-center gap-2">
      {CONTACTS.telegram && (
        <a
          href={`https://t.me/${CONTACTS.telegram}`}
          target="_blank"
          rel="noreferrer"
          className="text-accent hover:underline"
          onClick={() => trackEvent("contact_click", { channel: "telegram", place: "signup" })}
        >
          Telegram
        </a>
      )}
      {CONTACTS.telegram && CONTACTS.whatsapp && <span>·</span>}
      {CONTACTS.whatsapp && (
        <a
          href={`https://wa.me/${CONTACTS.whatsapp}`}
          target="_blank"
          rel="noreferrer"
          className="text-accent hover:underline"
          onClick={() => trackEvent("contact_click", { channel: "whatsapp", place: "signup" })}
        >
          WhatsApp
        </a>
      )}
    </span>
  );

  if (!enabled) {
    return (
      <main className="mx-auto max-w-sm px-4 py-20 text-center">
        <h1 className="text-lg font-semibold">{t("closed.title")}</h1>
        <p className="mt-2 text-sm text-muted">{t("closed.text")}</p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3 text-sm">
          {helpLinks}
          <span>·</span>
          <Link to="/admin/login" className="text-accent hover:underline">
            {t("form.login")}
          </Link>
        </div>
      </main>
    );
  }
  return (
    <main className="flex min-h-screen flex-col">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3 px-4 py-5">
        <Link to="/" search={langSearch(locale)} aria-label="FrogFlow">
          <BrandLogo />
        </Link>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1" role="group" aria-label="Language">
            {SUPPORTED_LOCALES.map((l) => (
              <Link
                key={l}
                to="/signup"
                search={{ ...search, lang: l === "ru" ? undefined : l }}
                className={`rounded-md px-2 py-1 text-xs font-medium ${
                  locale === l ? "bg-accent/15 text-accent" : "text-muted hover:text-fg"
                }`}
              >
                {LOCALE_LABELS[l]}
              </Link>
            ))}
          </div>
          <ThemeToggle labels={{ light: t("theme.light"), dark: t("theme.dark") }} />
        </div>
      </header>
      <section className="mx-auto w-full max-w-md flex-1 px-4 pt-4 pb-16 md:pt-10">
        <span className="inline-block rounded-full border border-accent/30 bg-accent/10 px-3 py-1 text-xs font-medium text-accent">
          {t("form.trialBadge")}
        </span>
        <h1 className="mt-3 text-2xl font-semibold">{t("form.title")}</h1>
        <p className="mt-2 text-sm text-muted">{t("form.lead")}</p>
        <form
          className="card mt-5 space-y-4 p-5"
          onFocus={onFormFocus}
          onSubmit={(e: FormEvent<HTMLFormElement>) => {
            e.preventDefault();
            void run(new FormData(e.currentTarget)).catch(() => {});
          }}
        >
          <Field label={t("form.name")}>
            <input
              className="input"
              name="name"
              required
              minLength={2}
              maxLength={120}
              placeholder={t("form.namePlaceholder")}
            />
          </Field>
          <Field label={t("form.vertical")}>
            <select
              className="input"
              name="vertical"
              defaultValue={
                search.vertical && (search.vertical !== BUILDER_CHOICE || builder)
                  ? search.vertical
                  : "digital"
              }
            >
              {SIGNUP_VERTICALS.map((k) => (
                <option key={k} value={k}>
                  {signupVerticalTitle(locale, k, VERTICALS[k].title)}
                </option>
              ))}
              {builder && <option value={BUILDER_CHOICE}>{t("form.builder")}</option>}
            </select>
          </Field>
          <Field label={t("form.username")} hint={t("form.usernameHint")}>
            <input
              className="input"
              name="username"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s+/g, ""))}
              pattern="[a-z0-9][a-z0-9_.\-]{2,39}"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="myshop"
            />
          </Field>
          <Field label={t("form.password")} hint={t("form.passwordHint")}>
            <div className="relative">
              <input
                className="input pr-20"
                name="password"
                type={showPass ? "text" : "password"}
                required
                minLength={8}
                autoComplete="new-password"
              />
              <button
                type="button"
                className="btn-ghost absolute top-1/2 right-1.5 -translate-y-1/2 px-2 py-1 text-xs"
                onClick={() => setShowPass((v) => !v)}
              >
                {showPass ? t("form.hidePassword") : t("form.showPassword")}
              </button>
            </div>
          </Field>
          <Field label={t("form.contact")} hint={t("form.contactHint")}>
            <input
              className="input"
              name="contact"
              required
              maxLength={200}
              autoComplete="tel"
              placeholder="+7 700 000 00 00 · @username"
            />
          </Field>
          <input name="website" className="hidden" tabIndex={-1} autoComplete="off" />
          <ErrorBox error={error} />
          {error && (
            <p className="text-center text-xs text-muted">
              {t("form.helpPrefix")} {helpLinks}
            </p>
          )}
          <button type="submit" className="btn-primary min-h-11 w-full" disabled={busy}>
            {busy ? t("form.busy") : t("form.submit")}
          </button>
          <p className="text-center text-[11px] leading-relaxed text-muted">
            {t("form.legalBefore")}{" "}
            <Link
              to="/legal/$doc"
              params={{ doc: "terms" }}
              search={langSearch(locale)}
              className="underline hover:text-fg"
            >
              {t("form.terms")}
            </Link>{" "}
            {t("form.legalAnd")}{" "}
            <Link
              to="/legal/$doc"
              params={{ doc: "privacy" }}
              search={langSearch(locale)}
              className="underline hover:text-fg"
            >
              {t("form.privacy")}
            </Link>
            .
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-xs text-muted">
            <span>
              {t("form.haveShop")}{" "}
              <Link to="/admin/login" className="text-accent hover:underline">
                {t("form.login")}
              </Link>
            </span>
            <span>
              {t("form.helpPrefix")} {helpLinks}
            </span>
          </div>
        </form>
      </section>
    </main>
  );
}
