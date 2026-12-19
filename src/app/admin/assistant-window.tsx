import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import type { AdminT } from "@/app/i18n/admin";
import type { Locale } from "@/core/i18n/locale";
import {
  shopAssistantAskFn,
  shopAssistantStateFn,
  shopAssistantYesFn,
} from "@/app/admin/shop-assistant.functions";

/**
 * ИИ-окно магазина (Яков 19.12): при входе в админку продавец попадает в окно
 * помощника. Само открывается один раз за вход и только если ИИ-баланс есть;
 * без баланса — только кнопка в углу, ИИ не навязываем. Разговор хранится в
 * этой вкладке (sessionStorage) и уходит помощнику последними репликами.
 */

type Msg = {
  role: "user" | "assistant";
  text: string;
  /** Предложение под «Да» (4 случая); после ответа — снято. */
  yes?: { id: string; kind: "money" | "broadcast" | "delete" | "requisites"; summary: string };
  note?: "error";
};

const KEY = (botId: string) => `ai-window:${botId}`;
const SEEN = (botId: string) => `ai-window-seen:${botId}`;

function load(botId: string): Msg[] {
  try {
    const raw = sessionStorage.getItem(KEY(botId));
    return raw ? (JSON.parse(raw) as Msg[]) : [];
  } catch {
    return [];
  }
}

export function AssistantWindow({
  t,
  botId,
  locale,
  enabled,
}: {
  t: AdminT;
  botId: string;
  locale: Locale;
  enabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [off, setOff] = useState(false);
  // Пока не знаем, открывать ли окно само, не рисуем ничего: без мигания кнопки.
  const [ready, setReady] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!enabled) return;
    setMsgs(load(botId));
    let alive = true;
    shopAssistantStateFn()
      .then((s) => {
        if (!alive) return;
        setOff(!s.available);
        if (s.autoOpen && !sessionStorage.getItem(SEEN(botId))) {
          sessionStorage.setItem(SEEN(botId), "1");
          setOpen(true);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setReady(true);
      });
    return () => {
      alive = false;
    };
  }, [botId, enabled]);

  useEffect(() => {
    if (!enabled) return;
    try {
      sessionStorage.setItem(KEY(botId), JSON.stringify(msgs.slice(-40)));
    } catch {
      /* полная память вкладки — разговор просто не сохранится */
    }
    end.current?.scrollIntoView({ block: "end" });
  }, [msgs, botId, enabled]);

  if (!enabled || !ready) return null;

  const send = async () => {
    const said = text.trim();
    if (!said || busy) return;
    const history = msgs
      .filter((m) => !m.note)
      .map((m) => ({ role: m.role, text: m.text }))
      .filter((m) => m.text)
      .slice(-20);
    setMsgs((m) => [...m, { role: "user", text: said }]);
    setText("");
    setBusy(true);
    try {
      const r = await shopAssistantAskFn({ data: { text: said, history, lang: locale } });
      const add: Msg =
        r.kind === "reply"
          ? {
              role: "assistant",
              text: r.text || (r.pending ? "" : t("aiWindow.done")),
              ...(r.pending
                ? { yes: { id: r.pending.id, kind: r.pending.kind, summary: r.pending.summary } }
                : {}),
            }
          : {
              role: "assistant",
              text: t(
                r.kind === "short"
                  ? "aiWindow.short"
                  : r.kind === "off"
                    ? "aiWindow.off"
                    : "aiWindow.failed",
              ),
              note: "error",
            };
      setMsgs((m) => [...m, add]);
    } catch {
      setMsgs((m) => [...m, { role: "assistant", text: t("aiWindow.failed"), note: "error" }]);
    } finally {
      setBusy(false);
    }
  };

  const answer = async (i: number, yes: boolean) => {
    const id = msgs[i]?.yes?.id;
    if (!id || busy) return;
    setBusy(true);
    // Кнопки снимаются сразу: «Да» выполняется один раз.
    setMsgs((m) => m.map((x, k) => (k === i ? { ...x, yes: undefined } : x)));
    try {
      const r = await shopAssistantYesFn({ data: { id, yes } });
      const said = r.ok
        ? t("aiWindow.done")
        : r.reason === "declined"
          ? t("aiWindow.declined")
          : r.reason === "expired" || r.reason === "gone" || r.reason === "foreign"
            ? t("aiWindow.expired")
            : t("aiWindow.refused", { reason: r.reason });
      setMsgs((m) => [...m, { role: "assistant", text: said }]);
    } catch {
      setMsgs((m) => [...m, { role: "assistant", text: t("aiWindow.failed"), note: "error" }]);
    } finally {
      setBusy(false);
    }
  };

  if (!open)
    return (
      <button
        type="button"
        aria-label={t("aiWindow.open")}
        title={t("aiWindow.open")}
        className="fixed bottom-36 right-4 z-20 flex h-11 w-11 items-center justify-center rounded-full bg-accent text-lg text-accent-fg shadow-lg md:bottom-20"
        onClick={() => setOpen(true)}
      >
        ✨
      </button>
    );

  return (
    <section
      role="dialog"
      aria-label={t("aiWindow.title")}
      className="fixed inset-x-0 bottom-0 z-40 flex h-[85vh] flex-col border-t border-line bg-surface shadow-2xl md:inset-x-auto md:bottom-4 md:right-4 md:h-[70vh] md:w-[420px] md:rounded-xl md:border"
    >
      <header className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 className="font-semibold">✨ {t("aiWindow.title")}</h2>
        <div className="flex gap-1">
          <button
            type="button"
            className="btn-ghost text-xs"
            onClick={() => setMsgs([])}
            disabled={busy || !msgs.length}
          >
            {t("aiWindow.clear")}
          </button>
          <button type="button" className="btn-ghost text-xs" onClick={() => setOpen(false)}>
            {t("aiWindow.close")}
          </button>
        </div>
      </header>
      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-sm">
        <p className="text-muted">{off ? t("aiWindow.off") : t("aiWindow.hello")}</p>
        {msgs.map((m, i) => (
          <div key={i} className={m.role === "user" ? "text-right" : ""}>
            {m.text && (
              <div
                className={`inline-block max-w-[90%] whitespace-pre-wrap rounded-lg px-3 py-2 text-left ${
                  m.role === "user"
                    ? "bg-accent text-accent-fg"
                    : m.note
                      ? "border border-danger"
                      : "border border-line"
                }`}
              >
                {m.text}
              </div>
            )}
            {m.yes && (
              <div className="mt-2 rounded-lg border border-line p-3 text-left">
                <p className="text-xs font-semibold">{t(`aiWindow.kind.${m.yes.kind}`)}</p>
                <p className="mt-1 break-words text-xs text-muted">{m.yes.summary}</p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    onClick={() => void answer(i, true)}
                  >
                    {t("aiWindow.yes")}
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    disabled={busy}
                    onClick={() => void answer(i, false)}
                  >
                    {t("aiWindow.no")}
                  </button>
                </div>
              </div>
            )}
            {m.note && m.text === t("aiWindow.short") && (
              <Link to="/admin/ai-balance" className="mt-1 block text-xs underline">
                {t("aiWindow.topup")}
              </Link>
            )}
          </div>
        ))}
        {busy && <p className="text-muted">{t("aiWindow.thinking")}</p>}
        <div ref={end} />
      </div>
      <form
        className="flex gap-2 border-t border-line p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <textarea
          className="input min-h-[44px] flex-1 resize-none"
          rows={2}
          value={text}
          maxLength={4000}
          placeholder={t("aiWindow.placeholder")}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <button type="submit" className="btn" disabled={busy || !text.trim() || off}>
          {t("aiWindow.send")}
        </button>
      </form>
      <p className="px-3 pb-2 text-[11px] text-muted">{t("aiWindow.cost")}</p>
    </section>
  );
}
