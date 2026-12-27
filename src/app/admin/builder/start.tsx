import { PALETTE, type PaletteGroup } from "@/core/builder/build/palette";
import { TEMPLATE_IDS } from "@/core/builder/build/templates";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  advanceBuilderFn,
  answerBuilderFn,
  cancelBuilderFn,
  describeBotFn,
  startTemplateFn,
} from "@/app/admin/builder.functions";
import type { AdminKey } from "@/app/i18n/admin";
import { Card, ErrorBox, useAction } from "@/app/ui";
import { sleep, type BuilderView, type DraftView, type Screen } from "./shared";

const EXAMPLES = ["tickets", "booking", "requests", "survey"] as const;
/** Пустой лист — это кнопка «Собрать самому», среди примеров его нет. */
const EXAMPLE_BOTS = TEMPLATE_IDS.filter((id) => id !== "blank");

/** Почему ИИ закрыт, словами и со ссылкой, если владелец может это изменить. */
export function AiLocked({ ai, s }: { ai: BuilderView["ai"]; s: Screen }) {
  if (ai === "ok") return null;
  return (
    <div className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm">
      {s.t(`builder.ai.${ai}` as AdminKey)}
      {ai !== "off" && (
        <>
          {" "}
          <Link to="/admin/billing" className="font-medium underline">
            {s.t("builder.ai.subscribe")}
          </Link>
        </>
      )}
    </div>
  );
}

/** Ответ сервера, после которого работа ИИ не пошла: что сказать владельцу. */
export function OutcomeNote({ result, s }: { result: string | null; s: Screen }) {
  if (!result || result === "ok" || result === "idle" || result === "nothing") return null;
  if (result === "short")
    return (
      <p className="text-sm text-danger">
        {s.t("builder.res.short")}{" "}
        <Link to="/admin/ai-balance" className="underline">
          {s.t("builder.res.topUp")}
        </Link>
      </p>
    );
  const key = ["model", "busy"].includes(result) ? `builder.res.${result}` : null;
  return key ? <p className="text-sm text-muted">{s.t(key as AdminKey)}</p> : null;
}

/** Первый экран: собрать бота самому; ниже — описать словами или переделать готовый пример. */
export function StartScreen({
  s,
  view,
  onBack,
}: {
  s: Screen;
  view: BuilderView;
  /** Есть собранный бот: вернуться к нему, не начиная нового. */
  onBack?: () => void;
}) {
  const failed = view.draft?.phase === "failed";
  const [text, setText] = useState(view.draft?.description ?? "");
  const [result, setResult] = useState<string | null>(null);
  const hasBot = Boolean(view.draft?.spec);
  const sure = () => !hasBot || window.confirm(s.t("builder.replace"));
  const describe = useAction(async () => {
    if (!sure()) return;
    const r = await describeBotFn({ data: { description: text } });
    setResult(r.result);
    await s.refresh();
  });
  const take = useAction(async (template: (typeof TEMPLATE_IDS)[number]) => {
    if (!sure()) return;
    const r = await startTemplateFn({ data: { template } });
    setResult(r.result);
    await s.refresh();
  });
  const tooShort = text.trim().length < 10;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {onBack && (
        <button type="button" className="btn-ghost text-sm" onClick={onBack}>
          ← {s.t("builder.back")}
        </button>
      )}
      {failed && (
        <div className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm">
          {view.draft?.error
            ? s.t(`builder.err.${view.draft.error}` as AdminKey)
            : s.t("builder.failed")}
        </div>
      )}
      <Card title={s.t("builder.own.title")}>
        <p className="text-sm">{s.t("builder.own.text")}</p>
        <dl className="mt-4 grid gap-x-6 gap-y-3 border-t border-line pt-4 text-sm sm:grid-cols-2">
          {(Object.keys(PALETTE) as PaletteGroup[]).map((g) => (
            <div key={g}>
              <dt className="font-medium">{s.t(`builder.group.${g}` as AdminKey)}</dt>
              <dd className="text-muted">
                {PALETTE[g].map((k) => s.t(`builder.kind.${k}` as AdminKey)).join(", ")}
              </dd>
            </div>
          ))}
        </dl>
        <button
          type="button"
          className="btn-primary mt-4"
          disabled={take.busy}
          onClick={() => void take.run("blank").catch(() => {})}
        >
          {s.t("builder.own.start")}
        </button>
        <ErrorBox error={take.error} />
      </Card>
      <Card title={s.t("builder.describe")}>
        <p className="mb-3 text-sm text-muted">{s.t("builder.describeHint")}</p>
        <textarea
          className="input min-h-32"
          maxLength={4000}
          value={text}
          placeholder={s.t("builder.describePlaceholder")}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted">{s.t("builder.examples")}</span>
          {EXAMPLES.map((ex) => (
            <button
              key={ex}
              type="button"
              className="rounded-full border border-line px-2.5 py-1 hover:border-accent"
              onClick={() => setText(s.t(`builder.ex.${ex}Text` as AdminKey))}
            >
              {s.t(`builder.ex.${ex}` as AdminKey)}
            </button>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="btn-secondary"
            disabled={view.ai !== "ok" || tooShort || describe.busy}
            title={tooShort ? s.t("builder.short") : undefined}
            onClick={() => void describe.run().catch(() => {})}
          >
            {s.t("builder.build")}
          </button>
          <AiLocked ai={view.ai} s={s} />
        </div>
        <div className="mt-2">
          <OutcomeNote result={result} s={s} />
          <ErrorBox error={describe.error} />
        </div>
      </Card>
      <Card title={s.t("builder.templates")}>
        <p className="mb-3 text-sm text-muted">{s.t("builder.templatesHint")}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {EXAMPLE_BOTS.map((id) => (
            <div key={id} className="flex flex-col rounded-lg border border-line p-3">
              <div className="font-medium">{s.t(`builder.tpl.${id}` as AdminKey)}</div>
              <p className="mt-1 flex-1 text-sm text-muted">
                {s.t(`builder.tpl.${id}Text` as AdminKey)}
              </p>
              <button
                type="button"
                className="btn-secondary mt-3 self-start"
                disabled={take.busy}
                onClick={() => void take.run(id).catch(() => {})}
              >
                {s.t("builder.take")}
              </button>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

/** ИИ задал вопросы о будущем боте. */
export function QuestionsScreen({
  s,
  view,
  draft,
  onRedescribe,
}: {
  s: Screen;
  view: BuilderView;
  draft: DraftView;
  onRedescribe: () => void;
}) {
  const [answers, setAnswers] = useState<string[]>(draft.questions.map(() => ""));
  const [result, setResult] = useState<string | null>(null);
  const send = useAction(async () => {
    const r = await answerBuilderFn({ data: { draftId: draft.id, answers } });
    setResult(r.result);
    await s.refresh();
  });
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <button type="button" className="btn-ghost text-sm" onClick={onRedescribe}>
        ← {s.t("builder.changeDescription")}
      </button>
      <Card title={s.t("builder.questions")}>
        <p className="mb-3 text-sm text-muted">{s.t("builder.questionsHint")}</p>
        <div className="space-y-4">
          {draft.questions.map((q, i) => (
            <label key={i} className="block">
              <span className="label">{q}</span>
              <textarea
                className="input min-h-16"
                maxLength={1000}
                value={answers[i] ?? ""}
                onChange={(e) => setAnswers((a) => a.map((x, j) => (j === i ? e.target.value : x)))}
              />
            </label>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="btn-primary"
            disabled={view.ai !== "ok" || send.busy}
            onClick={() => void send.run().catch(() => {})}
          >
            {s.t("builder.answer")}
          </button>
          <AiLocked ai={view.ai} s={s} />
        </div>
        <OutcomeNote result={result} s={s} />
        <ErrorBox error={send.error} />
      </Card>
    </div>
  );
}

/**
 * ИИ работает: страница сама делает шаг за шагом (один шаг — один вызов модели), пока черновик
 * в работе. Закрытая вкладка ничего не теряет: шаги продолжатся, когда владелец вернётся.
 */
export function WorkingScreen({ s, draft }: { s: Screen; draft: DraftView }) {
  const [round, setRound] = useState(0);
  const [stuck, setStuck] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    if (stuck) return;
    let alive = true;
    void (async () => {
      const { result } = await advanceBuilderFn();
      if (!alive) return;
      if (result === "busy") await sleep(4000);
      else if (result !== "ok" && result !== "idle" && result !== "stale") {
        setStuck(result);
        return;
      }
      await s.refresh();
      if (alive) setRound((r) => r + 1);
    })().catch((e: unknown) => alive && setError(e));
    return () => {
      alive = false;
    };
    // Новый шаг — только после ответа на прошлый.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round, stuck]);
  const stop = useAction(async () => {
    await cancelBuilderFn({ data: { draftId: draft.id } });
    await s.refresh();
  });
  const task = draft.task ?? "write";
  return (
    <div className="mx-auto max-w-xl">
      <Card>
        <div className="flex items-center gap-3">
          {!stuck && !error && (
            <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-accent border-t-transparent" />
          )}
          <div className="font-medium">{s.t(`builder.work.${task}` as AdminKey)}</div>
        </div>
        <p className="mt-2 text-sm text-muted">{s.t("builder.workHint")}</p>
        <div className="mt-3">
          <OutcomeNote result={stuck} s={s} />
          <ErrorBox error={error ?? stop.error} />
        </div>
        <div className="mt-4 flex gap-2">
          {(stuck !== null || error !== null) && (
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                setError(null);
                setStuck(null);
                setRound((r) => r + 1);
              }}
            >
              {s.t("builder.continue")}
            </button>
          )}
          <button
            type="button"
            className="btn-secondary"
            disabled={stop.busy}
            onClick={() => void stop.run().catch(() => {})}
          >
            {s.t("builder.stop")}
          </button>
        </div>
      </Card>
    </div>
  );
}
