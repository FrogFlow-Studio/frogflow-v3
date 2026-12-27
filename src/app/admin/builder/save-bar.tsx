import { useEffect } from "react";
import type { BotSpec } from "@/core/builder/spec";
import type { AdminKey } from "@/app/i18n/admin";
import { issueText, stepTitle } from "./labels";
import type { Screen } from "./shared";
import type { useDraft } from "./use-draft";

/** Разделы бота, где ошибку не показать на шаге. */
const PARTS: Record<string, AdminKey> = {
  menu: "builder.menu",
  words: "builder.words",
  fallback: "builder.fallback",
  links: "builder.startLinks",
  events: "builder.events",
  join: "builder.join",
  group: "builder.group",
  ai: "builder.aiHelp",
};

/** Полоса над схемой: отменить, вернуть и что сейчас с сохранением. */
export function SaveBar({
  s,
  spec,
  d,
  undo,
  busy,
  problem,
  onStep,
}: {
  s: Screen;
  spec: BotSpec;
  d: ReturnType<typeof useDraft>;
  /** Отмена на экране, а когда она кончилась — прежняя правка с сервера. */
  undo: (() => void) | null;
  busy: boolean;
  /** Почему последнее действие не вышло. */
  problem: string | null;
  onStep: (id: string) => void;
}) {
  const { redo } = d;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.code !== "KeyZ") return;
      // В поле ввода клавиши отменяют набор текста, как везде.
      if ((e.target as HTMLElement).closest("input, textarea, select")) return;
      const run = e.shiftKey ? redo : undo;
      if (!run) return;
      e.preventDefault();
      run();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo]);
  return (
    <div className="sticky top-0 z-10 space-y-2 rounded-lg border border-line bg-surface px-3 py-2 shadow-sm">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn-secondary text-sm"
          disabled={!undo || busy}
          onClick={() => undo?.()}
        >
          {s.t("builder.undoStep")}
        </button>
        <button
          type="button"
          className="btn-secondary text-sm"
          disabled={!redo || busy}
          onClick={() => redo?.()}
        >
          {s.t("builder.redoStep")}
        </button>
        <span
          role="status"
          className={`ml-auto text-sm ${d.state === "invalid" || d.state === "offline" ? "text-danger" : "text-muted"}`}
        >
          {s.t(`builder.save.${d.state}` as AdminKey)}
        </span>
        {d.state === "offline" && (
          <button type="button" className="btn-ghost text-sm" onClick={d.saveNow}>
            {s.t("builder.save.retry")}
          </button>
        )}
      </div>
      {problem && <p className="text-sm text-danger">{problem}</p>}
      {d.lost && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="min-w-0 flex-1">{s.t("builder.lostEdits")}</span>
          <button type="button" className="btn-secondary" onClick={() => d.takeLost(true)}>
            {s.t("builder.lostEditsBack")}
          </button>
          <button type="button" className="btn-ghost" onClick={() => d.takeLost(false)}>
            {s.t("builder.lostEditsDrop")}
          </button>
        </div>
      )}
      {d.state === "invalid" && (
        <ul className="list-disc pl-5 text-sm text-danger">
          {unique(d.issues).map(({ code, path }) => {
            const [part, id] = path.split(".");
            const step = part === "steps" && id && spec.steps[id] ? id : null;
            const where = s.t("builder.issue", {
              path: step
                ? stepTitle(s.t, spec, step, s.locale)
                : PARTS[part!]
                  ? s.t(PARTS[part!]!)
                  : path,
            });
            return (
              <li key={`${code}:${path}`}>
                {step ? (
                  <button
                    type="button"
                    className="text-left underline"
                    onClick={() => onStep(step)}
                  >
                    {where}
                  </button>
                ) : (
                  where
                )}
                : {issueText(s.t, code)}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Одна ошибка на шаге — одна строка, сколько бы языков и полей она ни задела. */
function unique(issues: Array<{ code: string; path: string }>) {
  const seen = new Set<string>();
  return issues
    .filter(({ code, path }) => {
      const key = `${code}:${path.split(".").slice(0, 2).join(".")}`;
      return seen.has(key) ? false : seen.add(key);
    })
    .slice(0, 5);
}
