import type { AdminT } from "@/app/i18n/admin";
import { HelpTip } from "@/app/admin/help-panel";
import { Badge, Card, Field } from "@/app/ui";
import {
  LABEL_MAX,
  OWN_MAX,
  ownKey,
  ownLabel,
  type ButtonKey,
  type MenuKey,
  type OwnButton,
} from "@/core/bot-look/look";
import { BOT_TEXT_MAX } from "@/core/bot-texts/registry";
import type { Locale } from "@/core/i18n/locale";
import type { BotLookView } from "../bot-look.server";
import {
  addOwn,
  canJoin,
  hide,
  move,
  removeOwn,
  setLabel,
  setOwn,
  show,
  toggleJoin,
  type Draft,
} from "./draft";

export const fieldId = (key: ButtonKey) => `look-${key.replace(":", "-")}`;

type Edit = (change: (d: Draft) => Draft) => void;

function OwnFields({
  b,
  locale,
  edit,
  t,
  last,
}: {
  b: OwnButton;
  locale: Locale;
  edit: Edit;
  t: AdminT;
  last: boolean;
}) {
  return (
    <div className="mt-3 space-y-3">
      <Field label={t("botLook.ownText")} hint={t("botLook.ownTextHint")}>
        <textarea
          className="input min-h-20"
          value={b.text[locale] ?? ""}
          maxLength={BOT_TEXT_MAX}
          onChange={(e) => edit((d) => setOwn(d, b.id, { text: e.target.value }, locale))}
        />
      </Field>
      <Field label={t("botLook.ownUrl")}>
        <input
          className="input"
          inputMode="url"
          value={b.url ?? ""}
          maxLength={500}
          placeholder="https://"
          onChange={(e) => edit((d) => setOwn(d, b.id, { url: e.target.value }, locale))}
        />
      </Field>
      <button
        type="button"
        className="btn-ghost text-xs text-danger"
        disabled={last}
        onClick={() => edit((d) => removeOwn(d, b.id))}
      >
        {t("botLook.ownDelete")}
      </button>
    </div>
  );
}

/** Кнопки меню: название на выбранном языке, порядок, ряд, скрыть; ниже — скрытые и своя новая. */
export function ButtonsCard({
  view,
  draft,
  locale,
  picked,
  onPick,
  edit,
  t,
}: {
  view: BotLookView;
  draft: Draft;
  locale: Locale;
  picked: ButtonKey | null;
  onPick: (key: ButtonKey) => void;
  edit: Edit;
  t: AdminT;
}) {
  const standard = new Map(view.rows[locale].flat().map((c) => [c.key, c.text]));
  const nameOf = (key: ButtonKey) => {
    const own = draft.own.find((b) => ownKey(b.id) === key);
    if (own) return ownLabel(own, locale) || t("botLook.ownNew");
    return draft.labels[key as MenuKey]?.[locale] ?? standard.get(key) ?? key;
  };
  const hidden = draft.hidden.filter((k) => standard.has(k));
  const last = draft.items.length < 2;
  return (
    <Card title={t("botLook.buttons")}>
      <div className="mb-3 flex items-start justify-between gap-2">
        <p className="text-sm text-muted">{t("botLook.buttonsHint")}</p>
        <HelpTip article="bot-look" anchor="buttons" />
      </div>
      <ul className="space-y-2">
        {draft.items.map((it, i) => {
          const own = draft.own.find((b) => ownKey(b.id) === it.key);
          const name = nameOf(it.key);
          return (
            <li
              key={it.key}
              data-testid={fieldId(it.key)}
              className={`rounded-lg border p-3 ${it.join ? "ml-6" : ""} ${picked === it.key ? "border-accent" : "border-line"}`}
            >
              {own && (
                <div className="mb-2">
                  <Badge tone="accent">{t("botLook.ownBadge")}</Badge>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id={fieldId(it.key)}
                  className="input min-w-40 flex-1"
                  aria-label={
                    own
                      ? t("botLook.ownLabel")
                      : t("botLook.name", { name: standard.get(it.key) ?? it.key })
                  }
                  value={
                    own
                      ? (own.label[locale] ?? "")
                      : (draft.labels[it.key as MenuKey]?.[locale] ?? "")
                  }
                  maxLength={LABEL_MAX}
                  placeholder={own ? t("botLook.ownLabel") : standard.get(it.key)}
                  onFocus={() => onPick(it.key)}
                  onChange={(e) => {
                    const text = e.target.value;
                    edit((d) =>
                      own
                        ? setOwn(d, own.id, { label: text }, locale)
                        : setLabel(d, it.key as MenuKey, locale, text),
                    );
                  }}
                />
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    className="btn-secondary px-3"
                    aria-label={t("botLook.up", { name })}
                    disabled={i === 0}
                    onClick={() => edit((d) => move(d, it.key, -1))}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="btn-secondary px-3"
                    aria-label={t("botLook.down", { name })}
                    disabled={i === draft.items.length - 1}
                    onClick={() => edit((d) => move(d, it.key, 1))}
                  >
                    ↓
                  </button>
                  {!own && (
                    <button
                      type="button"
                      className="btn-ghost text-xs"
                      aria-label={t("botLook.hideOf", { name })}
                      disabled={last}
                      onClick={() => edit((d) => hide(d, it.key as MenuKey))}
                    >
                      {t("botLook.hide")}
                    </button>
                  )}
                </div>
              </div>
              {(it.join || canJoin(draft, it.key)) && (
                <label className="mt-2 flex w-fit items-center gap-2 text-xs text-muted">
                  <input
                    type="checkbox"
                    checked={it.join}
                    onChange={() => edit((d) => toggleJoin(d, it.key))}
                  />
                  {t("botLook.join")}
                </label>
              )}
              {own && <OwnFields b={own} locale={locale} edit={edit} t={t} last={last} />}
            </li>
          );
        })}
      </ul>
      <div className="mt-3">
        {draft.own.length < OWN_MAX ? (
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              const id = Math.random().toString(36).slice(2, 10) || "own";
              edit((d) => addOwn(d, id));
              onPick(ownKey(id));
            }}
          >
            {t("botLook.addOwn")}
          </button>
        ) : (
          <p className="text-xs text-muted">{t("botLook.ownLimit", { n: OWN_MAX })}</p>
        )}
      </div>
      {hidden.length > 0 && (
        <div className="mt-4 border-t border-line pt-3">
          <div className="label">{t("botLook.hiddenTitle")}</div>
          <div className="flex flex-wrap gap-2">
            {hidden.map((k) => (
              <button
                key={k}
                type="button"
                className="btn-secondary text-xs"
                onClick={() => edit((d) => show(d, k))}
              >
                {t("botLook.show", { name: nameOf(k) })}
              </button>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}
