import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { Card, useAction } from "@/app/ui";
import { QUIZ_MAX_QUESTIONS, splitTags, type Quiz } from "@/core/quiz/pure";
import { panelT } from "@/v4/screens/panel-texts";
import type { SellerLang } from "@/v4/screens/screens";
import { v4SaveProductQuizFn } from "./v4-quiz.functions";

/**
 * Квиз-подбор (126) на «Каталоге (v4)»: вступление и до 5 вопросов; варианты — по
 * строке «Вариант: тег, тег». Пустые вопросы и вопросы с одним вариантом не сохраняются.
 */
type Draft = { text: string; options: string };

const toDraft = (q: Quiz["questions"][number]): Draft => ({
  text: q.text,
  options: q.options.map((o) => `${o.label}: ${o.tags.join(", ")}`).join("\n"),
});

function fromDraft(d: Draft): Quiz["questions"][number] {
  return {
    text: d.text.trim(),
    options: d.options
      .split("\n")
      .map((line) => {
        const at = line.indexOf(":");
        const label = (at < 0 ? line : line.slice(0, at)).trim().slice(0, 40);
        return { label, tags: at < 0 ? [] : splitTags(line.slice(at + 1)) };
      })
      .filter((o) => o.label),
  };
}

export function QuizCard({
  initial,
  lang,
  editable,
}: {
  initial: Quiz;
  lang: SellerLang;
  editable: boolean;
}) {
  const t = panelT(lang);
  const router = useRouter();
  const [intro, setIntro] = useState(initial.intro);
  const [drafts, setDrafts] = useState<Draft[]>(() => {
    const d = initial.questions.map(toDraft);
    while (d.length < QUIZ_MAX_QUESTIONS) d.push({ text: "", options: "" });
    return d;
  });
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    const saved = await v4SaveProductQuizFn({
      data: { intro: intro.trim(), questions: drafts.map(fromDraft).filter((q) => q.text) },
    });
    setNote(t("quizSaved").replace("{n}", String(saved.questions.length)));
    await router.invalidate();
  });
  const set = (i: number, patch: Partial<Draft>) =>
    setDrafts((ds) => ds.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  return (
    <Card title={t("quizTitle")}>
      <p className="mb-2 text-sm text-muted">{t("quizHint")}</p>
      <form
        className="grid gap-3 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          void act.run().catch(() => setNote(t("quizBad")));
        }}
      >
        <label className="flex flex-col gap-1">
          {t("quizIntro")}
          <textarea
            className="input"
            rows={2}
            maxLength={500}
            disabled={!editable}
            value={intro}
            onChange={(e) => setIntro(e.target.value)}
          />
        </label>
        {drafts.map((d, i) => (
          <fieldset key={i} className="grid gap-1">
            <input
              className="input"
              maxLength={300}
              aria-label={`${t("quizQuestion")} ${i + 1}`}
              placeholder={`${t("quizQuestion")} ${i + 1}`}
              disabled={!editable}
              value={d.text}
              onChange={(e) => set(i, { text: e.target.value })}
            />
            <textarea
              className="input"
              rows={3}
              aria-label={`${t("quizOptions")} ${i + 1}`}
              placeholder={t("quizOptionsHint")}
              disabled={!editable}
              value={d.options}
              onChange={(e) => set(i, { options: e.target.value })}
            />
          </fieldset>
        ))}
        <div className="flex items-center gap-2">
          {editable ? (
            <button type="submit" className="btn-primary" disabled={act.busy}>
              {t("quizSave")}
            </button>
          ) : null}
          {note ? <span>{note}</span> : null}
        </div>
      </form>
    </Card>
  );
}
