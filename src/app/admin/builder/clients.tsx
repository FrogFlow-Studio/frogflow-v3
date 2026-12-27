import { channelOf } from "@/core/builder/chat-id";
import { useCallback, useDeferredValue, useEffect, useRef, useState } from "react";
import {
  builderChatLogFn,
  builderClientFn,
  builderClientsFn,
  changeBotClientFn,
  type BotClientChange,
  eraseBotClientFn,
  replyToBotClientFn,
  returnBotClientFn,
} from "@/app/admin/builder-clients.functions";
import type { AdminKey } from "@/app/i18n/admin";
import { Badge, Empty, ErrorBox, Switch, useAction } from "@/app/ui";
import type { ClientFilter } from "@/core/builder/clients";
import type { BotSpec, Media } from "@/core/builder/spec";
import { FilterFields } from "./filter";
import { cellText, columnTitle, tableTitle, varTitle } from "./labels";
import { FilePick, Thumb } from "./media";
import { sumsText } from "./report";
import type { Screen } from "./shared";

type List = Awaited<ReturnType<typeof builderClientsFn>>;
type Client = List["clients"][number];
type Card = Awaited<ReturnType<typeof builderClientFn>>;
type Line = Card["log"]["lines"][number];

/** Как часто открытая переписка сверяется с сервером. */
const POLL_MS = 10_000;
const VIEWS = ["all", "waiting", "mine"] as const;

const nameOf = (c: Client) => c.name ?? c.chat;
const when = (iso: string | null, locale: string) =>
  iso
    ? new Date(iso).toLocaleString(locale, {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

/** Клиенты бота: список слева, переписка и карточка справа. На телефоне карточка сверху списка. */
export function ClientsTab({
  s,
  spec,
  canErase,
  start,
}: {
  s: Screen;
  spec: BotSpec;
  canErase: boolean;
  /** Чью карточку открыть сразу: сюда приходят из строки таблицы. */
  start?: string | undefined;
}) {
  const [view, setView] = useState<(typeof VIEWS)[number]>("all");
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<ClientFilter>({});
  const [list, setList] = useState<List | null>(null);
  const [open, setOpen] = useState<string | null>(start ?? null);
  const [error, setError] = useState<unknown>(null);
  const [turn, setTurn] = useState(0);
  const word = useDeferredValue(q);
  const load = useCallback(
    (offset: number) =>
      builderClientsFn({
        data: {
          ...filter,
          ...(word.trim() ? { q: word.trim() } : {}),
          ...(view === "waiting" ? { waiting: true } : {}),
          ...(view === "mine" ? { mine: true } : {}),
          offset,
        },
      }),
    [filter, view, word],
  );
  useEffect(() => {
    let on = true;
    const timer = setTimeout(() => {
      load(0)
        .then((r) => {
          if (!on) return;
          setList(r);
          setError(null);
        })
        .catch((e: unknown) => on && setError(e));
    }, 200);
    return () => {
      on = false;
      clearTimeout(timer);
    };
  }, [load, turn]);
  const more = useAction(async () => {
    const r = await load(list?.clients.length ?? 0);
    setList((was) => {
      const known = new Set(was?.clients.map((c) => c.chat));
      return {
        ...r,
        clients: [...(was?.clients ?? []), ...r.clients.filter((c) => !known.has(c.chat))],
      };
    });
  });
  const used = Object.keys(filter).length;
  return (
    <div className="space-y-4">
      <div className={open ? "hidden space-y-3 lg:block" : "space-y-3"}>
        <div className="flex flex-wrap items-center gap-2">
          {VIEWS.map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={k === view}
              className={`rounded-full border px-3 py-1 text-xs ${k === view ? "border-accent bg-accent/10" : "border-line"}`}
              onClick={() => setView(k)}
            >
              {s.t(`builder.clients.${k}` as AdminKey)}
            </button>
          ))}
          <input
            type="search"
            className="input min-w-40 flex-1 sm:max-w-xs"
            aria-label={s.t("builder.clients.search")}
            placeholder={s.t("builder.clients.search")}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <details>
          <summary className="cursor-pointer text-sm text-muted">
            {used ? s.t("builder.filter.on", { n: used }) : s.t("builder.filter.title")}
          </summary>
          <div className="mt-2">
            <FilterFields
              s={s}
              tags={list?.tags ?? {}}
              languages={spec.bot.languages}
              value={filter}
              onChange={setFilter}
            />
          </div>
        </details>
      </div>
      <ErrorBox error={error} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <div className={open ? "hidden lg:block" : ""}>
          {!list ? null : !list.clients.length ? (
            <Empty>
              {s.t(
                used || word || view !== "all" ? "builder.clients.none" : "builder.clients.empty",
              )}
            </Empty>
          ) : (
            <>
              <p className="mb-2 text-xs text-muted">
                {s.t("builder.clients.total", { n: list.total })}
              </p>
              <ul className="card divide-y divide-line overflow-hidden">
                {list.clients.map((c) => (
                  <li key={c.chat}>
                    <button
                      type="button"
                      aria-current={c.chat === open}
                      className={`block w-full px-3 py-2.5 text-left ${c.chat === open ? "bg-accent/10" : "hover:bg-surface-2"}`}
                      onClick={() => setOpen(c.chat)}
                    >
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="min-w-0 truncate text-sm font-medium">{nameOf(c)}</span>
                        <span className="shrink-0 text-xs text-muted">
                          {when(c.seen, s.locale)}
                        </span>
                      </span>
                      <Marks s={s} c={c} tags={list.tags} />
                    </button>
                  </li>
                ))}
              </ul>
              {list.more ? (
                <button
                  type="button"
                  className="btn-ghost mt-2 w-full text-sm"
                  disabled={more.busy}
                  onClick={() => void more.run().catch(() => {})}
                >
                  {s.t("builder.clients.more")}
                </button>
              ) : null}
              <ErrorBox error={more.error} />
            </>
          )}
        </div>
        <div className={open ? "min-w-0" : "hidden min-w-0 lg:block"}>
          {open ? (
            <ClientCard
              key={open}
              s={s}
              spec={spec}
              chat={open}
              canErase={canErase}
              onBack={() => setOpen(null)}
              onChanged={() => setTurn((n) => n + 1)}
            />
          ) : list?.clients.length ? (
            <p className="card p-6 text-center text-sm text-muted">
              {s.t("builder.clients.choose")}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Marks({ s, c, tags }: { s: Screen; c: Client; tags: Record<string, string> }) {
  const paid = sumsText(c.paid.sums);
  if (c.mode !== "operator" && !c.tags.length && !paid && !c.gone && !c.off) return null;
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {c.mode === "operator" ? <Badge tone="warn">{s.t("builder.clients.waits")}</Badge> : null}
      {paid ? <Badge tone="ok">{paid}</Badge> : null}
      {c.tags.map((k) => (
        <Badge key={k}>{tags[k] ?? k}</Badge>
      ))}
      {c.gone ? <Badge tone="danger">{s.t("builder.clients.gone")}</Badge> : null}
      {c.off && !c.gone ? <Badge>{s.t("builder.clients.off")}</Badge> : null}
    </span>
  );
}

function ClientCard({
  s,
  spec,
  chat,
  canErase,
  onBack,
  onChanged,
}: {
  s: Screen;
  spec: BotSpec;
  chat: string;
  canErase: boolean;
  onBack: () => void;
  onChanged: () => void;
}) {
  const [card, setCard] = useState<Card | null>(null);
  const [old, setOld] = useState<{ lines: Line[]; more: boolean } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const read = useCallback(async () => {
    try {
      setCard(await builderClientFn({ data: { chat, locale: s.locale } }));
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, [chat, s.locale]);
  useEffect(() => {
    void read();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void read();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [read]);
  const act = useAction(async (fn: () => Promise<unknown>) => {
    await fn();
    await read();
    onChanged();
  });
  const earlier = useAction(async () => {
    const first = (old?.lines ?? card?.log.lines)?.[0]?.id;
    if (!first) return;
    const r = await builderChatLogFn({ data: { chat, before: first } });
    setOld((was) => ({
      lines: [...r.lines, ...(was?.lines ?? card?.log.lines ?? [])],
      more: r.more,
    }));
  });
  if (!card)
    return (
      <>
        <button type="button" className="btn-ghost mb-2 text-sm lg:hidden" onClick={onBack}>
          {s.t("builder.clients.back")}
        </button>
        <ErrorBox error={error} />
      </>
    );
  const { client: c } = card;
  // Прежние страницы и свежая: пересечение по номеру строки.
  const fresh = new Set(card.log.lines.map((l) => l.id));
  const lines = [...(old?.lines ?? []).filter((l) => !fresh.has(l.id)), ...card.log.lines];
  const change = (x: BotClientChange) =>
    void act.run(() => changeBotClientFn({ data: { chat, change: x } })).catch(() => {});
  const tags = Object.entries(card.tags);
  const facts: Array<[string, string]> = [
    [s.t("builder.clients.since"), when(c.since, s.locale)],
    [s.t("builder.clients.seen"), when(c.seen, s.locale)],
    [s.t("builder.clients.from"), c.source ?? (c.since ? s.t("builder.filter.self") : "")],
    [s.t("builder.clients.paid"), sumsText(c.paid.sums)],
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-ghost text-sm lg:hidden" onClick={onBack}>
          {s.t("builder.clients.back")}
        </button>
        <h3 className="min-w-0 truncate text-base font-semibold">{nameOf(c)}</h3>
        <Marks s={s} c={{ ...c, tags: [] }} tags={card.tags} />
      </div>
      <ErrorBox error={error ?? act.error ?? earlier.error} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-[minmax(0,1fr)_17rem]">
        <section className="card flex min-w-0 flex-col">
          <Talk
            s={s}
            lines={lines}
            more={old ? old.more : card.log.more}
            busy={earlier.busy}
            onMore={() => void earlier.run().catch(() => {})}
          />
          <Reply
            s={s}
            chat={chat}
            live={card.live}
            waits={c.mode === "operator"}
            onSent={async () => {
              await read();
              onChanged();
            }}
            onReturn={() =>
              void act.run(() => returnBotClientFn({ data: { chat } })).catch(() => {})
            }
            busy={act.busy}
          />
        </section>
        <aside className="min-w-0 space-y-4 text-sm">
          <label className="block">
            <span className="label">{s.t("builder.clients.keeper")}</span>
            <select
              className="input"
              value={c.to ?? ""}
              disabled={act.busy}
              onChange={(e) => change({ kind: "assign", to: e.target.value || null })}
            >
              <option value="">{s.t("builder.clients.nobody")}</option>
              {c.to && !card.team.some((x) => x.username === c.to) ? (
                <option value={c.to}>{c.to}</option>
              ) : null}
              {card.team.map((x) => (
                <option key={x.username} value={x.username}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
          {tags.length ? (
            <div role="group" aria-label={s.t("builder.clients.tags")}>
              <span className="label">{s.t("builder.clients.tags")}</span>
              <div className="flex flex-wrap gap-1.5">
                {tags.map(([k, title]) => {
                  const on = c.tags.includes(k);
                  return (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={on}
                      disabled={act.busy}
                      className={`rounded-full border px-3 py-1 text-xs ${on ? "border-accent bg-accent/10" : "border-line text-muted"}`}
                      onClick={() => change({ kind: "tag", tag: k, on: !on })}
                    >
                      {title}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
          <div className="flex items-center justify-between gap-3">
            <span>{s.t("builder.clients.mail")}</span>
            <Switch
              checked={!c.off}
              disabled={act.busy}
              label={s.t("builder.clients.mail")}
              onChange={(on) => change({ kind: "mail", on })}
            />
          </div>
          <Facts list={facts} />
          {card.answers.length ? (
            <div>
              <h4 className="mb-1 font-medium">{s.t("builder.clients.answers")}</h4>
              <Facts
                list={card.answers.map((a) => [
                  varTitle(s.t, spec, { ...a.about, kind: "text", from: null }, s.locale),
                  a.text || s.t("builder.clients.inChat"),
                ])}
              />
            </div>
          ) : null}
          {card.rows.length ? (
            <div>
              <h4 className="mb-1 font-medium">{s.t("builder.clients.rows")}</h4>
              <ul className="space-y-2">
                {card.rows.map((r) => (
                  <li key={r.id} className="rounded-lg border border-line p-2.5">
                    <div className="mb-1 flex justify-between gap-2 text-xs text-muted">
                      <span>{tableTitle(s.t, r.table.key, r.table.label, s.locale)}</span>
                      <span>{when(r.at, s.locale)}</span>
                    </div>
                    <Facts
                      list={r.cells.map((x) => [
                        columnTitle(s.t, x.key, x.label, s.locale),
                        cellText(s.t, x, x.text, s.locale),
                      ])}
                    />
                  </li>
                ))}
              </ul>
              {card.moreRows ? (
                <p className="mt-1 text-xs text-muted">{s.t("builder.clients.moreRows")}</p>
              ) : null}
            </div>
          ) : null}
          {canErase ? (
            <div className="border-t border-line pt-3">
              <button
                type="button"
                className="btn-ghost text-xs text-danger"
                disabled={act.busy}
                onClick={() => {
                  if (!window.confirm(s.t("builder.clients.eraseConfirm", { name: nameOf(c) })))
                    return;
                  void act
                    .run(async () => {
                      await eraseBotClientFn({ data: { chat } });
                      onBack();
                    })
                    .catch(() => {});
                }}
              >
                {s.t("builder.clients.erase")}
              </button>
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

function Facts({ list }: { list: Array<[string, string]> }) {
  const full = list.filter(([, v]) => v);
  if (!full.length) return null;
  return (
    <dl className="space-y-1.5">
      {full.map(([k, v], i) => (
        <div key={i}>
          <dt className="text-xs text-muted">{k}</dt>
          <dd className="break-words">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Talk({
  s,
  lines,
  more,
  busy,
  onMore,
}: {
  s: Screen;
  lines: Line[];
  more: boolean;
  busy: boolean;
  onMore: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const last = lines.at(-1)?.id;
  // Новое сообщение видно сразу; подгрузка прежних место чтения не сбивает.
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [last]);
  return (
    <div
      ref={box}
      role="log"
      aria-label={s.t("builder.clients.talk")}
      tabIndex={0}
      className="h-[26rem] space-y-2 overflow-y-auto p-3"
    >
      {more ? (
        <button type="button" className="btn-ghost w-full text-xs" disabled={busy} onClick={onMore}>
          {s.t("builder.clients.earlier")}
        </button>
      ) : null}
      {!lines.length ? (
        <p className="py-10 text-center text-sm text-muted">{s.t("builder.clients.noTalk")}</p>
      ) : null}
      {lines.map((l) => (
        <div key={l.id} className={`flex ${l.from === "client" ? "" : "justify-end"}`}>
          <div
            className={`max-w-[85%] rounded-xl px-3 py-2 text-sm ${l.from === "client" ? "bg-surface-2" : l.from === "seller" ? "bg-accent/20" : "border border-line"}`}
          >
            <div className="mb-0.5 text-xs text-muted">
              {l.from === "seller" && l.by ? l.by : s.t(`builder.clients.by.${l.from}` as AdminKey)}
              {", "}
              {when(l.at, s.locale)}
            </div>
            {l.file && l.kind === "photo" ? (
              <a href={`/api/admin/bot-file?line=${l.id}`} target="_blank" rel="noreferrer">
                <img
                  src={`/api/admin/bot-file?line=${l.id}`}
                  alt={s.t("builder.clients.photo")}
                  loading="lazy"
                  className="mb-1 max-h-56 rounded-lg"
                />
              </a>
            ) : l.file ? (
              <a
                className="mb-1 block underline"
                href={`/api/admin/bot-file?line=${l.id}`}
                target="_blank"
                rel="noreferrer"
              >
                {s.t("builder.clients.file")}
              </a>
            ) : l.kind && !l.text ? (
              <span className="text-muted">{s.t("builder.clients.file")}</span>
            ) : null}
            {l.text ? <div className="break-words whitespace-pre-wrap">{l.text}</div> : null}
            {l.buttons ? (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {l.buttons.split("\n").map((b, i) => (
                  <span
                    key={i}
                    className="rounded border border-line px-2 py-0.5 text-xs text-muted"
                  >
                    {b}
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}

function Reply({
  s,
  chat,
  live,
  waits,
  busy,
  onSent,
  onReturn,
}: {
  s: Screen;
  chat: string;
  live: boolean;
  waits: boolean;
  busy: boolean;
  onSent: () => Promise<void>;
  onReturn: () => void;
}) {
  const [text, setText] = useState("");
  const [media, setMedia] = useState<Media | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const send = useAction(async () => {
    setFailed(null);
    const { result } = await replyToBotClientFn({
      data: { chat, text: text.trim(), ...(media ? { media } : {}) },
    });
    if (result === "sent") {
      setText("");
      setMedia(null);
    } else setFailed(result);
    await onSent();
  });
  if (!live)
    return (
      <p className="border-t border-line p-3 text-sm text-muted">
        {s.t("builder.clients.notLive")}
      </p>
    );
  const long = text.trim().length > (media ? 1024 : 4096);
  return (
    <div className="space-y-2 border-t border-line p-3">
      {waits ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
          <span>{s.t("builder.clients.silent")}</span>
          <button
            type="button"
            className="btn-secondary text-xs"
            disabled={busy || send.busy}
            onClick={onReturn}
          >
            {s.t("builder.clients.return")}
          </button>
        </div>
      ) : null}
      <textarea
        className="input min-h-20"
        aria-label={s.t("builder.clients.reply")}
        placeholder={s.t("builder.clients.replyHint")}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {media ? (
        <div className="flex items-center gap-2 text-xs">
          <Thumb media={media} className="h-10 w-10" />
          <span className="min-w-0 truncate">{media.name ?? media.url}</span>
          <button type="button" className="btn-ghost text-xs" onClick={() => setMedia(null)}>
            {s.t("builder.mail.dropFile")}
          </button>
        </div>
      ) : channelOf(chat) !== "telegram" ? null : (
        <details>
          <summary className="cursor-pointer text-xs text-muted">
            {s.t("builder.mail.addFile")}
          </summary>
          <div className="mt-2">
            <FilePick s={s} accept="*/*" onPick={setMedia} />
          </div>
        </details>
      )}
      {long ? <p className="text-xs text-danger">{s.t("builder.textTooLong")}</p> : null}
      {failed ? (
        <p role="alert" className="text-xs text-danger">
          {s.t(`builder.clients.fail.${failed}` as AdminKey)}
        </p>
      ) : null}
      <ErrorBox error={send.error} />
      <button
        type="button"
        className="btn-primary"
        disabled={send.busy || long || (!text.trim() && !media)}
        onClick={() => void send.run().catch(() => {})}
      >
        {s.t("builder.clients.send")}
      </button>
    </div>
  );
}
