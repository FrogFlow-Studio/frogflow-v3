import { useEffect, useMemo, useRef, useState } from "react";
import qrcode from "qrcode-generator";
import type { Locale } from "@/core/i18n/locale";
import type { OutButton } from "@/core/builder/engine";
import { QR_MEDIA } from "@/core/builder/engine/blocks/ticket";
import { phoneSession, type PhoneLine } from "@/core/builder/sim/phone";
import { buttonRows } from "@/core/builder/spec/buttons";
import type { LandingKey, LandingT } from "@/app/i18n/landing";
import { DEMO_BOTS, demoSpec, type DemoBot } from "./bot-demo-spec";

/**
 * Живой бот на странице конструктора: тот же движок, что отвечает клиентам, но в памяти
 * страницы. Никому ничего не шлёт и ничего не сохраняет. Видна и вторая сторона: что придёт
 * владельцу.
 */
export default function BotDemo({ t, locale }: { t: LandingT; locale: Locale }) {
  const [bot, setBot] = useState<DemoBot>("tickets");
  return (
    <div className="mx-auto w-full max-w-sm">
      <div role="group" aria-label={t("niche.builder.demo.pick")} className="mb-3 flex gap-1">
        {DEMO_BOTS.map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={bot === id}
            onClick={() => setBot(id)}
            className={`min-h-11 flex-1 rounded-lg px-2 text-sm font-semibold ${
              bot === id ? "bg-accent/15 text-accent" : "text-muted hover:text-fg"
            }`}
          >
            {t(`niche.builder.demo.${id}` as LandingKey)}
          </button>
        ))}
      </div>
      <Chat key={`${bot}.${locale}`} bot={bot} t={t} locale={locale} />
      <p className="mt-3 text-sm text-muted">{t("niche.builder.demo.note")}</p>
    </div>
  );
}

function Chat({ bot, t, locale }: { bot: DemoBot; t: LandingT; locale: Locale }) {
  const session = useMemo(
    () => phoneSession(demoSpec(bot, locale, t("niche.builder.demo.name")), { lang: locale }),
    // Другой бот или язык — новый разговор: компонент пересоздаётся по key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const [lines, setLines] = useState<PhoneLine[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const feed = useRef<HTMLDivElement>(null);

  const act = async (fn: () => Promise<PhoneLine[]>) => {
    if (busy) return;
    setBusy(true);
    try {
      setLines([...(await fn())]);
    } catch {
      setLines([...session.lines()]);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    let live = true;
    session.start().then(
      (l) => {
        if (live) setLines([...l]);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [session]);
  // Листаем только сам чат: страница под посетителем стоит на месте.
  useEffect(() => {
    const el = feed.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines]);

  const waits = session.waits();
  const lastBot = lines.map((l) => l.from).lastIndexOf("bot");
  const again = () => {
    session.restart();
    void act(() => session.start());
  };

  return (
    <div className="flex h-[540px] flex-col overflow-hidden rounded-[28px] border border-line bg-surface">
      <div className="flex items-center justify-between gap-2 border-b border-line px-5 py-3">
        <span className="truncate font-semibold">{t("niche.builder.demo.name")}</span>
        <button
          type="button"
          onClick={again}
          className="min-h-8 text-sm text-muted underline-offset-4 hover:text-fg hover:underline"
        >
          {t("niche.builder.demo.again")}
        </button>
      </div>
      <div
        ref={feed}
        role="log"
        aria-label={t("niche.builder.demo.chat")}
        className="flex flex-1 flex-col gap-2 overflow-y-auto bg-bg p-4"
      >
        {lines.map((l, i) => (
          <Line
            key={i}
            line={l}
            t={t}
            active={!busy && (l.from === "owner" ? i > lastBot : i === lastBot && !waits)}
            onPress={(b) => void act(() => session.press(b))}
            onOwner={(d) => void act(() => session.owner(d))}
          />
        ))}
      </div>
      <form
        className="flex gap-2 border-t border-line p-3"
        onSubmit={(e) => {
          e.preventDefault();
          const said = text.trim();
          if (!said) return;
          setText("");
          void act(() => session.say(said));
        }}
      >
        {waits === "phone" && (
          <button
            type="button"
            className="btn-primary shrink-0 px-3"
            onClick={() => void act(() => session.contact("+77000000000"))}
          >
            {t("niche.builder.demo.contact")}
          </button>
        )}
        <input
          className="input min-w-0 flex-1"
          aria-label={t("niche.builder.demo.write")}
          placeholder={t("niche.builder.demo.write")}
          maxLength={200}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </form>
    </div>
  );
}

function Qr({ text }: { text: string }) {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  return (
    <div
      className="mb-2 w-36 rounded-lg bg-white p-1"
      dangerouslySetInnerHTML={{
        __html: qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true }),
      }}
    />
  );
}

function Buttons({
  list,
  columns,
  active,
  onPress,
}: {
  list: OutButton[];
  columns?: number | undefined;
  active: boolean;
  onPress: (b: OutButton) => void;
}) {
  return (
    <div className="mt-1 grid gap-1">
      {buttonRows(list, columns).map((row, i) => (
        <div key={i} className="flex gap-1">
          {row.map((b, j) => (
            <button
              key={j}
              type="button"
              disabled={!active || !b.data}
              onClick={() => onPress(b)}
              className="min-h-10 min-w-0 flex-1 rounded-lg bg-accent/15 px-2 py-1.5 text-sm font-medium text-fg enabled:hover:bg-accent/25 disabled:opacity-50"
            >
              {b.text}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

function Line({
  line,
  t,
  active,
  onPress,
  onOwner,
}: {
  line: PhoneLine;
  t: LandingT;
  active: boolean;
  onPress: (b: OutButton) => void;
  onOwner: (data: string) => void;
}) {
  if (line.from === "me")
    return (
      <div className="ml-auto max-w-[80%] rounded-2xl rounded-br-sm bg-accent/25 px-3 py-2 text-sm">
        {line.text}
      </div>
    );
  if (line.from === "owner")
    return (
      <div className="rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-sm">
        <p className="mb-1 font-semibold">{t("niche.builder.demo.owner")}</p>
        <p className="whitespace-pre-wrap">{line.note.text}</p>
        {line.note.buttons?.length ? (
          <Buttons
            list={line.note.buttons}
            columns={2}
            active={active}
            onPress={(b) => b.data && onOwner(b.data)}
          />
        ) : null}
      </div>
    );
  const m = line.msg;
  return (
    <div className="max-w-[88%]">
      <div className="rounded-2xl rounded-bl-sm border border-line bg-surface px-3 py-2 text-sm">
        {m.media?.url.startsWith(QR_MEDIA) && <Qr text={m.media.url.slice(QR_MEDIA.length)} />}
        <p className="whitespace-pre-wrap">{m.text}</p>
      </div>
      {m.buttons?.length ? (
        <Buttons list={m.buttons} columns={m.columns} active={active} onPress={onPress} />
      ) : null}
    </div>
  );
}
