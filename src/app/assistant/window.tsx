import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ru as WindowDict } from "@/app/i18n/admin/assistant-window";
import type { Locale } from "@/core/i18n/locale";
import type { ConfirmKind } from "@/core/assistant/agent/policy";

/**
 * ИИ-помощник (Яков 19.12): своя страница и первый пункт меню; при входе
 * продавец в админку, оператор в пульт попадают на неё (useAssistantLanding),
 * если сервер говорит autoOpen (магазину — только при ИИ-балансе; без него —
 * обычный «Обзор», ИИ не навязываем). Разговор хранится в этой вкладке
 * (sessionStorage) и уходит помощнику последними репликами.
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
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [off, setOff] = useState(false);
  // Пока не знаем, включён ли помощник, поле ввода не показываем: без мигания.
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

  if (!enabled) return null;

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

  return (
    <section
      aria-label={t("aiWindow.title")}
      className="mx-auto flex h-[calc(100dvh-9rem)] max-w-3xl flex-col rounded-xl border border-line bg-surface md:h-[calc(100dvh-5rem)]"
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
        </div>
      </header>
      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-sm">
        {ready && <p className="text-muted">{off ? t("aiWindow.off") : t("aiWindow.hello")}</p>}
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
        <button type="submit" className="btn" disabled={busy || !text.trim() || off || !ready}>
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

/**
 * Вход на помощника: первый заход на главную панели в этой вкладке ведёт на
 * страницу помощника, если сервер говорит autoOpen. Дальше «Обзор» открывается
 * как обычно — один раз за вход, не на каждый клик по «Обзору».
 */
export function useAssistantLanding(
  key: string,
  enabled: boolean,
  state: () => Promise<{ autoOpen: boolean }>,
  to: "/admin/assistant" | "/operator/assistant",
) {
  const navigate = useNavigate();
  useEffect(() => {
    if (!enabled || sessionStorage.getItem(SEEN(key))) return;
    sessionStorage.setItem(SEEN(key), "1");
    let alive = true;
    state()
      .then((s) => {
        if (alive && s.autoOpen) void navigate({ to, replace: true });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [key, enabled]);
}
