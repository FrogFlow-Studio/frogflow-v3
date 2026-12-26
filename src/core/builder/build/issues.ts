import { checkSpec } from "../check";
import type { Issue } from "../spec";

/** Не мешает работать дальше: шаг, до которого пока нельзя дойти. Запуск такое не пропустит. */
const SOFT: ReadonlySet<Issue["code"]> = new Set(["unreachable_step"]);

/** Ошибки, с которыми бота нельзя даже сохранить. */
export const hardIssues = (spec: unknown): Issue[] => {
  const r = checkSpec(spec);
  return r.ok ? [] : r.issues.filter((i) => !SOFT.has(i.code));
};

/** Ошибки по шагам: одна и та же на разных языках шага — одна. */
export function issuesByStep(issues: Array<Pick<Issue, "code" | "path">>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const { code, path } of issues) {
    const id = /^steps\.([^.]+)/.exec(path)?.[1];
    if (!id) continue;
    const was = out.get(id) ?? [];
    if (!was.includes(code)) out.set(id, [...was, code]);
  }
  return out;
}
