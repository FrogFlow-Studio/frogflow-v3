import { useEffect, useRef, type ReactNode } from "react";
import type { AdminT } from "@/app/i18n/admin";
import { arrangeMenu, ownKey, ownLabel, ownText, type ButtonKey } from "@/core/bot-look/look";
import { fillText } from "@/core/bot-texts/registry";
import { localeFlags, localeNames, type Locale } from "@/core/i18n/locale";
import type { BotLookView } from "../bot-look.server";
import { menuOf, type Draft } from "./draft";

function Bubble({ children, mine }: { children: ReactNode; mine?: boolean }) {
  return (
    <div
      className={`w-fit max-w-[85%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap break-words ${mine ? "ml-auto rounded-br-sm bg-accent/15" : "rounded-bl-sm border border-line bg-surface"}`}
    >
      {children}
    </div>
  );
}

/** Телефон покупателя: те же правила меню, что у бота, по ещё не сохранённой правке. */
export function LookPhone({
  view,
  draft,
  locale,
  picked,
  onPick,
  t,
}: {
  view: BotLookView;
  draft: Draft;
  locale: Locale;
  picked: ButtonKey | null;
  onPick: (key: ButtonKey) => void;
  t: AdminT;
}) {
  const menu = menuOf(draft, view);
  const named = {
    ...menu,
    own: menu.own?.map((b) =>
      ownLabel(b, locale) ? b : { ...b, label: { [locale]: t("botLook.ownNew") } },
    ),
  };
  const rows = arrangeMenu(view.rows[locale], named, locale);
  const own = named.own?.find((b) => ownKey(b.id) === picked);
  const welcome = draft.welcome[locale]?.trim();
  // Ответ своей кнопки — внизу переписки. Двигаем только её: страница стоит на месте.
  const chat = useRef<HTMLDivElement>(null);
  const reply = own ? `${own.id}:${ownText(own, locale)}:${own.url ?? ""}` : "";
  useEffect(() => {
    const box = chat.current;
    if (box) box.scrollTop = reply ? box.scrollHeight : 0;
  }, [reply]);
  return (
    <div
      data-testid="look-phone"
      className="flex h-[36rem] flex-col overflow-hidden rounded-[1.75rem] border-4 border-fg/80 bg-surface-2"
    >
      <div className="border-b border-line bg-surface px-4 py-2.5 text-sm font-semibold">
        <div className="truncate">{view.shopName}</div>
      </div>
      <div ref={chat} className="flex-1 space-y-2 overflow-y-auto p-3">
        <Bubble mine>/start</Bubble>
        {draft.languages.length > 1 && (
          <div className="max-w-[85%] space-y-1" data-testid="look-languages">
            <Bubble>{view.askLanguage}</Bubble>
            {draft.languages.map((l) => (
              <div key={l} className="rounded-lg bg-fg/10 px-2 py-1.5 text-center text-xs">
                {localeFlags[l]} {localeNames[l]}
              </div>
            ))}
          </div>
        )}
        <Bubble>
          {welcome ? fillText(welcome, { shop: view.shopName }) : view.welcome.standard[locale]}
        </Bubble>
        {own && (
          <>
            <Bubble mine>{ownLabel(own, locale)}</Bubble>
            <div className="max-w-[85%] space-y-1">
              <Bubble>{ownText(own, locale) || "…"}</Bubble>
              {own.url?.trim() && (
                <div className="rounded-lg bg-fg/10 px-2 py-1.5 text-center text-xs">
                  {ownLabel(own, locale)} ↗
                </div>
              )}
            </div>
          </>
        )}
      </div>
      <div className="space-y-1 border-t border-line bg-surface p-2" data-testid="look-menu">
        <div className="mb-1 rounded-full border border-line px-3 py-1.5 text-xs text-muted">
          {t("botLook.message")}
        </div>
        {rows.map((row) => (
          <div key={row.map((c) => c.key).join()} className="flex gap-1">
            {row.map((c) => (
              <button
                key={c.key}
                type="button"
                className={`min-w-0 flex-1 truncate rounded-lg px-2 py-2 text-center text-sm ${picked === c.key ? "bg-accent text-accent-fg" : "bg-surface-2 hover:bg-line"}`}
                onClick={() => onPick(c.key)}
              >
                {c.text}
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
