import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ru as WindowDict } from "@/app/i18n/admin/assistant-window";
import type { Locale } from "@/core/i18n/locale";
import type { ConfirmKind } from "@/core/assistant/agent/policy";
import { blocksNote, type AnswerBlock } from "@/core/assistant/agent/blocks";
import type { StepKind } from "@/core/assistant/agent/run";
import { readAssistantStream, type StreamItem } from "./stream";

/**
 * ИИ-помощник (Яков 19.12): своя страница и первый пункт меню; при входе
 * продавец в админку, оператор в пульт попадают на неё (useAssistantLanding),
 * если сервер говорит autoOpen (магазину — только при ИИ-балансе; без него —
 * обычный «Обзор», ИИ не навязываем). Разговор хранится в браузере
 * (localStorage) и уходит помощнику последними репликами.
 */

export type WindowKey = keyof typeof WindowDict;
export type WindowT = (key: WindowKey, vars?: Record<string, string | number>) => string;

type AskResult =
  | {
      kind: "reply";
      text: string;
      pending: { id: string; kind: ConfirmKind; summary: string } | null;
      undo: { id: string; label: string }[];
      blocks?: AnswerBlock[];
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
  }) => Promise<ReadableStream<StreamItem<AskResult>>>;
  yes: (data: {
    id: string;
    yes: boolean;
  }) => Promise<{ ok: true } | { ok: false; reason: string }>;
  undo: (data: { id: string }) => Promise<{ ok: true } | { ok: false; reason: string }>;
  /** Разговор на сервере (шаг 4): тот же на любом устройстве. Нет — только память браузера. */
  chat?: {
    load: () => Promise<Msg[]>;
    save: (data: { msgs: Msg[] }) => Promise<unknown>;
  };
};

/** Ход в работе: шаги подряд (одинаковые сливаются со счётчиком) и печатающийся текст. */
type Live = { steps: { kind: StepKind; n: number }[]; text: string };

export function addStep(live: Live, kind: StepKind): Live {
  const last = live.steps.at(-1);
  const steps =
    last?.kind === kind
      ? [...live.steps.slice(0, -1), { kind, n: last.n + 1 }]
      : [...live.steps, { kind, n: 1 }];
  // Текст до вызова — вступление модели: после шага он уже не ответ.
  return { steps, text: "" };
}

export type Msg = {
  role: "user" | "assistant";
  text: string;
  /** Предложение под «Да» (4 случая); после ответа — снято. */
  yes?: { id: string; kind: ConfirmKind; summary: string };
  /** Что из сделанного в этом ответе можно отменить кнопкой. */
  undo?: { id: string; label: string }[];
  /** Таблицы, карточки, ссылки под ответом. */
  blocks?: AnswerBlock[];
  note?: "error";
};

const isNum = (v: unknown) => typeof v === "number";

/** Блоки ответа на токенах панели: таблица прокручивается вбок на телефоне, ссылки — внутри панели. */
function AnswerBlocks({ blocks, t }: { blocks: AnswerBlock[]; t: WindowT }) {
  return (
    <div className="flex flex-col gap-3">
      {blocks.map((b, k) =>
        b.type === "table" ? (
          <figure key={k} className="flex flex-col gap-2">
            {b.title && <figcaption className="text-sm font-semibold">{b.title}</figcaption>}
            <div className="overflow-x-auto rounded-lg border border-line">
              <table className="w-full border-collapse text-sm">
                <thead className="bg-surface-2 text-left text-muted">
                  <tr>
                    {b.columns.map((c, i) => (
                      <th
                        key={i}
                        scope="col"
                        className={`px-3 py-2 font-medium whitespace-nowrap ${
                          b.rows.every((r) => r[i] == null || isNum(r[i])) ? "text-right" : ""
                        }`}
                      >
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {b.rows.map((r, j) => (
                    <tr key={j} className="border-t border-line">
                      {r.map((v, i) => (
                        <td
                          key={i}
                          className={`px-3 py-2 align-top ${
                            isNum(v) ? "text-right tabular-nums whitespace-nowrap" : "break-words"
                          }`}
                        >
                          {v ?? "—"}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </figure>
        ) : b.type === "card" ? (
          <section
            key={k}
            aria-label={b.title}
            className="flex flex-col gap-3 rounded-lg border border-line p-5"
          >
            <h3 className="font-semibold break-words">{b.title}</h3>
            {b.lines.length > 0 && (
              <dl className="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
                {b.lines.map((l, i) => (
                  <div key={i} className="contents">
                    <dt className="text-muted">{l.label}</dt>
                    <dd className="break-words">{l.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {b.href && (
              <Link
                to={b.href as never}
                className="text-sm font-medium text-accent hover:underline"
              >
                {t("aiWindow.openBlock")} →
              </Link>
            )}
          </section>
        ) : (
          <Link
            key={k}
            to={b.href as never}
            className="inline-flex min-h-11 w-fit items-center gap-2 rounded-lg border border-line px-4 text-sm font-medium text-accent transition-colors hover:bg-surface-2"
          >
            {b.label} →
          </Link>
        ),
      )}
    </div>
  );
}

/** Карточка «Сейчас в магазине»: число, подпись и просьба, которую она отправит. */
export type NowCard = { key: string; n: number; label: string; cta: string; ask: string };
/** Строка журнала помощника: подпись уже на языке панели. */
export type RecentItem = {
  id: string;
  label: string;
  at: string;
  undoable: boolean;
  ask?: string;
};

/** Стартовый экран до первой просьбы (макет 19.12): приветствие, сводка, подсказки, недавнее. */
export type WindowHome = {
  /** Вторая строка заголовка: «Что сделать в магазине «…»?». */
  question: string;
  /** null — сводки у этого помощника нет (пульт); [] — всё спокойно. */
  now: NowCard[] | null;
  ideas: string[];
  recent: RecentItem[];
};

// Разговор живёт на сервере (api.chat) и копией в браузере: копия видна сразу,
// пока сервер отвечает, и выручает, если сервер недоступен. Последние 40 реплик.
const KEY = (botId: string) => `ai-window:${botId}`;
const SEEN = (botId: string) => `ai-window-seen:${botId}`;
const KEEP = 40;
/** Журнал помощника на стартовом экране: сначала столько строк, остальное — по кнопке. */
const JOURNAL_FIRST = 5;

function load(botId: string): Msg[] {
  try {
    const raw = localStorage.getItem(KEY(botId)) ?? sessionStorage.getItem(KEY(botId));
    return raw ? (JSON.parse(raw) as Msg[]) : [];
  } catch {
    return [];
  }
}

function greetingKey(hour: number): WindowKey {
  if (hour >= 5 && hour < 12) return "aiWindow.morning";
  if (hour >= 12 && hour < 18) return "aiWindow.day";
  if (hour >= 18 && hour < 23) return "aiWindow.evening";
  return "aiWindow.night";
}

const ArrowIcon = () => (
  <svg
    aria-hidden="true"
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

export function AssistantWindow({
  t,
  botId,
  locale,
  enabled,
  api,
  home,
  onChanged,
  topupHref,
  footer,
}: {
  t: WindowT;
  /** Ключ разговора и отметки «окно уже открывалось»: магазин или "operator". */
  botId: string;
  locale: Locale;
  enabled: boolean;
  api: WindowApi;
  /** Стартовый экран; пока не загружен — только приветствие и строка ввода. */
  home: WindowHome | null;
  /** После действия помощника или отмены: обновить сводку и «Недавно». */
  onChanged?: () => void;
  /** Куда вести при пустом балансе (магазин — «ИИ-баланс»). */
  topupHref?: "/admin/ai-balance";
  footer?: ReactNode;
}) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState<Live | null>(null);
  const [off, setOff] = useState(false);
  const [allJournal, setAllJournal] = useState(false);
  // Пока не знаем, включён ли помощник, отправку не даём: без мигания.
  const [ready, setReady] = useState(false);
  const [hour, setHour] = useState<number | null>(null);
  const end = useRef<HTMLDivElement>(null);
  /** Разговор с сервера уже пришёл: до этого не пишем (не затереть разговор с другого устройства). */
  const loaded = useRef(false);
  /** Что последним пришло с сервера или ушло на него: одинаковое второй раз не пишем. */
  const synced = useRef("");
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!enabled) return;
    setMsgs(load(botId));
    setHour(new Date().getHours());
    let alive = true;
    loaded.current = false;
    api.chat
      ?.load()
      .then((server) => {
        if (!alive) return;
        loaded.current = true;
        synced.current = JSON.stringify(server);
        // Пустой на сервере, а в браузере есть — разговор до шага 4: его и сохраним.
        if (server.length) setMsgs(server);
        else setMsgs((m) => [...m]);
      })
      .catch(() => undefined);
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
      if (msgs.length) localStorage.setItem(KEY(botId), JSON.stringify(msgs.slice(-KEEP)));
      else localStorage.removeItem(KEY(botId));
      sessionStorage.removeItem(KEY(botId));
    } catch {
      /* память браузера полна или закрыта — разговор просто не сохранится */
    }
    if (msgs.length) end.current?.scrollIntoView({ block: "end" });
    // На сервер — только после того, как он ответил (иначе затёрли бы разговор
    // с другого устройства копией из этого браузера) и пока не идёт ход.
    if (!api.chat || !loaded.current || busy) return;
    const now = JSON.stringify(msgs.slice(-KEEP));
    if (now === synced.current) return;
    synced.current = now;
    api.chat.save({ msgs: msgs.slice(-KEEP) }).catch(() => {
      synced.current = ""; // не записалось — следующая реплика попробует снова
    });
  }, [msgs, botId, enabled, busy]);

  if (!enabled) return null;

  const send = async (said0?: string) => {
    const said = (said0 ?? text).trim();
    if (!said || busy || off || !ready) return;
    const history = msgs
      .filter((m) => !m.note)
      .map((m) => ({
        role: m.role,
        text: [m.text, m.blocks?.length ? blocksNote(m.blocks) : ""].filter(Boolean).join("\n"),
      }))
      .filter((m) => m.text)
      .slice(-20);
    setMsgs((m) => [...m, { role: "user", text: said }]);
    if (said0 === undefined) setText("");
    setBusy(true);
    setLive({ steps: [], text: "" });
    try {
      const stream = await api.ask({ text: said, history, lang: locale });
      const r = (await readAssistantStream(stream, (e) =>
        setLive((l) =>
          !l ? l : e.type === "step" ? addStep(l, e.kind) : { ...l, text: l.text + e.delta },
        ),
      )) ?? { kind: "failed" as const };
      const add: Msg =
        r.kind === "reply"
          ? {
              role: "assistant",
              text: r.text || (r.pending || r.blocks?.length ? "" : t("aiWindow.done")),
              ...(r.pending ? { yes: r.pending } : {}),
              ...(r.undo.length ? { undo: r.undo } : {}),
              ...(r.blocks?.length ? { blocks: r.blocks } : {}),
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
      if (r.kind === "reply") onChanged?.();
    } catch {
      setMsgs((m) => [...m, { role: "assistant", text: t("aiWindow.failed"), note: "error" }]);
    } finally {
      setLive(null);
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
      if (r.ok) onChanged?.();
    } catch {
      setMsgs((m) => [...m, { role: "assistant", text: t("aiWindow.failed"), note: "error" }]);
    } finally {
      setBusy(false);
    }
  };

  /** Отмена из ответа (i — номер реплики) или из «Недавно» (i = null). */
  const undo = async (i: number | null, id: string) => {
    if (busy) return;
    setBusy(true);
    if (i !== null)
      setMsgs((m) =>
        m.map((x, k) => (k === i ? { ...x, undo: x.undo?.filter((u) => u.id !== id) } : x)),
      );
    try {
      const r = await api.undo({ id });
      const said = r.ok
        ? t("aiWindow.undone")
        : r.reason === "expired" || r.reason === "gone" || r.reason === "foreign"
          ? t("aiWindow.expired")
          : r.reason === "changed"
            ? t("aiWindow.changed")
            : r.reason === "no_undo"
              ? t("aiWindow.journalNoUndo")
              : t("aiWindow.refused", { reason: r.reason });
      setMsgs((m) => [...m, { role: "assistant", text: said, ...(r.ok ? {} : { note: "error" }) }]);
      onChanged?.();
    } catch {
      setMsgs((m) => [...m, { role: "assistant", text: t("aiWindow.failed"), note: "error" }]);
    } finally {
      setBusy(false);
    }
  };

  const fill = (idea: string) => {
    setText(idea);
    requestAnimationFrame(() => {
      const el = input.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(idea.length, idea.length);
    });
  };

  const when = (at: string) =>
    new Date(at).toLocaleString(locale, {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  const until = (at: string) =>
    new Date(Date.parse(at) + 7 * 24 * 3600_000).toLocaleDateString(locale, {
      day: "numeric",
      month: "long",
    });

  const talking = msgs.length > 0;
  const canSend = ready && !off && !busy && Boolean(text.trim());

  const composer = (
    <form
      className="flex items-end gap-4 border-b-2 border-line pb-3 focus-within:border-accent"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <label htmlFor={`ai-ask-${botId}`} className="sr-only">
        {t("aiWindow.title")}
      </label>
      <textarea
        id={`ai-ask-${botId}`}
        ref={input}
        className={`min-h-[44px] flex-1 resize-none bg-transparent font-medium text-fg outline-none placeholder:text-muted ${
          talking ? "text-lg" : "text-xl md:text-2xl"
        }`}
        rows={talking ? 1 : 2}
        value={text}
        maxLength={4000}
        placeholder={t(talking ? "aiWindow.next" : "aiWindow.placeholder")}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void send();
          }
        }}
      />
      <button
        type="submit"
        aria-label={t("aiWindow.send")}
        className="grid size-12 flex-none place-items-center rounded-full bg-accent text-accent-fg transition-opacity hover:opacity-90 disabled:opacity-40"
        disabled={!canSend}
      >
        <ArrowIcon />
      </button>
    </form>
  );

  return (
    <section aria-label={t("aiWindow.title")} className="mx-auto w-full max-w-4xl px-1 pb-10">
      {!talking ? (
        <div className="flex flex-col gap-12 pt-6 md:pt-14">
          <div className="flex flex-col gap-6">
            <h1 className="font-display text-3xl leading-tight font-semibold md:text-5xl">
              {hour === null ? "" : t(greetingKey(hour))}
              {home && (
                <>
                  <br />
                  <span className="text-muted">{home.question}</span>
                </>
              )}
            </h1>
            {composer}
            <p className="-mt-3 text-xs text-muted">
              {ready && off ? t("aiWindow.off") : t("aiWindow.hint")}
            </p>
          </div>

          {home?.now && (
            <section aria-labelledby={`ai-now-${botId}`} className="flex flex-col gap-3">
              <h2 id={`ai-now-${botId}`} className="text-lg font-semibold">
                {t("aiWindow.nowTitle")}
              </h2>
              {home.now.length ? (
                <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3">
                  {home.now.map((c) => (
                    <button
                      key={c.key}
                      type="button"
                      disabled={busy || off || !ready}
                      onClick={() => void send(c.ask)}
                      className="flex flex-col items-start gap-1 rounded-lg bg-surface-2 p-4 text-left text-fg transition-colors hover:bg-surface disabled:opacity-60"
                    >
                      <span className="font-display text-4xl leading-none font-semibold">
                        {c.n}
                      </span>
                      <span className="text-sm">{c.label}</span>
                      <span className="text-sm font-medium text-accent">{c.cta} →</span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted">{t("aiWindow.calm")}</p>
              )}
            </section>
          )}

          {home && home.ideas.length > 0 && (
            <section aria-labelledby={`ai-ideas-${botId}`} className="flex flex-col gap-3">
              <h2 id={`ai-ideas-${botId}`} className="text-lg font-semibold">
                {t("aiWindow.ideasTitle")}
              </h2>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-2">
                {home.ideas.map((idea) => (
                  <button
                    key={idea}
                    type="button"
                    onClick={() => fill(idea)}
                    className="min-h-14 rounded-lg border border-line px-4 py-3 text-left text-sm text-fg transition-colors hover:bg-surface-2"
                  >
                    {idea.trim()}
                  </button>
                ))}
              </div>
            </section>
          )}

          {home && home.recent.length > 0 && (
            <section aria-labelledby={`ai-recent-${botId}`} className="flex flex-col">
              <h2 id={`ai-recent-${botId}`} className="mb-1 text-lg font-semibold">
                {t("aiWindow.recentTitle")}
              </h2>
              <p className="mb-2 text-sm text-muted">{t("aiWindow.journalNote")}</p>
              <ul>
                {(allJournal ? home.recent : home.recent.slice(0, JOURNAL_FIRST)).map((r) => (
                  <li
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line py-3"
                  >
                    <span className="flex min-w-0 flex-col">
                      <span className="break-words">{r.label}</span>
                      <span className="text-xs text-muted">
                        <time dateTime={r.at}>{when(r.at)}</time>
                        {r.ask ? ` · ${t("aiWindow.journalAsk", { ask: r.ask })}` : ""}
                      </span>
                    </span>
                    {r.undoable ? (
                      <span className="flex items-center gap-3 text-sm text-muted">
                        {t("aiWindow.recentUntil", { date: until(r.at) })}
                        <button
                          type="button"
                          className="btn-ghost"
                          disabled={busy}
                          onClick={() => void undo(null, r.id)}
                        >
                          ↩ {t("aiWindow.undo")}
                        </button>
                      </span>
                    ) : (
                      <span className="text-sm text-muted">{t("aiWindow.journalNoUndo")}</span>
                    )}
                  </li>
                ))}
              </ul>
              {home.recent.length > JOURNAL_FIRST && (
                <button
                  type="button"
                  className="btn-ghost mt-2 self-start"
                  aria-expanded={allJournal}
                  onClick={() => setAllJournal((v) => !v)}
                >
                  {allJournal
                    ? t("aiWindow.journalLess")
                    : t("aiWindow.journalAll", { n: String(home.recent.length) })}
                </button>
              )}
            </section>
          )}

          <p className="text-xs text-muted">
            {t("aiWindow.rights")} {t("aiWindow.cost")}
          </p>
          {footer}
        </div>
      ) : (
        <div className="flex flex-col gap-10 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="font-display text-2xl font-semibold">{t("aiWindow.title")}</h1>
            <button
              type="button"
              className="btn-secondary rounded-full"
              onClick={() => setMsgs([])}
              disabled={busy}
            >
              {t("aiWindow.clear")}
            </button>
          </div>
          <ol className="flex flex-col gap-6">
            {msgs.map((m, i) => (
              <li key={i} className="flex flex-col gap-3">
                {m.role === "user" ? (
                  <p className="text-xl leading-snug font-medium break-words whitespace-pre-wrap md:text-2xl">
                    {m.text}
                  </p>
                ) : (
                  m.text && (
                    <div
                      className={`rounded-lg px-5 py-4 break-words whitespace-pre-wrap ${
                        m.note ? "border border-danger" : "bg-surface-2"
                      }`}
                    >
                      {m.text}
                    </div>
                  )
                )}
                {m.blocks && m.blocks.length > 0 && <AnswerBlocks blocks={m.blocks} t={t} />}
                {m.yes && (
                  <div
                    role="group"
                    aria-label={t(`aiWindow.kind.${m.yes.kind}`)}
                    className="flex flex-col gap-3 rounded-lg border border-accent p-5"
                  >
                    <p className="font-semibold">{t(`aiWindow.kind.${m.yes.kind}`)}</p>
                    <p className="text-sm break-words text-muted">{m.yes.summary}</p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="btn min-h-11 px-5"
                        disabled={busy}
                        onClick={() => void answer(i, true)}
                      >
                        {t("aiWindow.yes")}
                      </button>
                      <button
                        type="button"
                        className="btn-secondary min-h-11 px-5"
                        disabled={busy}
                        onClick={() => void answer(i, false)}
                      >
                        {t("aiWindow.no")}
                      </button>
                    </div>
                  </div>
                )}
                {m.undo && m.undo.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {m.undo.map((u) => (
                      <button
                        key={u.id}
                        type="button"
                        className="btn-secondary"
                        title={u.label}
                        disabled={busy}
                        onClick={() => void undo(i, u.id)}
                      >
                        ↩ {t("aiWindow.undo")}
                      </button>
                    ))}
                  </div>
                )}
                {m.note && m.text === t("aiWindow.short") && topupHref && (
                  <Link to={topupHref} className="text-sm text-accent underline">
                    {t("aiWindow.topup")}
                  </Link>
                )}
              </li>
            ))}
          </ol>
          {busy && (
            <div role="status" aria-live="polite" className="space-y-2">
              {live?.steps.length ? (
                <ul className="space-y-1 text-sm text-muted">
                  {live.steps.map((s, k) => (
                    <li key={k} className="flex items-center gap-2">
                      <span
                        aria-hidden
                        className={k === live.steps.length - 1 && !live.text ? "animate-pulse" : ""}
                      >
                        {k === live.steps.length - 1 && !live.text ? "•" : "✓"}
                      </span>
                      {t(`aiWindow.step.${s.kind}`)}
                      {s.n > 1 ? ` ×${s.n}` : ""}
                    </li>
                  ))}
                </ul>
              ) : null}
              {live?.text ? (
                <p className="whitespace-pre-wrap">{live.text}</p>
              ) : !live?.steps.length ? (
                <p className="text-muted">{t("aiWindow.thinking")}</p>
              ) : null}
            </div>
          )}
          <div ref={end} />
          {composer}
          <p className="-mt-7 text-xs text-muted">{t("aiWindow.cost")}</p>
          {footer}
        </div>
      )}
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
