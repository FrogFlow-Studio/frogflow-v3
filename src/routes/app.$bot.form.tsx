import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { z } from "zod";
import { formLayoutFn } from "@/app/builder-apps/form.functions";
import type { FormQuestion } from "@/app/builder-apps/form.server";
import { appsT, type AppsKey } from "@/app/builder-apps/i18n";
import { issueText } from "@/core/builder/engine/questions";
import type { Lang } from "@/core/builder/spec";
import { checkPage, type AskStep } from "@/core/builder/spec/answers";

/**
 * Анкета «Своего бота» одной страницей внутри чата. Ответы проверяются теми же правилами, что и
 * в чате, и уходят боту (Telegram.WebApp.sendData). Бот проверит их ещё раз: странице он не верит.
 */
export const Route = createFileRoute("/app/$bot/form")({
  validateSearch: z.object({ lang: z.string().max(5).optional().catch(undefined) }),
  head: () => ({
    meta: [{ title: "Form" }, { name: "robots", content: "noindex" }],
    scripts: [{ src: "https://telegram.org/js/telegram-web-app.js" }],
  }),
  component: FormPage,
});

type WebApp = { initData: string; ready(): void; expand(): void; sendData(data: string): void };
const webApp = () => (globalThis as { Telegram?: { WebApp?: WebApp } }).Telegram?.WebApp ?? null;

/** Больше Telegram от страницы не принимает, в байтах. */
const DATA_MAX = 4096;

type Answer = string | string[];
type T = ReturnType<typeof appsT>;
const isEmpty = (a: Answer | undefined) => !a || a.length === 0 || a === " ";

function FormPage() {
  const { bot } = Route.useParams();
  const { lang } = Route.useSearch();
  const t = appsT(lang);
  const [form, setForm] = useState<{ today: string; lang: Lang; questions: FormQuestion[] }>();
  const [said, setSaid] = useState<Record<string, Answer>>({});
  const [wrong, setWrong] = useState<Record<string, string>>({});
  const [note, setNote] = useState<AppsKey | null>(null);
  const [problem, setProblem] = useState<AppsKey | null>(null);

  useEffect(() => {
    const app = webApp();
    if (!app?.initData) return void setProblem("outside");
    app.ready();
    app.expand();
    void formLayoutFn({ data: { bot, initData: app.initData } })
      .then((r) => {
        if (!r.ok) return setProblem(r.reason === "busy" ? "busy" : "formOff");
        if (!r.questions.length) return setProblem("formNone");
        setForm(r);
      })
      .catch(() => setProblem("formFailed"));
  }, [bot]);

  if (problem)
    return <main className="mx-auto max-w-md p-6 text-center text-sm">{t(problem)}</main>;
  if (!form) return <main className="p-6" aria-busy="true" />;

  const send = () => {
    const bad: Record<string, string> = {};
    const answers: Record<string, Answer> = {};
    for (const q of form.questions) {
      const a = said[q.id];
      if (isEmpty(a) && q.step.skip) continue;
      const r = checkPage(q.step as AskStep, a ?? "", form.today);
      if (r.ok) answers[q.id] = a!;
      else bad[q.id] = q.error ?? issueText(r.issue, form.lang, r.n);
    }
    setWrong(bad);
    const first = Object.keys(bad)[0];
    if (first) {
      setNote("formFix");
      document.getElementById(`q-${first}`)?.scrollIntoView({ block: "center" });
      return;
    }
    const data = JSON.stringify({ answers });
    if (new TextEncoder().encode(data).length > DATA_MAX) return setNote("formLong");
    setNote(null);
    webApp()?.sendData(data);
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-5 p-4">
      <h1 className="text-lg font-semibold">{t("formTitle")}</h1>
      {form.questions.map((q) => (
        <Question
          key={q.id}
          q={q}
          t={t}
          value={said[q.id]}
          wrong={wrong[q.id]}
          onChange={(v) => {
            setSaid((all) => ({ ...all, [q.id]: v }));
            setWrong(({ [q.id]: _, ...rest }) => rest);
          }}
        />
      ))}
      <div className="mt-auto space-y-2">
        {note ? (
          <p role="alert" className="text-sm text-danger">
            {t(note)}
          </p>
        ) : null}
        <button type="button" className="btn-primary h-12 w-full text-base" onClick={send}>
          {t("formSend")}
        </button>
      </div>
    </main>
  );
}

function Question({
  q,
  t,
  value,
  wrong,
  onChange,
}: {
  q: FormQuestion;
  t: T;
  value: Answer | undefined;
  wrong: string | undefined;
  onChange: (v: Answer) => void;
}) {
  const text = typeof value === "string" ? value : "";
  const picked = Array.isArray(value) ? value : [];
  const { input, check, scale } = q.step;
  const option = (on: boolean) =>
    `flex min-h-11 items-center gap-3 rounded-md border px-3 py-2 text-sm ${on ? "border-accent bg-accent/10" : "border-line"}`;
  const field = () => {
    switch (input) {
      case "choice":
        return q.choices.map((c) => (
          <label key={c.value} className={option(text === c.value)}>
            <input
              type="radio"
              name={q.id}
              checked={text === c.value}
              onChange={() => onChange(c.value)}
            />
            {c.text}
          </label>
        ));
      case "many":
        return q.choices.map((c) => {
          const on = picked.includes(c.value);
          return (
            <label key={c.value} className={option(on)}>
              <input
                type="checkbox"
                checked={on}
                onChange={() =>
                  onChange(on ? picked.filter((x) => x !== c.value) : [...picked, c.value])
                }
              />
              {c.text}
            </label>
          );
        });
      case "rating":
        return (
          <div className="grid grid-cols-5 gap-1.5">
            {Array.from({ length: scale ?? 5 }, (_, i) => String(i + 1)).map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={text === n}
                className={`h-11 rounded-md text-sm ${text === n ? "bg-accent font-semibold text-white" : "border border-line"}`}
                onClick={() => onChange(n)}
              >
                {n}
              </button>
            ))}
          </div>
        );
      case "period": {
        const [from = "", to = ""] = text.split(" ");
        return (
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["formFrom", from, (v: string) => `${v} ${to}`],
                ["formTo", to, (v: string) => `${from} ${v}`],
              ] as const
            ).map(([key, now, put]) => (
              <label key={key} className="block text-xs text-muted">
                {t(key)}
                <input
                  type="date"
                  className="input h-11 text-base"
                  value={now}
                  onChange={(e) => onChange(put(e.target.value))}
                />
              </label>
            ))}
          </div>
        );
      }
      case "text":
        if (!check?.like)
          return (
            <textarea
              className="input min-h-20 text-base"
              aria-label={q.text}
              value={text}
              onChange={(e) => onChange(e.target.value)}
            />
          );
        break;
      default:
    }
    return (
      <input
        className="input h-11 text-base"
        aria-label={q.text}
        type={
          ({ date: "date", time: "time", email: "email", phone: "tel" } as Record<string, string>)[
            input
          ] ?? "text"
        }
        inputMode={input === "number" ? "decimal" : input === "iin" ? "numeric" : undefined}
        placeholder={check?.like}
        value={text}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  };
  return (
    <fieldset id={`q-${q.id}`} className="space-y-2" aria-invalid={wrong ? true : undefined}>
      <legend className="mb-2 whitespace-pre-line text-sm font-medium">{q.text}</legend>
      {field()}
      {wrong ? <p className="text-sm text-danger">{wrong}</p> : null}
      {q.step.skip && !wrong ? <p className="text-xs text-muted">{t("formOptional")}</p> : null}
    </fieldset>
  );
}
