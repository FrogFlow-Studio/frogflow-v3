import { z } from "zod/v4";
import { checkSpec } from "../check";
import type { BotSpec, Issue } from "../spec";
import { extractJson } from "./json";
import { applyPatch } from "./patch";
import { CLARIFY_TASK, CONTINUE, EDIT_TASK, FIX_TASK, TESTS_TASK, WRITE_TASK } from "./prompts";
import { walkScenarios } from "./walk";
import { MAX_SCENARIOS, Scenario, runChecks, type ScenarioResult } from "./scenarios";

/**
 * Сборка и правка бота по шагам. Один шаг — один вызов модели, между шагами всё лежит в
 * черновике: функция живёт меньше двух минут, а сборка дольше, и закрытая вкладка её не теряет.
 * Здесь только правила: что спросить у модели (nextRequest) и что делать с ответом (accept).
 * Деньги и запись — в draft.server.
 */

/** Сколько раз модель исправляет ошибки, прежде чем мы честно скажем «не вышло». */
export const MAX_FIXES = 3;
export const MAX_QUESTIONS = 4;
/** На сколько кусков может разбиться длинный ответ. */
export const MAX_PIECES = 6;
export const PIECE_TOKENS = 5000;
/** Сколько правок можно отменить подряд. */
export const MAX_UNDO = 5;

export interface Answer {
  q: string;
  a: string;
}

/** Проверенный бот: описание и разговоры, которые он прошёл. */
export interface Built {
  spec: BotSpec;
  scenarios: Scenario[];
  /** Разговоры составлены обходом схемы (walk): после правки руками они составляются заново. */
  auto?: boolean;
}

type Task = "clarify" | "write" | "tests" | "edit" | "fix";

export interface Work {
  task: Task;
  /** Начало ответа, если модель не уместила его в один вызов. */
  text: string;
  pieces: number;
  fixes: number;
  /** Просьба владельца, если это правка готового бота. */
  instruction?: string;
  /** Описание, которое ещё не прошло проверку. */
  candidate?: unknown;
  scenarios?: Scenario[];
  /** Что исправить (fix) или почему прошлый ответ не годится. */
  problem?: string;
}

export type Phase =
  /** Ждёт ответов владельца на вопросы. */
  | "questions"
  /** Идёт работа: следующий вызов advance продолжит. */
  | "working"
  /** Бот собран и проверен. */
  | "ready"
  /** Собрать не вышло, готового бота нет. */
  | "failed";

export interface Draft {
  v: 1;
  /** Меняется при каждой новой сборке: ответ на прошлую к ней не приклеится. */
  id: string;
  /** Неизменное «сейчас» проверочных разговоров. */
  now: string;
  description: string;
  phase: Phase;
  questions: string[];
  answers: Answer[];
  work: Work | null;
  built: Built | null;
  results: ScenarioResult[];
  undo: Array<Built & { instruction: string; /** Когда начали править руками. */ at?: string }>;
  /** Почему последняя работа не удалась; готовый бот при этом прежний. */
  error: "refused" | "not_fixed" | "too_long" | null;
}

export interface ModelRequest {
  task: Task;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  effort: "low" | "medium";
}
export interface ModelReply {
  text: string;
  /** stop_reason модели. */
  stop?: string | undefined;
}

const work = (task: Task, over: Partial<Work> = {}): Work => ({
  task,
  text: "",
  pieces: 0,
  fixes: 0,
  ...over,
});

export function newDraft(id: string, now: Date, description: string): Draft {
  return {
    v: 1,
    id,
    now: now.toISOString(),
    description,
    phase: "working",
    questions: [],
    answers: [],
    work: work("clarify"),
    built: null,
    results: [],
    undo: [],
    error: null,
  };
}

/** Владелец ответил на вопросы (на какие-то мог не ответить) — начинаем сборку. */
export function answerQuestions(d: Draft, answers: string[]): Draft {
  if (d.phase !== "questions") return d;
  const given = d.questions.flatMap((q, i) =>
    answers[i]?.trim() ? [{ q, a: answers[i]!.trim() }] : [],
  );
  return { ...d, answers: given, phase: "working", work: work("write") };
}

export function startEdit(d: Draft, instruction: string): Draft {
  if (d.phase !== "ready" || !d.built) return d;
  return { ...d, phase: "working", error: null, work: work("edit", { instruction }) };
}

/** Отменить последнюю правку: прежнее описание вместе с его разговорами. */
export async function undoEdit(d: Draft): Promise<Draft> {
  // Правку уже вернули руками на экране: такая отмена ничего бы не изменила, берём предыдущую.
  const now = JSON.stringify(d.built?.spec);
  const past = [...d.undo];
  while (past.length && JSON.stringify(past.at(-1)!.spec) === now) past.pop();
  const last = past.pop();
  if (d.phase !== "ready") return d;
  if (!last) return d.undo.length ? { ...d, undo: past } : d;
  const { instruction: _, at: _at, ...built } = last;
  const { results } = await runChecks(built.spec, built.scenarios, d.now);
  return { ...d, built, results, undo: past, error: null };
}

/** Бросить текущую работу: правка исчезает, готовый бот остаётся, без него черновика нет. */
export function cancelWork(d: Draft): Draft | null {
  if (!d.built) return null;
  return { ...d, phase: "ready", work: null };
}

function asked(d: Draft): string {
  const qa = d.answers.map((x) => `- ${x.q}\n  ${x.a}`).join("\n");
  return `Описание от владельца:\n${d.description}${qa ? `\n\nОтветы владельца на вопросы:\n${qa}` : ""}`;
}

const json = (v: unknown) => JSON.stringify(v);

/** Что спросить у модели дальше; null — спрашивать нечего. */
export function nextRequest(d: Draft): ModelRequest | null {
  const w = d.work;
  if (d.phase !== "working" || !w) return null;
  const known = w.candidate ?? d.built?.spec;
  // Места шагов на карте модели ни к чему.
  const { map: _, ...spec } = (known ?? {}) as Partial<BotSpec>;
  const scenarios = w.scenarios ?? d.built?.scenarios ?? [];
  const wish = w.instruction ? `\n\nПросьба владельца: ${w.instruction}` : "";
  const bot = `\n\nОписание бота:\n${json(spec)}\n\nПроверочные разговоры:\n${json(scenarios)}`;
  const problem = w.problem ? `\n\nЧто не так:\n${w.problem}` : "";
  const content = {
    clarify: () => `${asked(d)}\n\n${CLARIFY_TASK}`,
    write: () => `${asked(d)}${problem}\n\n${WRITE_TASK}`,
    tests: () => `${asked(d)}\n\nОписание бота:\n${json(spec)}${problem}\n\n${TESTS_TASK}`,
    edit: () => `${asked(d)}${bot}${wish}\n\n${EDIT_TASK}`,
    fix: () => `${asked(d)}${bot}${wish}${problem}\n\n${FIX_TASK}`,
  }[w.task]();
  const messages: ModelRequest["messages"] = [{ role: "user", content }];
  if (w.text)
    messages.push({ role: "assistant", content: w.text }, { role: "user", content: CONTINUE });
  // Вопросы и продолжение оборванного ответа думать глубоко не требуют.
  return {
    task: w.task,
    messages,
    effort: w.task === "clarify" || w.pieces > 0 ? "low" : "medium",
  };
}

const issueText = (issues: Issue[]) => {
  const shown = issues.slice(0, 40).map((i) => `- ${i.path || "описание"}: ${i.message}`);
  const rest = issues.length - shown.length;
  return [...shown, ...(rest > 0 ? [`- и ещё ошибок: ${rest}`] : [])].join("\n");
};

const failText = (results: ScenarioResult[]) =>
  results
    .filter((r) => !r.ok)
    .map(
      (r) =>
        `Разговор «${r.name}», действие ${r.failure!.step}: ${r.failure!.reason}\n${r.transcript.join("\n")}`,
    )
    .join("\n\n");

/** Работа не удалась. Правка просто не применяется, готовый бот не меняется. */
function giveUp(d: Draft, error: NonNullable<Draft["error"]>): Draft {
  return { ...d, phase: d.built ? "ready" : "failed", work: null, error };
}

function retry(d: Draft, w: Work, over: Partial<Work>): Draft {
  if (w.fixes >= MAX_FIXES) return giveUp(d, "not_fixed");
  return { ...d, work: { ...w, text: "", pieces: 0, fixes: w.fixes + 1, ...over } };
}

/** Разбирает ответ модели и решает, что дальше. Ничего не пишет и никого не зовёт. */
export async function accept(d: Draft, reply: ModelReply): Promise<Draft> {
  const w = d.work;
  if (d.phase !== "working" || !w) return d;
  if (reply.stop === "refusal") return giveUp(d, "refused");
  const text = w.text + reply.text;
  if (reply.stop === "max_tokens") {
    if (w.pieces + 1 >= MAX_PIECES) return giveUp(d, "too_long");
    return { ...d, work: { ...w, text, pieces: w.pieces + 1 } };
  }
  const answer = extractJson(text);
  switch (w.task) {
    case "clarify": {
      const parsed = z.object({ questions: z.array(z.string()) }).safeParse(answer);
      // Не поняли ответ — собираем без вопросов: владельцу это ничего не стоит.
      const questions = parsed.success
        ? parsed.data.questions
            .map((q) => q.trim())
            .filter(Boolean)
            .slice(0, MAX_QUESTIONS)
        : [];
      return questions.length
        ? { ...d, questions, phase: "questions", work: null }
        : { ...d, work: work("write") };
    }
    case "write":
      if (answer === null) return retry(d, w, { problem: "Прошлый ответ не читался как JSON." });
      return review(d, w, answer, []);
    case "tests": {
      const got = parseScenarios(answer, []);
      if (got.problem || !got.scenarios.length)
        return retry(d, w, { problem: got.problem ?? "В прошлом ответе не было разговоров." });
      return review(d, w, w.candidate, got.scenarios);
    }
    case "edit":
    case "fix": {
      const base = (w.candidate ?? d.built?.spec) as BotSpec;
      const known = w.scenarios ?? d.built?.scenarios ?? [];
      const body = z.object({ patch: z.unknown() }).safeParse(answer);
      const next = body.success ? applyPatch(base, body.data.patch ?? {}) : null;
      if (!next) return retry(d, w, { problem: joinProblem(w, "Прошлый ответ был не того вида.") });
      const got = parseScenarios(answer, known);
      if (got.problem)
        return retry(d, w, {
          task: "fix",
          candidate: next,
          scenarios: known,
          problem: got.problem,
        });
      return review(d, w, next, got.scenarios);
    }
  }
}

const joinProblem = (w: Work, note: string) => (w.problem ? `${w.problem}\n\n${note}` : note);

/** Проверка описания и разговоров: дальше исправление, разговоры или готовый бот. */
async function review(d: Draft, w: Work, candidate: unknown, known: Scenario[]): Promise<Draft> {
  const checked = checkSpec(candidate);
  if (!checked.ok)
    return retry(d, w, {
      task: "fix",
      candidate,
      scenarios: known,
      problem: issueText(checked.issues),
    });
  const { spec } = checked;
  // Разговоры готового бота составлены по прежней схеме: их пишем заново, а новые от ИИ остаются.
  const auto = d.built?.auto ? new Set(d.built.scenarios.map((s) => s.name)) : null;
  const written = auto ? known.filter((s) => !auto.has(s.name)) : known;
  const scenarios = auto
    ? [...written, ...(await walkScenarios(spec, d.now))]
        .filter((s, i, all) => all.findIndex((x) => x.name === s.name) === i)
        .slice(0, MAX_SCENARIOS)
    : known;
  if (!scenarios.length)
    return {
      ...d,
      work: { ...w, task: "tests", text: "", pieces: 0, candidate: spec, scenarios, problem: "" },
    };
  const run = await runChecks(spec, scenarios, d.now);
  if (!run.ok)
    return retry(d, w, { task: "fix", candidate: spec, scenarios, problem: failText(run.results) });
  const undo =
    d.built && w.instruction
      ? [...d.undo, { ...d.built, instruction: w.instruction }].slice(-MAX_UNDO)
      : d.undo;
  return {
    ...d,
    phase: "ready",
    work: null,
    built: { spec, scenarios, ...(auto && !written.length ? { auto: true } : {}) },
    results: run.results,
    undo,
    error: null,
  };
}

/** Добавляет и заменяет разговоры по имени. problem — ответ не того вида или их слишком много. */
function parseScenarios(
  answer: unknown,
  known: Scenario[],
): { scenarios: Scenario[]; problem?: string } {
  const body = z
    .object({ scenarios: z.array(z.record(z.string(), z.unknown())).nullish() })
    .safeParse(answer);
  if (!body.success) return { scenarios: known, problem: "Раздел scenarios не список разговоров." };
  const out = new Map(known.map((s) => [s.name, s]));
  const bad: string[] = [];
  for (const raw of body.data.scenarios ?? []) {
    if (raw.steps === null) {
      out.delete(String(raw.name));
      continue;
    }
    const s = Scenario.safeParse(raw);
    if (s.success) out.set(s.data.name, s.data);
    else
      bad.push(
        `- Разговор «${String(raw.name)}» записан неверно: ${s.error.issues
          .slice(0, 3)
          .map((i) => `${i.path.join(".")} ${i.message}`)
          .join("; ")}`,
      );
  }
  if (out.size > MAX_SCENARIOS) bad.push(`- Разговоров больше ${MAX_SCENARIOS}, оставь главные.`);
  if (bad.length) return { scenarios: known, problem: bad.join("\n") };
  return { scenarios: [...out.values()] };
}
