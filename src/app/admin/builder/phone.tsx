import { useEffect, useMemo, useRef, useState } from "react";
import type { BotSpec, Lang } from "@/core/builder/spec";
import qrcode from "qrcode-generator";
import type { OutButton, OutMessage } from "@/core/builder/engine";
import { buttonRows } from "@/core/builder/spec/buttons";
import { QR_MEDIA } from "@/core/builder/engine/blocks/ticket";
import {
  phoneSession,
  type PhoneLine,
  type PhoneSeats,
  type PhoneSession,
} from "@/core/builder/sim/phone";
import { bareSpec } from "@/core/builder/build/notes";
import type { Persona } from "@/core/builder/sim/preset";
import { stepTitle } from "./labels";
import { Thumb } from "./media";
import { Rich } from "./rich";
import type { AdminKey } from "@/app/i18n/admin";
import type { Screen } from "./shared";

/**
 * Проба бота в телефоне: тот же движок, что отвечает клиентам, но в памяти страницы. Идёт по
 * схеме, которую владелец видит сейчас, даже несохранённой. В базу ничего не пишет.
 */
export function Phone({
  s,
  spec,
  step,
  onTried,
  play,
}: {
  s: Screen;
  spec: BotSpec;
  step?: string | null;
  /** Владелец начал разговор в пробе. */
  onTried?: () => void;
  /** Разговор идёт сам с этого шага: владелец отвечает на вопросы и сразу видит бота. */
  play?: string;
}) {
  const langs = spec.bot.languages;
  const [lang, setLang] = useState<Lang>(
    langs.includes(s.locale as Lang) ? (s.locale as Lang) : spec.bot.defaultLanguage,
  );
  const [who, setWho] = useState<Persona>({});
  const [from, setFrom] = useState<string | null>(null);
  const at = play === undefined ? from : play === spec.start ? null : play;
  const start = at && spec.steps[at] ? at : undefined;
  // Название шага или его место на карте разговора не меняют: проба идёт дальше.
  const key = JSON.stringify([bareSpec(spec), who, start]);
  const session = useMemo<PhoneSession>(
    () => phoneSession(spec, { lang, who, ...(start ? { from: start } : {}) }),
    // Новая схема или язык — разговор с начала.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, lang],
  );
  const [lines, setLines] = useState<PhoneLine[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [pay, setPay] = useState(false);
  const [hall, setHall] = useState<PhoneSeats | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [goods, setGoods] = useState<Array<{ id: string; name: string; price: number }> | null>(
    null,
  );
  const [basket, setBasket] = useState<Record<string, number>>({});
  const [slots, setSlots] = useState<Array<{ date: string; times: string[] }> | null>(null);
  const [sheet, setSheet] = useState<PhoneQuestion[] | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const current = useRef(session);
  current.current = session;
  useEffect(() => {
    setLines([]);
    setFailed(null);
    setPay(false);
    setHall(null);
    setSlots(null);
    setGoods(null);
    setSheet(null);
  }, [session]);
  // Прокручиваем только сам чат: scrollIntoView двигал бы и страницу, и кнопка уходила из-под пальца.
  useEffect(() => {
    if (end.current) end.current.scrollTop = end.current.scrollHeight;
  }, [lines]);

  const act = async (fn: () => Promise<PhoneLine[]>, own = true) => {
    setFailed(null);
    if (own) onTried?.();
    try {
      const next = await fn();
      // Пока бот отвечал, схему поменяли: это ответ прежнего бота.
      if (current.current !== session) return;
      setLines([...next]);
      setPay(await session.invoiceOpen());
      setHall(session.waits() === "seats" ? await session.seats() : null);
      setChosen([]);
      setSlots(session.waits() === "calendar" ? await session.calendar() : null);
      setGoods(session.waits() === "store" ? await session.store() : null);
      setBasket({});
      setSheet(session.waits() === "form" ? await session.form() : null);
    } catch (e) {
      setLines([...session.lines()]);
      setFailed(e instanceof Error ? e.message : String(e));
    }
  };
  useEffect(() => {
    if (play !== undefined) void act(session.start, false);
    // Один раз на каждую новую схему.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, play === undefined]);
  const waits = session.waits();
  const said = [...lines].reverse().find((l) => l.from === "bot");
  const request = said?.from === "bot" ? said.msg.request : undefined;
  const last = session.buttons();
  const menu = session.menu();
  const pollLine = [...lines].reverse().find((l) => l.from === "bot");
  const openPoll = pollLine?.from === "bot" && pollLine.msg.poll && waits === "poll";

  const others = spec.tags || spec.links;
  return (
    <div className="space-y-2">
      {play === undefined && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {start ? (
              <>
                <span className="min-w-0 flex-1 truncate text-xs text-muted">
                  {s.t("builder.phoneFromNow", { step: stepTitle(s.t, spec, start, s.locale) })}
                </span>
                <button type="button" className="btn-ghost text-xs" onClick={() => setFrom(null)}>
                  {s.t("builder.phoneFromStart")}
                </button>
              </>
            ) : step && step !== spec.start && spec.steps[step] ? (
              <button type="button" className="btn-ghost text-xs" onClick={() => setFrom(step)}>
                {s.t("builder.phoneFrom")}
              </button>
            ) : null}
          </div>
          <details className="text-sm">
            <summary className="cursor-pointer text-xs text-muted">
              {s.t("builder.persona")}
            </summary>
            <div className="mt-2 space-y-2 rounded-md border border-line p-3">
              <label className="block">
                <span className="label">{s.t("builder.personaName")}</span>
                <input
                  className="input"
                  maxLength={60}
                  value={who.name ?? ""}
                  onChange={(e) => setWho({ ...who, name: e.target.value })}
                />
              </label>
              {spec.links && (
                <label className="block">
                  <span className="label">{s.t("builder.personaSource")}</span>
                  <select
                    className="input"
                    value={who.source ?? ""}
                    onChange={(e) => setWho({ ...who, source: e.target.value })}
                  >
                    <option value="">{s.t("builder.personaNoSource")}</option>
                    {Object.keys(spec.links).map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {spec.tags && (
                <fieldset>
                  <legend className="label">{s.t("builder.personaTags")}</legend>
                  <div className="flex flex-wrap gap-3">
                    {Object.entries(spec.tags).map(([k, name]) => (
                      <label key={k} className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={who.tags?.includes(k) ?? false}
                          onChange={(e) =>
                            setWho({
                              ...who,
                              tags: e.target.checked
                                ? [...(who.tags ?? []), k]
                                : (who.tags ?? []).filter((t) => t !== k),
                            })
                          }
                        />
                        {name}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              {!others && <p className="text-xs text-muted">{s.t("builder.personaMore")}</p>}
            </div>
          </details>
        </>
      )}
      <div className="flex h-[36rem] flex-col overflow-hidden rounded-[1.75rem] border-4 border-fg/80 bg-surface-2">
        <div className="flex items-center justify-between gap-2 border-b border-line bg-surface px-3 py-2">
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">{spec.bot.name}</div>
            <div className="text-[11px] text-muted">{s.t("builder.phoneHint")}</div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {langs.length > 1 && (
              <select
                className="input h-7 w-auto py-0 text-xs"
                value={lang}
                aria-label={s.t("nav.language")}
                onChange={(e) => setLang(e.target.value as Lang)}
              >
                {langs.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              className="btn-ghost text-xs"
              onClick={() => {
                session.restart();
                setLines([]);
                setFailed(null);
                setPay(false);
              }}
            >
              {s.t("builder.phoneRestart")}
            </button>
          </div>
        </div>
        <div ref={end} className="flex-1 space-y-2 overflow-y-auto p-3">
          {lines.length === 0 && (
            <div className="flex h-full items-center justify-center">
              <button type="button" className="btn-primary" onClick={() => void act(session.start)}>
                {s.t("builder.phoneStart")}
              </button>
            </div>
          )}
          {lines.map((l, i) => (
            <Line
              key={i}
              line={l}
              s={s}
              active={l.from === "bot" && l.msg.buttons === last}
              onPress={(b) => void act(() => session.press(b))}
              onOwner={(data) => void act(() => session.owner(data))}
            />
          ))}
          {failed && (
            <div className="rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger">
              {s.t("builder.phoneFailed", { error: failed })}
            </div>
          )}
        </div>
        {lines.length > 0 && (
          <div className="space-y-2 border-t border-line bg-surface p-2">
            {openPoll && pollLine.msg.poll && (
              <div className="grid gap-1">
                {pollLine.msg.poll.options.map((o, i) => (
                  <button
                    key={i}
                    type="button"
                    className="btn-secondary text-sm"
                    onClick={() => void act(() => session.vote(i))}
                  >
                    {o}
                  </button>
                ))}
              </div>
            )}
            {waits === "phone" && (
              <button
                type="button"
                className="btn-secondary w-full text-sm"
                onClick={() => void act(() => session.contact())}
              >
                {s.t("builder.phoneContact")}
              </button>
            )}
            {waits === "location" && (
              <button
                type="button"
                className="btn-secondary w-full text-sm"
                onClick={() => void act(session.location)}
              >
                {s.t("builder.phoneLocation")}
              </button>
            )}
            {request?.more?.length ? (
              <div className="flex gap-1">
                {request.more.map((label) => (
                  <button
                    key={label}
                    type="button"
                    className="btn-ghost flex-1 text-xs"
                    onClick={() => void act(() => session.say(label))}
                  >
                    {label}
                  </button>
                ))}
              </div>
            ) : null}
            {waits && FILES[waits] ? (
              <button
                type="button"
                className="btn-secondary w-full text-sm"
                onClick={() => void act(() => session.file(FILES[waits]!))}
              >
                {s.t(`builder.phoneSend.${waits}` as AdminKey)}
              </button>
            ) : null}
            {sheet ? (
              <PhoneForm
                s={s}
                lang={lang}
                questions={sheet}
                onSend={(answers) => void act(() => session.sendForm(answers))}
              />
            ) : null}
            {(waits === "photo" || waits === "photos") && (
              <button
                type="button"
                className="btn-secondary w-full text-sm"
                onClick={() => void act(session.photo)}
              >
                {s.t("builder.phonePhoto")}
              </button>
            )}
            {goods && (
              <div className="max-h-44 space-y-1 overflow-y-auto rounded-lg border border-line bg-surface p-2">
                <div className="text-[11px] text-muted">{s.t("builder.phoneStore")}</div>
                {goods.map((g) => (
                  <div key={g.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate">
                      {g.name} · {g.price}
                    </span>
                    <span className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        className="rounded border border-line px-1.5"
                        onClick={() =>
                          setBasket((b) => ({ ...b, [g.id]: Math.max(0, (b[g.id] ?? 0) - 1) }))
                        }
                      >
                        −
                      </button>
                      <span className="w-4 text-center">{basket[g.id] ?? 0}</span>
                      <button
                        type="button"
                        className="rounded border border-line px-1.5"
                        onClick={() =>
                          setBasket((b) => ({ ...b, [g.id]: Math.min(99, (b[g.id] ?? 0) + 1) }))
                        }
                      >
                        +
                      </button>
                    </span>
                  </div>
                ))}
                <button
                  type="button"
                  className="btn-secondary w-full text-sm"
                  disabled={!Object.values(basket).some((n) => n > 0)}
                  onClick={() =>
                    void act(() =>
                      session.pickItems(
                        Object.entries(basket)
                          .filter(([, qty]) => qty > 0)
                          .map(([i, qty]) => ({ i, qty })),
                      ),
                    )
                  }
                >
                  {s.t("builder.phoneSeatsDone")}
                </button>
              </div>
            )}
            {slots && (
              <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-line bg-surface p-2">
                <div className="text-[11px] text-muted">{s.t("builder.phoneCalendar")}</div>
                {slots.map((d) => (
                  <div key={d.date} className="flex flex-wrap items-center gap-1">
                    <span className="w-10 text-[11px] text-muted">
                      {d.date.slice(8, 10)}.{d.date.slice(5, 7)}
                    </span>
                    {d.times.map((tm) => (
                      <button
                        key={tm}
                        type="button"
                        className="rounded border border-line px-1.5 py-0.5 text-xs"
                        onClick={() => void act(() => session.pickSlot(d.date, tm))}
                      >
                        {tm}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            )}
            {hall && (
              <div className="space-y-1.5 rounded-lg border border-line bg-surface p-2">
                <div className="text-[11px] text-muted">{s.t("builder.phoneSeats")}</div>
                <div className="flex flex-wrap gap-1">
                  {hall.general
                    ? Array.from({ length: Math.min(hall.max, hall.free.length) }, (_, i) => (
                        <button
                          key={i}
                          type="button"
                          className="btn-secondary px-2 text-xs"
                          onClick={() => void act(() => session.pickSeats(i + 1))}
                        >
                          {i + 1}
                        </button>
                      ))
                    : hall.free.map((label) => (
                        <button
                          key={label}
                          type="button"
                          aria-pressed={chosen.includes(label)}
                          className={`rounded px-2 py-1 text-xs ${
                            chosen.includes(label) ? "bg-accent text-white" : "border border-line"
                          }`}
                          onClick={() =>
                            setChosen((c) =>
                              c.includes(label)
                                ? c.filter((x) => x !== label)
                                : c.length < hall.max
                                  ? [...c, label]
                                  : c,
                            )
                          }
                        >
                          {label}
                        </button>
                      ))}
                </div>
                {!hall.general && (
                  <button
                    type="button"
                    className="btn-secondary w-full text-sm"
                    disabled={!chosen.length}
                    onClick={() => void act(() => session.pickSeats(chosen))}
                  >
                    {s.t("builder.phoneSeatsDone")}
                  </button>
                )}
              </div>
            )}
            {pay && (
              <button
                type="button"
                className="btn-secondary w-full text-sm"
                onClick={() => void act(session.payInvoice)}
              >
                ⭐ {s.t("builder.phonePay")}
              </button>
            )}
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const v = text.trim();
                if (!v) return;
                setText("");
                void act(() => (v.startsWith("/") ? session.start() : session.say(v)));
              }}
            >
              <input
                className="input flex-1"
                value={text}
                placeholder={menu?.hint ?? s.t("builder.phoneInput")}
                onChange={(e) => setText(e.target.value)}
              />
              <button type="submit" className="btn-primary">
                {s.t("builder.phoneSend")}
              </button>
            </form>
            {menu ? (
              <div className="space-y-1" role="group" aria-label={s.t("builder.menu")}>
                {menu.rows.map((row, r) => (
                  <div key={r} className="flex gap-1">
                    {row.map((label) => (
                      <button
                        key={label}
                        type="button"
                        className="min-w-0 flex-1 truncate rounded-md border border-line bg-surface-2 px-2 py-1.5 text-xs"
                        onClick={() => void act(() => session.say(label))}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}

const FILES: Partial<Record<string, "document" | "voice" | "video">> = {
  file: "document",
  voice: "voice",
  video: "video",
};
type PhoneQuestion = Awaited<ReturnType<PhoneSession["form"]>>[number];

/** Страница анкеты в пробе: ответы уже заполнены подходящими, их можно поменять. */
function PhoneForm({
  s,
  lang,
  questions,
  onSend,
}: {
  s: Screen;
  lang: Lang;
  questions: PhoneQuestion[];
  onSend: (answers: Record<string, string | string[]>) => void;
}) {
  const [said, setSaid] = useState<Record<string, string | string[]>>(() =>
    Object.fromEntries(questions.map((q) => [q.id, q.sample])),
  );
  const put = (id: string, v: string | string[]) => setSaid((all) => ({ ...all, [id]: v }));
  return (
    <div className="max-h-52 space-y-2 overflow-y-auto rounded-lg border border-line p-2">
      <div className="text-[11px] text-muted">{s.t("builder.phoneForm")}</div>
      {questions.map((q) => {
        const now = said[q.id] ?? "";
        const title = q.step.text[lang] ?? "";
        return (
          <label key={q.id} className="block text-xs">
            <span className="block truncate">{title}</span>
            {q.step.choices ? (
              <select
                className="input h-8 py-0 text-xs"
                multiple={q.step.input === "many"}
                size={q.step.input === "many" ? Math.min(3, q.step.choices.length) : undefined}
                style={q.step.input === "many" ? { height: "auto" } : undefined}
                value={now}
                onChange={(e) =>
                  put(
                    q.id,
                    q.step.input === "many"
                      ? [...e.target.selectedOptions].map((o) => o.value)
                      : e.target.value,
                  )
                }
              >
                {q.step.choices.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.text[lang]}
                  </option>
                ))}
              </select>
            ) : (
              <input
                className="input h-8 text-xs"
                value={String(now)}
                onChange={(e) => put(q.id, e.target.value)}
              />
            )}
          </label>
        );
      })}
      <button type="button" className="btn-secondary w-full text-sm" onClick={() => onSend(said)}>
        {s.t("builder.phoneSeatsDone")}
      </button>
    </div>
  );
}

const STYLE: Record<NonNullable<OutButton["style"]>, string> = {
  primary: "bg-[#2481cc] text-white",
  success: "bg-ok text-white",
  danger: "bg-danger text-white",
};

const CHIP = "block w-full truncate rounded-lg px-2 py-1.5 text-center text-xs";

/** Кнопка «Скопировать»: в Telegram текст уходит в буфер, в пробе тоже. */
function CopyButton({ b, s, look }: { b: OutButton; s: Screen; look: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      title={b.copy}
      className={`${CHIP} ${look}`}
      onClick={() => {
        navigator.clipboard?.writeText(b.copy ?? "").catch(() => {});
        setDone(true);
      }}
    >
      {done ? s.t("builder.phoneCopied") : `${b.text} ⧉`}
    </button>
  );
}

function Buttons({
  s,
  buttons,
  columns,
  active,
  onPress,
}: {
  s: Screen;
  buttons: OutButton[];
  columns?: number | undefined;
  active: boolean;
  onPress: (b: OutButton) => void;
}) {
  return (
    <div className="mt-1 space-y-1">
      {buttonRows(buttons, columns).map((row, r) => (
        <div key={r} className="flex gap-1">
          {row.map((b, i) => {
            const look = b.style ? STYLE[b.style] : "bg-surface";
            const link = b.url ?? b.app;
            return (
              <div key={i} className="min-w-0 flex-1">
                {link ? (
                  <a href={link} target="_blank" rel="noreferrer" className={`${CHIP} ${look}`}>
                    {b.text} {b.app ? "▣" : "↗"}
                  </a>
                ) : b.copy ? (
                  <CopyButton b={b} s={s} look={look} />
                ) : (
                  <button
                    type="button"
                    disabled={!active}
                    className={`${CHIP} ${look} disabled:opacity-60`}
                    onClick={() => onPress(b)}
                  >
                    {b.text}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** QR билета в пробе рисуем тут же; в Telegram его рисует сервер. */
function Qr({ text }: { text: string }) {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  return (
    <div
      className="mb-1 w-40 rounded-lg bg-white p-1"
      dangerouslySetInnerHTML={{
        __html: qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true }),
      }}
    />
  );
}

function Media({ msg }: { msg: OutMessage }) {
  if (msg.media?.url.startsWith(QR_MEDIA))
    return <Qr text={msg.media.url.slice(QR_MEDIA.length)} />;
  const items = msg.album ?? (msg.media ? [msg.media] : []);
  if (!items.length) return null;
  return (
    <div className={`mb-1 grid gap-1 ${items.length > 1 ? "grid-cols-2" : ""}`}>
      {items.map((m, i) => (
        <figure key={i} className="min-w-0">
          <Thumb
            media={m}
            className={
              m.kind === "video_note"
                ? "size-32 !rounded-full"
                : m.kind === "photo"
                  ? "h-40 w-full"
                  : "h-16 w-full"
            }
          />
          {"name" in m && m.name && m.kind !== "photo" ? (
            <figcaption className="truncate text-[11px] text-muted">{m.name}</figcaption>
          ) : null}
          {"text" in m && m.text ? (
            <figcaption className="text-xs">
              <Rich text={m.text} marks={m.marks} />
            </figcaption>
          ) : null}
        </figure>
      ))}
    </div>
  );
}

function Line({
  line,
  s,
  active,
  onPress,
  onOwner,
}: {
  line: PhoneLine;
  s: Screen;
  active: boolean;
  onPress: (b: OutButton) => void;
  onOwner: (data: string) => void;
}) {
  if (line.from === "me")
    return (
      <div className="ml-auto max-w-[80%] rounded-2xl rounded-br-sm bg-accent px-3 py-2 text-sm text-white">
        {line.text}
      </div>
    );
  if (line.from === "owner")
    return (
      <div className="rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-xs">
        <div className="mb-1 font-medium">{s.t("builder.phoneOwner")}</div>
        <div className="whitespace-pre-wrap">{line.note.text}</div>
        {line.note.buttons?.length ? (
          <Buttons
            s={s}
            buttons={line.note.buttons}
            columns={line.note.buttons.length}
            active
            onPress={(b) => b.data && onOwner(b.data)}
          />
        ) : null}
      </div>
    );
  const m = line.msg;
  return (
    <div className="max-w-[85%]">
      <div className="rounded-2xl rounded-bl-sm border border-line bg-surface px-3 py-2 text-sm">
        <Media msg={m} />
        {m.poll && <div className="mb-1 text-[11px] uppercase text-muted">📊</div>}
        {m.place ? (
          <a
            href={`https://www.google.com/maps?q=${m.place.lat},${m.place.lng}`}
            target="_blank"
            rel="noreferrer"
            className="block rounded-lg bg-surface-2 px-3 py-4 text-center"
          >
            <span className="block text-xl">📍</span>
            <span className="block font-medium">
              {m.place.title ?? `${m.place.lat}, ${m.place.lng}`}
            </span>
            {m.place.address ? (
              <span className="block text-xs text-muted">{m.place.address}</span>
            ) : null}
          </a>
        ) : null}
        {m.contact ? (
          <a href={`tel:${m.contact.phone.replace(/[^+\d]/g, "")}`} className="block">
            <span className="block font-medium">👤 {m.contact.name}</span>
            <span className="block text-xs text-muted">{m.contact.phone}</span>
          </a>
        ) : null}
        {m.text && (
          <div className="whitespace-pre-wrap">
            <Rich text={m.text} marks={m.marks} />
          </div>
        )}
        {m.mono && (
          <pre className="mt-1 overflow-x-auto font-mono text-[10px] leading-tight">{m.mono}</pre>
        )}
        {m.after && <div className="mt-1 whitespace-pre-wrap">{m.after}</div>}
        {m.poll && (
          <ul className="mt-1 space-y-0.5 text-xs text-muted">
            {m.poll.options.map((o, i) => (
              <li key={i}>○ {o}</li>
            ))}
          </ul>
        )}
      </div>
      {m.buttons?.length ? (
        <Buttons s={s} buttons={m.buttons} columns={m.columns} active={active} onPress={onPress} />
      ) : null}
      {m.typing || m.pin || m.deleteAt ? (
        <div className="mt-0.5 text-[11px] text-muted">
          {[
            m.typing ? s.t("builder.phoneTyping", { n: m.typing }) : "",
            m.pin ? s.t("builder.phonePinned") : "",
            m.deleteAt ? s.t("builder.phoneGone") : "",
          ]
            .filter(Boolean)
            .join(". ")}
        </div>
      ) : null}
      {m.request && (
        <div className="mt-1 text-center text-[11px] text-muted">⌨ {m.request.text}</div>
      )}
    </div>
  );
}
