import { useEffect, useMemo, useState } from "react";
import {
  builderMailsFn,
  cancelBotMailFn,
  mailAudienceFn,
  removeBotMailFn,
  saveBotMailFn,
  startBotMailFn,
  testBotMailFn,
} from "@/app/admin/builder-clients.functions";
import { postBotMailFn } from "@/app/admin/builder-links.functions";
import type { AdminKey } from "@/app/i18n/admin";
import { Badge, Card, Empty, ErrorBox, Switch, useAction } from "@/app/ui";
import { allVars } from "@/core/builder/build/vars";
import {
  MAIL_BUTTONS_MAX,
  MAIL_TEXT_MAX,
  mailIssues,
  type MailBody,
  type MailIssue,
  type MailStatus,
} from "@/core/builder/mail";
import { CHANNEL } from "@/core/builder/channel-post";
import type { BotSpec, Lang } from "@/core/builder/spec";
import { parseMarkup } from "@/core/builder/spec/markup";
import { StepSelect } from "./buttons";
import { FilterFields } from "./filter";
import { LangTabs, VarText } from "./fields";
import { pickText } from "./labels";
import { FilePick, Thumb } from "./media";
import { Rich } from "./rich";
import type { Screen } from "./shared";

type Page = Awaited<ReturnType<typeof builderMailsFn>>;
type Item = Page["mails"][number];

const POLL_MS = 5000;
const TONE: Record<MailStatus, "ok" | "accent" | "neutral" | "warn"> = {
  draft: "neutral",
  scheduled: "accent",
  filling: "accent",
  sending: "accent",
  done: "ok",
  canceled: "warn",
};
const running = (m: Item) => m.status === "filling" || m.status === "sending";

const empty = (spec: BotSpec): MailBody => ({
  text: { [spec.bot.defaultLanguage]: "" },
  filter: {},
  quiet: { from: "22:00", to: "09:00" },
});

/** Рассылки: список с итогами и письмо. Клиентам уходит только по кнопке «Отправить». */
export function MailTab({
  s,
  spec,
  live,
  canSend,
  utcOffset,
}: {
  s: Screen;
  spec: BotSpec;
  live: boolean;
  canSend: boolean;
  utcOffset: string;
}) {
  const [page, setPage] = useState<Page | null>(null);
  const [edit, setEdit] = useState<{ id: string | null; body: MailBody } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const read = async () => {
    try {
      const fresh = await builderMailsFn({ data: {} });
      setPage((was) => {
        // Подгруженные прежние остаются под свежей страницей.
        const first = fresh.mails.at(-1)?.row ?? 0;
        const older = (was?.mails ?? []).filter((m) => m.row < first);
        return { mails: [...fresh.mails, ...older], more: older.length ? was!.more : fresh.more };
      });
      setError(null);
    } catch (e) {
      setError(e);
    }
  };
  useEffect(() => {
    void read();
  }, []);
  const busyNow = page?.mails.some(running) ?? false;
  useEffect(() => {
    if (!busyNow) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void read();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [busyNow]);
  const act = useAction(async (fn: () => Promise<unknown>) => {
    await fn();
    await read();
  });
  const more = useAction(async () => {
    const r = await builderMailsFn({ data: { before: page!.mails.at(-1)!.row } });
    setPage((was) => ({ mails: [...(was?.mails ?? []), ...r.mails], more: r.more }));
  });
  if (edit)
    return (
      <Editor
        s={s}
        spec={spec}
        start={edit}
        live={live}
        canSend={canSend}
        utcOffset={utcOffset}
        onDone={async () => {
          setEdit(null);
          await read();
        }}
      />
    );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-prose text-sm text-muted">{s.t("builder.mail.intro")}</p>
        <button
          type="button"
          className="btn-primary"
          onClick={() => setEdit({ id: null, body: empty(spec) })}
        >
          {s.t("builder.mail.new")}
        </button>
      </div>
      <ErrorBox error={error ?? act.error ?? more.error} />
      {!page ? null : !page.mails.length ? (
        <Empty>{s.t("builder.mail.empty")}</Empty>
      ) : (
        <ul className="space-y-3">
          {page.mails.map((m) => (
            <li key={m.id} className="card p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={TONE[m.status]}>
                  {s.t(`builder.mail.status.${m.status}` as AdminKey)}
                </Badge>
                <span className="text-xs text-muted">
                  {m.body.at && (m.status === "scheduled" || m.status === "draft")
                    ? `${localText(m.body.at, s.locale)}${m.body.byClient ? ` (${s.t("builder.mail.byClientShort")})` : ""}`
                    : m.started
                      ? new Date(m.started).toLocaleString(s.locale)
                      : ""}
                </span>
              </div>
              <p className="mt-2 line-clamp-3 text-sm break-words whitespace-pre-wrap">
                {parseMarkup(pickText(m.body.text, s.locale, spec.bot.defaultLanguage)).text ||
                  s.t("builder.mail.noText")}
              </p>
              {m.status !== "draft" && m.status !== "scheduled" ? <Result s={s} m={m} /> : null}
              <div className="mt-3 flex flex-wrap gap-2">
                {m.status === "draft" ? (
                  <>
                    <button
                      type="button"
                      className="btn-secondary text-sm"
                      onClick={() => setEdit({ id: m.id, body: clean(m.body) })}
                    >
                      {s.t("builder.mail.open")}
                    </button>
                    <button
                      type="button"
                      className="btn-ghost text-sm text-danger"
                      disabled={act.busy}
                      onClick={() => {
                        if (!window.confirm(s.t("builder.mail.removeConfirm"))) return;
                        void act.run(() => removeBotMailFn({ data: { id: m.id } })).catch(() => {});
                      }}
                    >
                      {s.t("builder.mail.remove")}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn-ghost text-sm"
                    onClick={() => {
                      const { at: _, byClient: __, ...body } = clean(m.body);
                      setEdit({ id: null, body });
                    }}
                  >
                    {s.t("builder.mail.copy")}
                  </button>
                )}
                {canSend && (running(m) || m.status === "scheduled") ? (
                  <button
                    type="button"
                    className="btn-ghost text-sm text-danger"
                    disabled={act.busy}
                    onClick={() => {
                      if (!window.confirm(s.t("builder.mail.stopConfirm"))) return;
                      void act.run(() => cancelBotMailFn({ data: { id: m.id } })).catch(() => {});
                    }}
                  >
                    {s.t("builder.mail.stop")}
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      {page?.more ? (
        <button
          type="button"
          className="btn-ghost w-full text-sm"
          disabled={more.busy}
          onClick={() => void more.run().catch(() => {})}
        >
          {s.t("builder.clients.more")}
        </button>
      ) : null}
    </div>
  );
}

/** Сервер отдаёт пустые поля как undefined: в черновике их быть не должно. */
const clean = (body: Item["body"]): MailBody =>
  Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) as MailBody;

/** «2026-12-31T10:00» — часы магазина, переводить их в пояс браузера нельзя. */
const localText = (at: string, locale: string) =>
  new Date(`${at}:00Z`).toLocaleString(locale, {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });

function Result({ s, m }: { s: Screen; m: Item }) {
  const cells: Array<[string, number]> = [
    ["total", m.total],
    ["sent", m.sent],
    ["blocked", m.blocked],
    ["failed", m.failed],
    ["skipped", m.skipped],
    ...(m.body.buttons?.length ? ([["hits", m.hits]] as Array<[string, number]>) : []),
  ];
  // Доставка неясна, когда связь с Telegram оборвалась: второй раз такое не отправляем.
  const unknown = m.status === "done" ? m.total - m.sent - m.blocked - m.failed - m.skipped : 0;
  return (
    <>
      <dl className="mt-3 grid grid-cols-3 gap-3 text-sm sm:grid-cols-6">
        {cells
          .filter(([k, n]) => n > 0 || k === "total" || k === "sent" || k === "hits")
          .map(([k, n]) => (
            <div key={k}>
              <dt className="text-xs text-muted">{s.t(`builder.mail.res.${k}` as AdminKey)}</dt>
              <dd className="text-lg font-semibold tabular-nums">{n}</dd>
            </div>
          ))}
      </dl>
      {unknown > 0 ? (
        <p className="mt-1 text-xs text-muted">{s.t("builder.mail.unknown", { n: unknown })}</p>
      ) : null}
    </>
  );
}

function Editor({
  s,
  spec,
  start,
  live,
  canSend,
  utcOffset,
  onDone,
}: {
  s: Screen;
  spec: BotSpec;
  start: { id: string | null; body: MailBody };
  live: boolean;
  canSend: boolean;
  utcOffset: string;
  onDone: () => Promise<void>;
}) {
  const main = spec.bot.defaultLanguage;
  const [id, setId] = useState(start.id);
  const [body, setBody] = useState(start.body);
  const [picked, setPicked] = useState<Lang>(main);
  const [count, setCount] = useState<{ all: number; can: number } | null>(null);
  const [tested, setTested] = useState<{ sent: number; asked: number } | null>(null);
  const [wrong, setWrong] = useState<MailIssue[]>([]);
  const lang = spec.bot.languages.includes(picked) ? picked : main;
  const vars = useMemo(
    () => [
      {
        ref: "user.name",
        kind: "text" as const,
        from: null,
        label: null,
        key: "user.name" as const,
      },
      ...allVars(spec).filter((v) => v.kind !== "photo"),
    ],
    [spec],
  );
  const set = (change: Partial<MailBody>) => {
    setTested(null);
    setWrong([]);
    setBody((was) => {
      const next = { ...was, ...change };
      return Object.fromEntries(
        Object.entries(next).filter(([, v]) => v !== undefined),
      ) as MailBody;
    });
  };
  const key = JSON.stringify(body.filter);
  useEffect(() => {
    let on = true;
    setCount(null);
    const timer = setTimeout(() => {
      mailAudienceFn({ data: JSON.parse(key) as MailBody["filter"] })
        .then((r) => on && setCount(r))
        .catch(() => {});
    }, 300);
    return () => {
      on = false;
      clearTimeout(timer);
    };
  }, [key]);

  const save = async () => {
    const r = await saveBotMailFn({ data: { id, body } });
    setId(r.id);
    return r.id;
  };
  /** Что мешает отправить: показываем словами до похода на сервер. */
  const ready = () => {
    const issues = mailIssues(body, spec, new Date(), utcOffset);
    setWrong(issues);
    return !issues.length;
  };
  const keep = useAction(async () => {
    await save();
    await onDone();
  });
  const trial = useAction(async () => {
    if (!ready()) return;
    setTested(await testBotMailFn({ data: { id: await save() } }));
  });
  const send = useAction(async () => {
    if (!ready()) return;
    const n = (count ?? (await mailAudienceFn({ data: body.filter }))).can;
    const ask = body.at
      ? s.t("builder.mail.sendAtConfirm", { n, at: localText(body.at, s.locale) })
      : s.t("builder.mail.sendConfirm", { n });
    if (!window.confirm(ask)) return;
    await startBotMailFn({ data: { id: await save() } });
    await onDone();
  });
  const busy = keep.busy || trial.busy || send.busy;
  const buttons = body.buttons ?? [];
  const setButton = (n: number, change: Partial<(typeof buttons)[number]> | null) => {
    const next = buttons.flatMap((b, i) => {
      if (i !== n) return [b];
      if (!change) return [];
      const made = { ...b, ...change };
      return [
        Object.fromEntries(Object.entries(made).filter(([, v]) => v !== undefined)) as typeof b,
      ];
    });
    set({ buttons: next.length ? next : undefined });
  };
  const text = body.text[lang] ?? "";
  const shown = parseMarkup(text || pickText(body.text, s.locale, main));
  return (
    <div className="space-y-4">
      <button type="button" className="btn-ghost text-sm" onClick={() => void onDone()}>
        {s.t("builder.mail.back")}
      </button>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-4">
          <Card title={s.t("builder.mail.message")}>
            <div className="space-y-3">
              <LangTabs spec={spec} lang={lang} setLang={setPicked} />
              <VarText
                s={s}
                spec={spec}
                label={s.t("builder.mail.text")}
                value={text}
                vars={vars}
                long
                rich
                size={{ used: text.length, max: body.media ? 1024 : MAIL_TEXT_MAX }}
                onChange={(v) => {
                  const next = { ...body.text, [lang]: v };
                  if (!v && lang !== main) delete next[lang];
                  set({ text: next });
                }}
              />
              {spec.bot.languages.length > 1 ? (
                <p className="text-xs text-muted">{s.t("builder.mail.langHint", { lang: main })}</p>
              ) : null}
              {body.media ? (
                <div className="flex items-center gap-2 text-sm">
                  <Thumb media={body.media} className="h-14 w-14" />
                  <span className="min-w-0 truncate">{body.media.name ?? body.media.url}</span>
                  <button
                    type="button"
                    className="btn-ghost text-xs"
                    onClick={() => set({ media: undefined })}
                  >
                    {s.t("builder.mail.dropFile")}
                  </button>
                </div>
              ) : (
                <details>
                  <summary className="cursor-pointer text-sm text-muted">
                    {s.t("builder.mail.addFile")}
                  </summary>
                  <div className="mt-2 max-w-md">
                    <FilePick
                      s={s}
                      accept="image/*,video/*,.pdf,.zip,.gif,.mp3,.m4a"
                      onPick={(media) =>
                        // Голос и кружок идут без подписи, а у рассылки всегда есть текст.
                        set({
                          media:
                            media.kind === "voice" || media.kind === "video_note"
                              ? { ...media, kind: "document" }
                              : media,
                        })
                      }
                    />
                  </div>
                </details>
              )}
            </div>
          </Card>
          <Card title={s.t("builder.mail.buttons")}>
            <p className="mb-3 text-xs text-muted">{s.t("builder.mail.buttonsHint")}</p>
            <ul className="space-y-3">
              {buttons.map((b, i) => (
                <li key={i} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                  <input
                    className="input self-start"
                    maxLength={60}
                    aria-label={s.t("builder.mail.buttonText", { n: i + 1 })}
                    placeholder={s.t("builder.mail.buttonText", { n: i + 1 })}
                    value={b.text[lang] ?? ""}
                    onChange={(e) => setButton(i, { text: { ...b.text, [lang]: e.target.value } })}
                  />
                  <div className="min-w-0 space-y-2">
                    <select
                      className="input"
                      aria-label={s.t("builder.mail.buttonDoes", { n: i + 1 })}
                      value={b.url === undefined ? "go" : "url"}
                      onChange={(e) =>
                        setButton(
                          i,
                          e.target.value === "url"
                            ? { url: "https://", go: undefined }
                            : { go: spec.start, url: undefined },
                        )
                      }
                    >
                      <option value="go">{s.t("builder.mail.toStep")}</option>
                      <option value="url">{s.t("builder.mail.toLink")}</option>
                    </select>
                    {b.url === undefined ? (
                      <StepSelect
                        s={s}
                        spec={spec}
                        value={b.go ?? null}
                        optional={false}
                        label={s.t("builder.mail.step", { n: i + 1 })}
                        onChange={(go) => setButton(i, { go: go ?? undefined })}
                      />
                    ) : (
                      <input
                        className="input"
                        inputMode="url"
                        aria-label={s.t("builder.mail.link", { n: i + 1 })}
                        value={b.url}
                        onChange={(e) => setButton(i, { url: e.target.value })}
                      />
                    )}
                  </div>
                  <button
                    type="button"
                    className="btn-ghost self-start text-sm"
                    aria-label={s.t("builder.mail.dropButton", { n: i + 1 })}
                    onClick={() => setButton(i, null)}
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
            {buttons.length < MAIL_BUTTONS_MAX ? (
              <button
                type="button"
                className="btn-secondary mt-3 text-sm"
                onClick={() =>
                  set({ buttons: [...buttons, { text: { [main]: "" }, go: spec.start }] })
                }
              >
                {s.t("builder.mail.addButton")}
              </button>
            ) : null}
          </Card>
          <Card title={s.t("builder.mail.to")}>
            <FilterFields
              s={s}
              tags={spec.tags ?? {}}
              languages={spec.bot.languages}
              value={body.filter}
              onChange={(filter) => set({ filter: filter as MailBody["filter"] })}
            />
            <p className="mt-3 text-sm" aria-live="polite">
              {count ? s.t("builder.mail.count", { n: count.can }) : "…"}
              {count && count.all > count.can ? (
                <span className="text-muted">
                  {" "}
                  {s.t("builder.mail.countOut", { n: count.all - count.can })}
                </span>
              ) : null}
            </p>
          </Card>
          <Card title={s.t("builder.mail.when")}>
            <div className="space-y-3 text-sm">
              <div className="flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="when"
                    checked={!body.at}
                    onChange={() => set({ at: undefined, byClient: undefined })}
                  />
                  {s.t("builder.mail.now")}
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="when"
                    checked={Boolean(body.at)}
                    onChange={() => set({ at: tomorrow(utcOffset) })}
                  />
                  {s.t("builder.mail.later")}
                </label>
              </div>
              {body.at ? (
                <>
                  <input
                    type="datetime-local"
                    className="input max-w-xs"
                    aria-label={s.t("builder.mail.later")}
                    value={body.at}
                    onChange={(e) => e.target.value && set({ at: e.target.value.slice(0, 16) })}
                  />
                  <label className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={body.byClient ?? false}
                      onChange={(e) => set({ byClient: e.target.checked || undefined })}
                    />
                    <span>
                      {s.t("builder.mail.byClient")}
                      <span className="block text-xs text-muted">
                        {s.t("builder.mail.byClientHint")}
                      </span>
                    </span>
                  </label>
                </>
              ) : null}
              <div className="flex flex-wrap items-center gap-3">
                <Switch
                  checked={Boolean(body.quiet)}
                  label={s.t("builder.mail.quiet")}
                  onChange={(on) => set({ quiet: on ? { from: "22:00", to: "09:00" } : undefined })}
                />
                <span>{s.t("builder.mail.quiet")}</span>
                {body.quiet ? (
                  <span className="flex items-center gap-2">
                    {(["from", "to"] as const).map((k) => (
                      <input
                        key={k}
                        type="time"
                        className="input w-28"
                        aria-label={s.t(`builder.mail.quiet.${k}` as AdminKey)}
                        value={body.quiet![k]}
                        onChange={(e) =>
                          e.target.value &&
                          set({ quiet: { ...body.quiet!, [k]: e.target.value.slice(0, 5) } })
                        }
                      />
                    ))}
                  </span>
                ) : null}
              </div>
            </div>
          </Card>
        </div>
        <div className="min-w-0 space-y-3 xl:sticky xl:top-16 xl:self-start">
          <div className="rounded-2xl bg-surface-2 p-4">
            <div className="card max-w-xs overflow-hidden rounded-xl text-sm">
              {body.media ? <Thumb media={body.media} className="h-40 w-full" /> : null}
              <div className="p-3 break-words whitespace-pre-wrap">
                {shown.text ? (
                  <Rich text={shown.text} marks={shown.marks} />
                ) : (
                  <span className="text-muted">{s.t("builder.mail.noText")}</span>
                )}
              </div>
            </div>
            <div className="mt-1 max-w-xs space-y-1">
              {[
                ...buttons.map((b) => pickText(b.text, lang as Screen["locale"], main)),
                s.t("builder.mail.unsubscribe"),
              ].map((x, i) => (
                <div key={i} className="card rounded-lg px-3 py-2 text-center text-sm">
                  {x || "…"}
                </div>
              ))}
            </div>
          </div>
          {wrong.length ? (
            <ul role="alert" className="list-disc space-y-1 pl-5 text-sm text-danger">
              {wrong.map((x) => (
                <li key={x}>{s.t(`builder.mail.issue.${x}` as AdminKey)}</li>
              ))}
            </ul>
          ) : null}
          {tested ? (
            <p role="status" className="text-sm">
              {s.t(tested.sent ? "builder.mail.tested" : "builder.mail.testNobody", {
                n: tested.sent,
              })}
            </p>
          ) : null}
          <ErrorBox error={keep.error ?? trial.error ?? send.error} />
          {!live ? <p className="text-sm text-muted">{s.t("builder.mail.notLive")}</p> : null}
          <div className="flex flex-wrap gap-2">
            {canSend ? (
              <button
                type="button"
                className="btn-primary"
                disabled={busy || !live}
                onClick={() => void send.run().catch(() => {})}
              >
                {s.t(body.at ? "builder.mail.schedule" : "builder.mail.send")}
              </button>
            ) : null}
            <button
              type="button"
              className="btn-secondary"
              disabled={busy || !live}
              onClick={() => void trial.run().catch(() => {})}
            >
              {s.t("builder.mail.test")}
            </button>
            <button
              type="button"
              className="btn-ghost"
              disabled={busy}
              onClick={() => void keep.run().catch(() => {})}
            >
              {s.t("builder.mail.save")}
            </button>
          </div>
          {!canSend ? <p className="text-xs text-muted">{s.t("builder.mail.adminOnly")}</p> : null}
          {canSend ? <ToChannel s={s} live={live} save={save} busy={busy} /> : null}
        </div>
      </div>
    </div>
  );
}

type Posted = Awaited<ReturnType<typeof postBotMailFn>>;

/** То же самое записью в канале. Уходит отдельной кнопкой и клиентов бота не касается. */
function ToChannel({
  s,
  live,
  save,
  busy,
}: {
  s: Screen;
  live: boolean;
  save: () => Promise<string>;
  busy: boolean;
}) {
  const [channel, setChannel] = useState("");
  const [done, setDone] = useState<Posted | null>(null);
  const name = channel.trim();
  const post = useAction(async () => {
    setDone(null);
    if (!window.confirm(s.t("builder.post.confirm", { channel: name }))) return;
    setDone(await postBotMailFn({ data: { id: await save(), channel: name } }));
  });
  return (
    <details className="rounded-lg border border-line px-3 py-2 text-sm">
      <summary className="cursor-pointer">{s.t("builder.post.title")}</summary>
      <div className="mt-2 space-y-2">
        <p className="text-xs text-muted">{s.t("builder.post.hint")}</p>
        <input
          className="input"
          autoCapitalize="none"
          aria-label={s.t("builder.set.channel")}
          placeholder="@channel"
          value={channel}
          onChange={(e) => setChannel(e.target.value)}
        />
        {name && !CHANNEL.test(name) ? (
          <p className="text-xs text-muted">{s.t("builder.post.channelBad")}</p>
        ) : null}
        <button
          type="button"
          className="btn-secondary text-xs"
          disabled={busy || post.busy || !live || !CHANNEL.test(name)}
          onClick={() => void post.run().catch(() => {})}
        >
          {s.t("builder.post.go")}
        </button>
        {done?.ok ? (
          <p role="status">
            {s.t("builder.post.done")}{" "}
            {done.url ? (
              <a href={done.url} target="_blank" rel="noreferrer" className="underline">
                {s.t("builder.post.open")}
              </a>
            ) : null}
          </p>
        ) : done ? (
          <p role="alert" className="text-danger">
            {s.t(`builder.post.no.${done.reason}` as AdminKey)}
          </p>
        ) : null}
        <ErrorBox error={post.error} />
      </div>
    </details>
  );
}

/** Завтра в десять по часам магазина. */
function tomorrow(utcOffset: string): string {
  const [h, m] = utcOffset.slice(1).split(":").map(Number) as [number, number];
  const shift = (h * 60 + m) * (utcOffset.startsWith("-") ? -1 : 1);
  const day = new Date(Date.now() + shift * 60_000 + 86_400_000).toISOString().slice(0, 10);
  return `${day}T10:00`;
}
