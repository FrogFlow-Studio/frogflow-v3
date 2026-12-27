import { useEffect, useMemo, useRef, useState } from "react";
import { changeToneFn, translateTextsFn } from "@/app/admin/builder-ai.functions";
import type { AdminKey } from "@/app/i18n/admin";
import { Card, ErrorBox, useAction } from "@/app/ui";
import {
  batches,
  putTexts,
  TONES,
  untranslated,
  type Tone,
  type Translated,
} from "@/core/builder/ai/texts";
import type { BotSpec } from "@/core/builder/spec";
import type { Screen } from "./shared";
import { AiLocked, OutcomeNote } from "./start";

/** Перевести одним нажатием всё, что ещё не переведено. Переводы ложатся в схему одной правкой. */
export function TranslateTexts({
  s,
  spec,
  update,
}: {
  s: Screen;
  spec: BotSpec;
  update: (make: (spec: BotSpec) => BotSpec) => void;
}) {
  const left = useMemo(() => untranslated(spec), [spec]);
  const [at, setAt] = useState({ done: 0, all: 0 });
  const [end, setEnd] = useState<{ why: string | null; done: number; lost: number } | null>(null);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  const run = useAction(async () => {
    const { defaultLanguage: from, languages } = spec.bot;
    const to = languages.filter((l) => l !== from);
    const texts = left.map((t) => ({ id: t.id, text: t.text[from]! }));
    const got: Translated = [];
    let why: string | null = null;
    let asked = 0;
    setEnd(null);
    setAt({ done: 0, all: texts.length });
    try {
      for (const part of batches(texts)) {
        if (gone.current) return;
        const r = await translateTextsFn({ data: { from, to, texts: part } });
        if (!r.ok) {
          why = r.why;
          break;
        }
        got.push(...r.got);
        asked += part.length;
        setAt({ done: asked, all: texts.length });
      }
    } finally {
      // За готовые пачки уже заплачено: сбой на следующей их не теряет.
      if (got.length && !gone.current) update((now) => putTexts(now, texts, got));
      setEnd({ why, done: got.length, lost: asked - got.length });
    }
  });
  if (spec.bot.languages.length < 2 || (!left.length && !end)) return null;
  return (
    <Card title={s.t("builder.translate")}>
      {left.length > 0 && (
        <p className="text-sm">{s.t("builder.translateLeft", { n: left.length })}</p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-3 empty:hidden">
        {left.length > 0 && (
          <button
            type="button"
            className="btn-primary"
            disabled={s.ai !== "ok" || run.busy}
            onClick={() => void run.run().catch(() => {})}
          >
            {s.t("builder.translateGo")}
          </button>
        )}
        {run.busy && (
          <span role="status" className="text-sm text-muted">
            {s.t("builder.translateNow", at)}
          </span>
        )}
        {left.length > 0 && <AiLocked ai={s.ai} s={s} />}
      </div>
      {end && !run.busy && (
        <div className="mt-2 space-y-1 text-sm" role="status">
          {end.done > 0 && <p>{s.t("builder.translateDone", { n: end.done })}</p>}
          {end.lost > 0 && <p>{s.t("builder.translateLost", { n: end.lost })}</p>}
          <OutcomeNote result={end.why} s={s} />
        </div>
      )}
      <ErrorBox error={run.error} />
    </Card>
  );
}

/** Переписать текст короче, теплее или строже. Новый текст сперва показываем, а не подменяем. */
export function ToneTools({
  s,
  value,
  onChange,
}: {
  s: Screen;
  value: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState<string | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  const ask = useAction(async (tone: Tone) => {
    setFound(null);
    setWhy(null);
    const r = await changeToneFn({ data: { text: value, tone } });
    if (r.ok) setFound(r.text);
    else setWhy(r.why);
  });
  if (value.trim().length < 2) return null;
  if (!open)
    return (
      <button
        type="button"
        className="mt-1 text-xs text-muted underline hover:text-accent"
        onClick={() => setOpen(true)}
      >
        {s.t("builder.tone")}
      </button>
    );
  return (
    <div className="mt-1 space-y-2 rounded-lg border border-line p-2">
      <div className="flex flex-wrap items-center gap-1">
        {TONES.map((tone) => (
          <button
            key={tone}
            type="button"
            className="btn-secondary text-sm"
            disabled={s.ai !== "ok" || ask.busy}
            onClick={() => void ask.run(tone).catch(() => {})}
          >
            {s.t(`builder.tone.${tone}` as AdminKey)}
          </button>
        ))}
        {ask.busy && (
          <span role="status" className="text-xs text-muted">
            {s.t("builder.tone.wait")}
          </span>
        )}
      </div>
      <AiLocked ai={s.ai} s={s} />
      {found !== null && (
        <>
          <p className="whitespace-pre-wrap rounded-md bg-accent/5 p-2 text-sm">{found}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-primary text-sm"
              onClick={() => {
                onChange(found);
                setFound(null);
                setOpen(false);
              }}
            >
              {s.t("builder.tone.take")}
            </button>
            <button type="button" className="btn-ghost text-sm" onClick={() => setFound(null)}>
              {s.t("builder.tone.keep")}
            </button>
          </div>
        </>
      )}
      {why === "lost" && <p className="text-sm">{s.t("builder.tone.lost")}</p>}
      <OutcomeNote result={why} s={s} />
      <ErrorBox error={ask.error} />
    </div>
  );
}
