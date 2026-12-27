import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { botLookFn, saveBotLookFn } from "@/app/admin/bot-look.functions";
import type { BotLookView } from "@/app/admin/bot-look.server";
import { ButtonsCard, fieldId } from "@/app/admin/bot-look/buttons";
import { draftOf, menuOf, type Draft } from "@/app/admin/bot-look/draft";
import { LookPhone } from "@/app/admin/bot-look/phone";
import { HelpTip } from "@/app/admin/help-panel";
import { adminT, type AdminT } from "@/app/i18n/admin";
import { Card, ErrorBox, PageTitle, useAction } from "@/app/ui";
import type { ButtonKey } from "@/core/bot-look/look";
import { BOT_TEXT_MAX } from "@/core/bot-texts/registry";
import { localeFlags, localeNames, SUPPORTED_LOCALES, type Locale } from "@/core/i18n/locale";

export const Route = createFileRoute("/admin/_authed/bot-look")({
  loader: () => botLookFn(),
  component: BotLookPage,
});

/** Какие языки предлагает бот: галочки, выбранные — в том порядке, как их увидит покупатель. */
function LanguagesCard({
  view,
  languages,
  onChange,
  t,
}: {
  view: BotLookView;
  languages: Locale[];
  onChange: (next: Locale[]) => void;
  t: AdminT;
}) {
  const order = [...languages, ...SUPPORTED_LOCALES.filter((l) => !languages.includes(l))];
  return (
    <Card title={t("botLook.languages")}>
      <div className="mb-3 flex items-start justify-between gap-2">
        <p className="text-sm text-muted">
          {view.multi ? (
            t("botLook.languagesHint")
          ) : (
            <>
              {t("botLook.oneLanguage", { module: t("module.multi_language.title") })}{" "}
              <Link to="/admin/modules" className="text-accent hover:underline">
                {t("botLook.openModules")}
              </Link>
            </>
          )}
        </p>
        <HelpTip article="bot-look" anchor="languages" />
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {order.map((l) => {
          const on = languages.includes(l);
          const i = languages.indexOf(l);
          return (
            <div
              key={l}
              className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 ${on ? "border-accent" : "border-line"}`}
            >
              <label className="flex flex-1 items-center gap-2 text-sm">
                <input
                  type={view.multi ? "checkbox" : "radio"}
                  name="look-language"
                  checked={on}
                  disabled={view.multi && on && languages.length === 1}
                  onChange={() =>
                    onChange(
                      !view.multi ? [l] : on ? languages.filter((x) => x !== l) : [...languages, l],
                    )
                  }
                />
                {localeFlags[l]} {localeNames[l]}
              </label>
              {i > 0 && (
                <button
                  type="button"
                  className="btn-ghost px-2 text-xs"
                  aria-label={t("botLook.first", { name: localeNames[l] })}
                  onClick={() => {
                    const next = [...languages];
                    [next[i - 1], next[i]] = [next[i]!, next[i - 1]!];
                    onChange(next);
                  }}
                >
                  ↑
                </button>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function BotLookPage() {
  const view = Route.useLoaderData();
  const [saved, setSaved] = useState(false);
  // Свежие данные с сервера — правка начинается с них.
  return (
    <Editor key={JSON.stringify(view)} view={view} saved={saved} onSaved={(v) => setSaved(v)} />
  );
}

function Editor({
  view,
  saved,
  onSaved,
}: {
  view: BotLookView;
  saved: boolean;
  onSaved: (v: boolean) => void;
}) {
  const { shop } = Route.useRouteContext();
  const t = adminT(shop.locale);
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>(() => draftOf(view));
  const [chosen, setLocale] = useState<Locale>(view.start);
  const [picked, setPicked] = useState<ButtonKey | null>(null);
  const phone = useRef<HTMLDivElement>(null);
  const locale = draft.languages.includes(chosen) ? chosen : draft.languages[0]!;
  const start = draftOf(view);
  const dirty = JSON.stringify(draft) !== JSON.stringify(start);
  const edit = (change: (d: Draft) => Draft) => {
    setDraft(change);
    if (saved) onSaved(false);
  };
  // Уйти с несохранённым: браузер спросит.
  useEffect(() => {
    if (!dirty) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [dirty]);
  const save = useAction(async () => {
    await saveBotLookFn({
      data: {
        languages: draft.languages,
        menu: menuOf(draft, view),
        welcome: Object.fromEntries(
          SUPPORTED_LOCALES.filter(
            (l) => (draft.welcome[l] ?? "") !== (view.welcome.custom[l] ?? ""),
          ).map((l) => [l, draft.welcome[l] ?? ""]),
        ),
      },
    });
    onSaved(true);
    await router.invalidate();
  });
  const usual = JSON.stringify(menuOf(draft, view)) === "{}";
  return (
    <>
      <PageTitle title={t("botLook.title")} subtitle={t("botLook.subtitle")} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-4">
          <LanguagesCard
            view={view}
            languages={draft.languages}
            onChange={(languages) => edit((d) => ({ ...d, languages }))}
            t={t}
          />
          {draft.languages.length > 1 && (
            <div>
              <div className="label">{t("botLook.editing")}</div>
              <div className="flex flex-wrap gap-2" role="group" aria-label={t("botLook.editing")}>
                {draft.languages.map((l) => (
                  <button
                    key={l}
                    type="button"
                    aria-pressed={l === locale}
                    className={l === locale ? "btn-primary" : "btn-secondary"}
                    onClick={() => setLocale(l)}
                  >
                    {localeNames[l]}
                  </button>
                ))}
              </div>
              <p className="mt-1 text-xs text-muted">{t("botLook.editingHint")}</p>
            </div>
          )}
          <Card title={t("botLook.welcome")}>
            <p id="look-welcome-hint" className="mb-2 text-sm text-muted">
              {t("botLook.welcomeHint")}
            </p>
            <textarea
              aria-label={t("botLook.welcome")}
              aria-describedby="look-welcome-hint"
              className="input min-h-28"
              value={draft.welcome[locale] ?? ""}
              maxLength={BOT_TEXT_MAX}
              placeholder={view.welcome.standard[locale]}
              onChange={(e) => {
                const text = e.target.value;
                edit((d) => {
                  const { [locale]: _old, ...rest } = d.welcome;
                  return { ...d, welcome: text ? { ...rest, [locale]: text } : rest };
                });
              }}
            />
            <Link
              to="/admin/bot-texts"
              className="mt-2 inline-block text-sm text-accent hover:underline"
            >
              {t("botLook.moreTexts")}
            </Link>
          </Card>
          <ButtonsCard
            view={view}
            draft={draft}
            locale={locale}
            picked={picked}
            onPick={setPicked}
            edit={edit}
            t={t}
          />
        </div>
        <div ref={phone} className="scroll-mt-4 lg:sticky lg:top-4 lg:self-start">
          <div className="label">{t("botLook.phone")}</div>
          <LookPhone
            view={view}
            draft={draft}
            locale={locale}
            picked={picked}
            onPick={(key) => {
              setPicked(key);
              document.getElementById(fieldId(key))?.focus();
            }}
            t={t}
          />
          <p className="mt-2 text-xs text-muted">{t("botLook.phoneHint")}</p>
        </div>
      </div>
      <div className="sticky bottom-14 z-20 mt-6 space-y-2 border-t border-line bg-bg py-3 max-md:pr-16 md:bottom-0">
        <ErrorBox error={save.error} />
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn-primary"
            disabled={save.busy || !dirty}
            onClick={() => void save.run().catch(() => {})}
          >
            {t("botLook.save")}
          </button>
          {dirty && (
            <button type="button" className="btn-secondary" onClick={() => setDraft(start)}>
              {t("botLook.undo")}
            </button>
          )}
          {!dirty && !usual && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() =>
                edit((d) => ({
                  ...draftOf({ ...view, menu: {} }),
                  languages: d.languages,
                  welcome: d.welcome,
                }))
              }
            >
              {t("botLook.standard")}
            </button>
          )}
          <button
            type="button"
            className="btn-ghost lg:hidden"
            onClick={() => phone.current?.scrollIntoView({ block: "start" })}
          >
            {t("botLook.toPhone")}
          </button>
          {dirty ? (
            <span className="text-xs text-muted max-md:hidden">{t("botLook.unsaved")}</span>
          ) : (
            saved && (
              <span role="status" className="text-xs text-ok">
                {t("botLook.saved")}
              </span>
            )
          )}
        </div>
      </div>
    </>
  );
}
