import { dropOrphans } from "./notes";
import { checkSpec } from "../check";
import type { BotSpec, Issue, LocalText } from "../spec";
import { MAX_UNDO, type Built, type Draft } from "./machine";
import { applyPatch } from "./patch";
import { MAX_SCENARIOS, runChecks, runScenario, type Scenario } from "./scenarios";
import { walkScenarios } from "./walk";

/**
 * Правка бота руками. Описание проверяется тем же checkSpec, а разговоры — тем же движком, что
 * и после ИИ. Упавший разговор правку не отменяет: запустить такого бота нельзя, пока владелец
 * не вернёт как было или не составит проверки заново.
 */

/** Не мешает работать дальше: шаг, до которого пока нельзя дойти. Запуск такое не пропустит. */
const SOFT: ReadonlySet<Issue["code"]> = new Set(["unreachable_step"]);

export type ManualResult = { ok: true; draft: Draft } | { ok: false; issues: Issue[] };

/** Ошибки, с которыми бота нельзя даже сохранить. */
export const hardIssues = (spec: unknown): Issue[] => {
  const r = checkSpec(spec);
  return r.ok ? [] : r.issues.filter((i) => !SOFT.has(i.code));
};

/** Правки руками подряд отменяются вместе: экран сохраняет их сам, по нескольку раз в минуту. */
export const MANUAL_MS = 10 * 60_000;

export async function manualEdit(
  d: Draft,
  patch: unknown,
  at: Date = new Date(),
): Promise<ManualResult> {
  if (d.phase !== "ready" || !d.built) return { ok: true, draft: d };
  const next = applyPatch(d.built.spec, patch);
  if (!next)
    return { ok: false, issues: [{ code: "schema", path: "", message: "Правка не того вида" }] };
  const issues = hardIssues(next);
  if (issues.length) return { ok: false, issues };
  if (JSON.stringify(next) === JSON.stringify(d.built.spec)) return { ok: true, draft: d };
  const spec = dropOrphans(next as unknown as BotSpec);
  const scenarios = d.built.auto
    ? await walkScenarios(spec, d.now)
    : await repairAll(d.built, spec, d.now);
  const { results } = await runChecks(spec, scenarios, d.now);
  const last = d.undo.at(-1);
  const series =
    last?.instruction === "" && last.at && at.getTime() - Date.parse(last.at) < MANUAL_MS;
  return {
    ok: true,
    draft: {
      ...d,
      built: { ...d.built, spec, scenarios },
      results,
      undo: series
        ? d.undo
        : [...d.undo, { ...d.built, instruction: "", at: at.toISOString() }].slice(-MAX_UNDO),
      error: null,
    },
  };
}

/** Проверки, которые больше не подходят к схеме, заменяет обходом самой схемы. */
export async function rebuildChecks(d: Draft): Promise<Draft> {
  if (d.phase !== "ready" || !d.built) return d;
  const { spec } = d.built;
  const kept: Scenario[] = [];
  if (!d.built.auto)
    for (const sc of d.built.scenarios) if ((await runScenario(spec, sc, d.now)).ok) kept.push(sc);
  const names = new Set(kept.map((s) => s.name));
  const fresh = (await walkScenarios(spec, d.now)).filter((s) => !names.has(s.name));
  const scenarios = [...kept, ...fresh].slice(0, MAX_SCENARIOS);
  const { results } = await runChecks(spec, scenarios, d.now);
  return { ...d, built: { ...d.built, scenarios }, results, error: null };
}

/** Что клиент видел раньше и что видит теперь: тексты шагов, кнопок и строк таблиц. */
function renames(before: BotSpec, after: BotSpec): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  const add = (a: unknown, b: unknown) => {
    if (a !== undefined && b !== undefined && a !== null && b !== null && a !== b)
      out.push([String(a), String(b)]);
  };
  const local = (a?: LocalText, b?: LocalText) => {
    for (const lang of before.bot.languages) add(a?.[lang], b?.[lang]);
  };
  for (const [id, a] of Object.entries(before.steps)) {
    const b = after.steps[id];
    if (!b || a.type !== b.type) continue;
    if ("text" in a && "text" in b) local(a.text, b.text);
    const items = (s: typeof a): Array<{ text: LocalText }> =>
      s.type === "message"
        ? (s.buttons ?? [])
        : s.type === "ask"
          ? (s.choices ?? [])
          : s.type === "poll"
            ? s.options
            : [];
    const [x, y] = [items(a), items(b)];
    // Вариант убрали или добавили: по месту их уже не сопоставить.
    if (x.length === y.length) x.forEach((o, i) => local(o.text, y[i]!.text));
  }
  const [m, n] = [before.menu, after.menu];
  if (m && n) {
    local(m.text, n.text);
    if (m.buttons.length === n.buttons.length)
      m.buttons.forEach((b, i) => local(b.text, n.buttons[i]!.text));
  }
  for (const [id, a] of Object.entries(before.tables)) {
    const [x, y] = [a.rows ?? [], after.tables[id]?.rows ?? []];
    if (x.length === y.length)
      x.forEach((r, i) => Object.keys(r).forEach((k) => add(r[k], y[i]![k])));
  }
  return out;
}

/** Самый длинный кусок текста без переменных: его и ждём в ответе. */
const literal = (text: string) =>
  text
    .split(/\{[^}]*\}|\n/)
    .map((s) => s.trim())
    .sort((a, b) => b.length - a.length)[0]!
    .slice(0, 300);

async function repairAll(built: Built, spec: BotSpec, now: string): Promise<Scenario[]> {
  const map = renames(built.spec, spec);
  const out: Scenario[] = [];
  for (const sc of built.scenarios) out.push(await repair(spec, sc, map, now));
  return out;
}

/** Разговор, упавший на переименованной кнопке или тексте, получает новое название в этом месте. */
async function repair(
  spec: BotSpec,
  sc: Scenario,
  map: Array<[string, string]>,
  now: string,
): Promise<Scenario> {
  let cur = sc;
  // На каждом действии может смениться и нажатие, и оба ожидания.
  for (let n = 0; n < sc.steps.length * 3; n++) {
    const r = await runScenario(spec, cur, now);
    if (r.ok) return cur;
    const i = r.failure!.step - 1;
    const step = cur.steps[i]!;
    const fixed = { ...step };
    if ("value" in fixed && r.failure!.reason.includes(`«${fixed.value}»`)) {
      const to = map.find(([from]) => from === (step as { value: string }).value)?.[1];
      if (to) fixed.value = to;
    }
    for (const key of ["expect", "expect_owner"] as const) {
      const want = fixed[key];
      if (!want || !r.failure!.reason.includes(`«${want}»`)) continue;
      const to = map.find(([from]) => from.toLowerCase().includes(want.toLowerCase()))?.[1];
      const part = to && literal(to);
      if (part) fixed[key] = part;
    }
    if (JSON.stringify(fixed) === JSON.stringify(step)) return sc;
    cur = { ...cur, steps: cur.steps.map((s, k) => (k === i ? fixed : s)) };
  }
  return sc;
}
