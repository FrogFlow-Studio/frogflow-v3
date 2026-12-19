import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ru as WindowDict } from "@/app/i18n/admin/assistant-window";
import type { Locale } from "@/core/i18n/locale";
import type { ConfirmKind } from "@/core/assistant/agent/policy";

/**
 * ИИ-окно (Яков 19.12): при входе продавец в админку, оператор в пульт
 * попадают в окно помощника. Само открывается один раз за вход, если сервер
 * говорит autoOpen (магазину — только при ИИ-балансе; без него — кнопка в
 * углу, ИИ не навязываем). Разговор хранится в этой вкладке (sessionStorage)
 * и уходит помощнику последними репликами.
 */

export type WindowKey = keyof typeof WindowDict;
export type WindowT = (key: WindowKey, vars?: Record<string, string | number>) => string;

type AskResult =
  | {
      kind: "reply";
      text: string;
      pending: { id: string; kind: ConfirmKind; summary: string } | null;
      undo: { id: string; label: string }[];
    }
  | { kind: "short" }
  | { kind: "failed" }
  | { kind: "off" };

export type WindowApi = {
  state: () => Promise<{ available: boolean; autoOpen: boolean }>;
  ask: (data: {
    text: string;
    history: { role: "user" | "assistant"; text: string }[];
    lang: Locale;
  }) => Promise<AskResult>;
  yes: (data: {
    id: string;
    yes: boolean;
  }) => Promise<{ ok: true } | { ok: false; reason: string }>;
  undo: (data: { id: string }) => Promise<{ ok: true } | { ok: false; reason: string }>;
};

type Msg = {
  role: "user" | "assistant";
  text: string;
  /** Предложение под «Да» (4 случая); после ответа — снято. */
  yes?: { id: string; kind: ConfirmKind; summary: string };
  /** Что из сделанного в этом ответе можно отменить кнопкой. */
  undo?: { id: string; label: string }[];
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
  api,
  topupHref,
  footer,
}: {
  t: WindowT;
  /** Ключ разговора и отметки «окно уже открывалось»: магазин или "operator". */
  botId: string;
  locale: Locale;
  enabled: boolean;
  api: WindowApi;
  /** Куда вести при пустом балансе (магазин — «ИИ-баланс»). */
  topupHref?: "/admin/ai-balance";
  footer?: ReactNode;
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
    api
      .state()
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
      const r = await api.ask({ text: said, history, lang: locale });
      const add: Msg =
        r.kind === "reply"
          ? {
              role: "assistant",
              text: r.text || (r.pending ? "" : t("aiWindow.done")),
              ...(r.pending ? { yes: r.pending } : {}),
              ...(r.undo.length ? { undo: r.undo } : {}),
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
      const r = await api.yes({ id, yes });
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

  const undo = async (i: number, id: string) => {
    if (busy) return;
    setBusy(true);
    setMsgs((m) =>
      m.map((x, k) => (k === i ? { ...x, undo: x.undo?.filter((u) => u.id !== id) } : x)),
    );
    try {
      const r = await api.undo({ id });
      const said = r.ok
        ? t("aiWindow.undone")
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
            {m.undo?.map((u) => (
              <button
                key={u.id}
                type="button"
                className="btn-ghost mt-1 block text-xs"
                title={u.label}
                disabled={busy}
                onClick={() => void undo(i, u.id)}
              >
                ↩ {t("aiWindow.undo")}
              </button>
            ))}
            {m.note && m.text === t("aiWindow.short") && topupHref && (
              <Link to={topupHref} className="mt-1 block text-xs underline">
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
      <div className="px-3 pb-2 text-[11px] text-muted">
        {t("aiWindow.cost")}
        {footer}
      </div>
    </section>
  );
}
