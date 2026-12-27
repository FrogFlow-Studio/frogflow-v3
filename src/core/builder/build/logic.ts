import type { BotSpec, Condition, Step } from "../spec";
import { runFormula } from "../spec/formula";
import { MAX_CASES } from "../spec/schema";
import { FRIEND_LINK } from "../spec/validate";
import { freeId, home, prune } from "./edit";
import { caseVars, nextCondition, type ConditionChange } from "./settings";
import { starter, type StarterKey } from "./starter";

/**
 * Логика бота руками: ветки, доли, метки, счётчики, слова клиента, ссылки, напоминание о себе и
 * повтор. Чистые функции, как в settings.ts: старое описание не трогают, null — так нельзя.
 */
const put = (spec: BotSpec, id: string, step: Step): BotSpec => ({
  ...spec,
  steps: { ...spec.steps, [id]: step },
});
type Of<T extends Step["type"]> = Extract<Step, { type: T }>;
const stepOf = <T extends Step["type"]>(spec: BotSpec, id: string, type: T) => {
  const step = spec.steps[id];
  return step?.type === type ? (step as Of<T>) : null;
};
const swap = <T>(xs: T[], i: number, x: T): T[] => xs.map((y, n) => (n === i ? x : y));
const drop = <T>(xs: T[], i: number): T[] => xs.filter((_, n) => n !== i);

/* ─── Несколько веток ─────────────────────────────────────────────────────────────────── */

const isTime = (c: Condition) => c.var === "now";

/** Новая ветка со своим сообщением; условие берём похожее на прошлое. */
export function addCase(spec: BotSpec, id: string): BotSpec | null {
  const step = stepOf(spec, id, "choose");
  if (!step || step.cases.length >= MAX_CASES) return null;
  const last = step.cases.at(-1)!.if[0]!;
  const vars = caseVars(spec, id, last);
  const rule = nextCondition(vars, last, nextValue(vars, step, last));
  if (!rule) return null;
  const go = freeId(spec.steps, "step");
  const said = put(spec, go, {
    type: "message",
    text: starter(spec, "message"),
    next: step.else,
  });
  return put(said, id, { ...step, cases: [...step.cases, { mode: "all", if: [rule], go }] });
}

/** Для вопроса с вариантами следующая ветка берёт вариант, о котором ещё не спрашивали. */
function nextValue(
  vars: ReturnType<typeof caseVars>,
  step: Of<"choose">,
  last: Condition,
): ConditionChange {
  const options = vars.find((v) => v.name === last.var)?.options;
  const taken = step.cases.flatMap((c) => c.if.filter((x) => x.var === last.var));
  const free = options?.find((o) => !taken.some((x) => x.value === o.value));
  return free ? { value: free.value } : {};
}

export function removeCase(spec: BotSpec, id: string, i: number): BotSpec | null {
  const step = stepOf(spec, id, "choose");
  if (!step?.cases[i] || step.cases.length < 2) return null;
  return prune(put(spec, id, { ...step, cases: drop(step.cases, i) }), step.cases[i].go);
}

const setCase = (
  spec: BotSpec,
  id: string,
  i: number,
  fn: (c: Of<"choose">["cases"][number]) => Of<"choose">["cases"][number] | null,
): BotSpec | null => {
  const step = stepOf(spec, id, "choose");
  const next = step?.cases[i] && fn(step.cases[i]);
  return step && next ? put(spec, id, { ...step, cases: swap(step.cases, i, next) }) : null;
};

/** Ветки проверяются сверху вниз: порядок решает, куда пойдёт тот, кто подошёл двум. */
export function moveCase(spec: BotSpec, id: string, i: number, by: 1 | -1): BotSpec | null {
  const step = stepOf(spec, id, "choose");
  const [a, b] = [step?.cases[i], step?.cases[i + by]];
  if (!step || !a || !b) return null;
  return put(spec, id, { ...step, cases: swap(swap(step.cases, i, b), i + by, a) });
}

export const setCaseMode = (spec: BotSpec, id: string, i: number, mode: "all" | "any") =>
  setCase(spec, id, i, (c) => ({ ...c, mode }));

export const setRule = (
  spec: BotSpec,
  id: string,
  i: number,
  j: number,
  change: ConditionChange,
): BotSpec | null =>
  setCase(spec, id, i, (c) => {
    const rule = c.if[j];
    const next = rule && nextCondition(caseVars(spec, id, rule), rule, change);
    return next ? { ...c, if: swap(c.if, j, next) } : null;
  });

/** Ещё одно условие: у времени это конец промежутка, у остального первое, чего ещё нет. */
export const addRule = (spec: BotSpec, id: string, i: number): BotSpec | null =>
  setCase(spec, id, i, (c) => {
    if (c.if.length >= MAX_CASES) return null;
    const last = c.if.at(-1)!;
    if (isTime(last) && last.field === "clock" && last.op === "gte")
      return { ...c, if: [...c.if, { ...last, op: "lt", value: 1800 }] };
    const vars = caseVars(spec, id);
    const used = new Set(c.if.map((x) => (x.field ? `${x.var}.${x.field}` : x.var)));
    const fresh = vars.find((v) => !used.has(v.name)) ?? vars[0];
    const rule = fresh && nextCondition(vars, undefined, { var: fresh.name });
    return rule ? { ...c, if: [...c.if, rule] } : null;
  });

export const removeRule = (spec: BotSpec, id: string, i: number, j: number): BotSpec | null =>
  setCase(spec, id, i, (c) => (c.if.length > 1 && c.if[j] ? { ...c, if: drop(c.if, j) } : null));

/** «Да» и «нет» превращаются в список веток: условие остаётся, веток можно добавить. */
export function branchToCases(spec: BotSpec, id: string): BotSpec | null {
  const step = stepOf(spec, id, "branch");
  if (!step) return null;
  return put(spec, id, {
    type: "choose",
    cases: [{ mode: "all", if: [step.if], go: step.then }],
    else: step.else,
  });
}

/* ─── Случайная ветка ─────────────────────────────────────────────────────────────────── */

export function addOption(spec: BotSpec, id: string): BotSpec | null {
  const step = stepOf(spec, id, "random");
  if (!step || step.options.length >= MAX_CASES) return null;
  const go = freeId(spec.steps, "step");
  const to = home(spec, id);
  const said = put(to.spec, go, {
    type: "message",
    text: starter(spec, "message"),
    next: to.id,
  });
  const share = step.options.at(-1)!.share;
  return put(said, id, { ...step, options: [...step.options, { share, go }] });
}

export function removeOption(spec: BotSpec, id: string, i: number): BotSpec | null {
  const step = stepOf(spec, id, "random");
  if (!step?.options[i] || step.options.length < 3) return null;
  return prune(put(spec, id, { ...step, options: drop(step.options, i) }), step.options[i].go);
}

export function setShare(spec: BotSpec, id: string, i: number, share: number): BotSpec | null {
  const step = stepOf(spec, id, "random");
  if (!step?.options[i] || !Number.isInteger(share) || share < 1 || share > 100) return null;
  return put(spec, id, {
    ...step,
    options: swap(step.options, i, { ...step.options[i], share }),
  });
}

/** Доля ветки в процентах: владелец пишет любые числа, а видит, сколько клиентов туда пойдёт. */
export function percents(shares: number[]): number[] {
  const all = shares.reduce((a, b) => a + b, 0);
  return shares.map((x) => Math.round((x / all) * 100));
}

/* ─── Метки и счётчики ────────────────────────────────────────────────────────────────── */

export type Named = "tags" | "counters";
const PREFIX: Record<Named, string> = { tags: "tag", counters: "count" };
const REF: Record<Named, "tags" | "calc"> = { tags: "tags", counters: "calc" };
/** Больше владелец не удержит в голове, а описание бота не должно расти без конца. */
export const MAX_NAMES = 50;

export function addName(
  spec: BotSpec,
  kind: Named,
  raw: string,
): { spec: BotSpec; key: string } | null {
  const name = raw.trim();
  const list = spec[kind] ?? {};
  if (!name || name.length > 40 || Object.keys(list).length >= MAX_NAMES) return null;
  if (Object.values(list).some((x) => x.toLowerCase() === name.toLowerCase())) return null;
  const key = freeId(list, PREFIX[kind]);
  return { key, spec: { ...spec, [kind]: { ...list, [key]: name } } };
}

export function rename(spec: BotSpec, kind: Named, key: string, raw: string): BotSpec | null {
  const name = raw.trim();
  const list = spec[kind] ?? {};
  if (!Object.hasOwn(list, key) || !name || name.length > 40) return null;
  if (Object.entries(list).some(([k, x]) => k !== key && x.toLowerCase() === name.toLowerCase()))
    return null;
  return { ...spec, [kind]: { ...list, [key]: name } };
}

/** Шаги, где метка или счётчик работают: ставят, считают, спрашивают в условии или тексте. */
export function nameUsers(spec: BotSpec, kind: Named, key: string): string[] {
  const part = REF[kind];
  const asks = (c: Condition | undefined) => c?.var === part && c.field === key;
  return Object.entries(spec.steps).flatMap(([id, s]) => {
    const used =
      s.type === "tag"
        ? kind === "tags" && [...(s.add ?? []), ...(s.remove ?? [])].includes(key)
        : s.type === "calc" && kind === "counters" && s.set === key
          ? true
          : s.type === "branch"
            ? asks(s.if)
            : s.type === "choose"
              ? s.cases.some((c) => c.if.some(asks))
              : s.type === "message" && !!s.buttons?.some((b) => asks(b.when));
    return used || new RegExp(`\\{${part}\\.${key}[|}]`).test(JSON.stringify(s)) ? [id] : [];
  });
}

/** null — метка или счётчик ещё нужны боту. */
export function removeName(spec: BotSpec, kind: Named, key: string): BotSpec | null {
  if (nameUsers(spec, kind, key).length) return null;
  if (kind === "tags" && Object.values(spec.links ?? {}).some((l) => l.tag === key)) return null;
  const { [key]: _, ...left } = spec[kind] ?? {};
  const { [kind]: __, ...bare } = spec;
  return Object.keys(left).length ? { ...bare, [kind]: left } : bare;
}

/** Что делает шаг с меткой: поставить, снять, не трогать. */
export function setTag(
  spec: BotSpec,
  id: string,
  key: string,
  to: "add" | "remove" | null,
): BotSpec | null {
  const step = stepOf(spec, id, "tag");
  if (!step || !Object.hasOwn(spec.tags ?? {}, key)) return null;
  const without = (xs: string[] | undefined) => (xs ?? []).filter((x) => x !== key);
  const add = [...without(step.add), ...(to === "add" ? [key] : [])];
  const remove = [...without(step.remove), ...(to === "remove" ? [key] : [])];
  if (add.length > 20 || remove.length > 20) return null;
  return put(spec, id, {
    type: "tag",
    ...(add.length ? { add } : {}),
    ...(remove.length ? { remove } : {}),
    next: step.next,
  });
}

/** Простой счёт словами: прибавить, отнять, поставить число или ответ. Остальное — формула. */
export interface Sum {
  how: "plus" | "minus" | "is" | "formula";
  /** Число или {ссылка}; у формулы — вся она. */
  by: string;
}

export function readSum(step: Step | undefined): Sum | null {
  if (step?.type !== "calc") return null;
  const one = String.raw`(\d+(?:[.,]\d+)?|\{[^{}]+\})`;
  const m = new RegExp(`^\\{calc\\.${step.set}\\} ([+-]) ${one}$`).exec(step.expr);
  if (m) return { how: m[1] === "+" ? "plus" : "minus", by: m[2]! };
  if (new RegExp(`^${one}$`).test(step.expr)) return { how: "is", by: step.expr };
  return { how: "formula", by: step.expr };
}

export function setSum(spec: BotSpec, id: string, change: Partial<Sum> & { set?: string }) {
  const step = stepOf(spec, id, "calc");
  const now = readSum(step ?? undefined);
  if (!step || !now) return null;
  const set = change.set ?? step.set;
  if (!Object.hasOwn(spec.counters ?? {}, set)) return null;
  const how = change.how ?? now.how;
  let by = (change.by ?? now.by).trim();
  // Формулу простым действием не выразить, и наоборот: начинаем с понятного.
  if (change.how && change.how !== now.how) {
    // В скобках, чтобы «прибавить» не узнало само себя и формула осталась формулой.
    if (how === "formula") by = `(${step.expr})`;
    else if (now.how === "formula") by = "1";
  }
  const own = `{calc.${set}}`;
  const expr = how === "plus" ? `${own} + ${by}` : how === "minus" ? `${own} - ${by}` : by;
  if (!expr || expr.length > 300 || runFormula(expr, {}) === null) return null;
  return put(spec, id, { ...step, set, expr });
}

/* ─── Клиент замолчал и повтор ────────────────────────────────────────────────────────── */

const canNudge = (step: Step | undefined): step is Of<"ask"> =>
  !!step &&
  (["ask", "review", "form", "poll", "pick", "cards", "block"].includes(step.type) ||
    (step.type === "message" && !!step.buttons?.length && !step.next));

/** Можно ли здесь ждать молчащего клиента: только на шаге, который ждёт ответа. */
export const waitsForClient = (spec: BotSpec, id: string): boolean => canNudge(spec.steps[id]);

/** Срок в минутах; null — не напоминать. Первый раз заводим шаг с текстом напоминания. */
export function setNudge(spec: BotSpec, id: string, minutes: number | null): BotSpec | null {
  const step = spec.steps[id];
  if (!canNudge(step)) return null;
  if (minutes === null) {
    const { nudge, ...bare } = step;
    return nudge ? prune(put(spec, id, bare), nudge.run) : spec;
  }
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 43_200) return null;
  if (step.nudge) return put(spec, id, { ...step, nudge: { ...step.nudge, minutes } });
  const said = answerStep(spec, null, "stillHere")!;
  return put(said.spec, id, { ...step, nudge: { minutes, run: said.id } });
}

export type Repeat = NonNullable<Of<"schedule">["repeat"]>;
export interface RepeatChange {
  time?: string | null;
  weekday?: number;
  repeat?: Repeat | null;
  times?: number | null;
}

export function setRepeat(spec: BotSpec, id: string, c: RepeatChange): BotSpec | null {
  const step = stepOf(spec, id, "schedule");
  if (!step) return null;
  const repeat = c.repeat === undefined ? step.repeat : (c.repeat ?? undefined);
  // Повтор без часа пришёл бы клиенту ночью: час есть всегда.
  const time = (c.time === undefined ? step.time : (c.time ?? undefined)) ?? (repeat && "10:00");
  const times = c.times === undefined ? step.times : (c.times ?? undefined);
  const weekday = c.weekday ?? step.weekday ?? 1;
  if (time !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  if (times !== undefined && (!Number.isInteger(times) || times < 1 || times > 365)) return null;
  if (weekday < 1 || weekday > 7) return null;
  const { time: _t, weekday: _w, repeat: _r, times: _n, ...bare } = step;
  // Повтор считает от ближайшего часа; без повтора «сейчас» остаётся без срока, даём сутки.
  if (step.at === "now" && !step.repeat !== !repeat) bare.offsetMinutes = repeat ? 0 : 1440;
  return put(spec, id, {
    ...bare,
    ...(time ? { time } : {}),
    ...(repeat === "week" ? { weekday } : {}),
    ...(repeat ? { repeat } : {}),
    ...(repeat && times ? { times } : {}),
  });
}

/* ─── Слова клиента и «не понял» ──────────────────────────────────────────────────────── */

const MAX_WORDS = 50;

/** «цена, сколько стоит» — фразы через запятую или с новой строки. */
export const splitPhrases = (raw: string): string[] => [
  ...new Set(
    raw
      .split(/[,\n;]/)
      .map((x) => x.trim())
      .filter(Boolean),
  ),
];
export const goodPhrases = (any: string[]) =>
  any.length > 0 && any.length <= 20 && any.every((x) => x.length <= 60);

/** Ответ на слова. to: null — завести новое сообщение с ответом. */
export function addWords(
  spec: BotSpec,
  raw: string,
  to: string | null,
): { spec: BotSpec; go: string } | null {
  const any = splitPhrases(raw);
  if (!goodPhrases(any) || (spec.words?.length ?? 0) >= MAX_WORDS) return null;
  const at = answerStep(spec, to, "message");
  if (!at) return null;
  return {
    go: at.id,
    spec: { ...at.spec, words: [...(at.spec.words ?? []), { any, go: at.id }] },
  };
}

/** Готовый шаг или новое сообщение, после которого клиент остаётся там же, где был. */
export function answerStep(spec: BotSpec, to: string | null, text: StarterKey) {
  if (to !== null) return Object.hasOwn(spec.steps, to) ? { spec, id: to } : null;
  const id = freeId(spec.steps, "step");
  const said = put(spec, id, { type: "end" });
  const next =
    Object.entries(spec.steps).find(([, s]) => s.type === "end" && !s.text)?.[0] ??
    freeId(said.steps, "step");
  return {
    id,
    spec: put(put(spec, id, { type: "message", text: starter(spec, text), next }), next, {
      type: "end",
    }),
  };
}

export function setWords(
  spec: BotSpec,
  i: number,
  change: { phrases?: string; go?: string },
): BotSpec | null {
  const now = spec.words?.[i];
  if (!now) return null;
  const any = change.phrases === undefined ? now.any : splitPhrases(change.phrases);
  const go = change.go ?? now.go;
  if (!goodPhrases(any) || !Object.hasOwn(spec.steps, go)) return null;
  const next = { ...spec, words: swap(spec.words!, i, { any, go }) };
  return go === now.go ? next : prune(next, now.go);
}

export function removeWords(spec: BotSpec, i: number): BotSpec | null {
  const now = spec.words?.[i];
  if (!now) return null;
  const { words, ...bare } = spec;
  const left = drop(words!, i);
  return prune(left.length ? { ...bare, words: left } : bare, now.go);
}

/** Свой ответ, когда бот не понял. on: true — завести новый, строка — готовый шаг, null — убрать. */
export function setFallback(spec: BotSpec, on: string | true | null): BotSpec | null {
  const { fallback, ...bare } = spec;
  const tidy = (next: BotSpec) =>
    fallback && fallback !== next.fallback ? prune(next, fallback) : next;
  if (on === null) return tidy(bare);
  const at = answerStep(spec, on === true ? null : on, "notUnderstood");
  return at && tidy({ ...at.spec, fallback: at.id });
}

/* ─── Разный старт по ссылке ──────────────────────────────────────────────────────────── */

const MAX_LINKS = 100;
/** Эти ссылки бот понимает сам: добавление в группу и приглашение друга. */
const OWN_LINKS = /^(g|start)$/;
const goodCode = (code: string) =>
  /^[A-Za-z0-9_-]{1,64}$/.test(code) && !FRIEND_LINK.test(code) && !OWN_LINKS.test(code);

export function putLink(
  spec: BotSpec,
  was: string | null,
  link: { code: string; go: string; tag?: string | null },
): BotSpec | null {
  const code = link.code.trim();
  const list = Object.entries(spec.links ?? {});
  if (!goodCode(code) || !Object.hasOwn(spec.steps, link.go)) return null;
  if (link.tag && !Object.hasOwn(spec.tags ?? {}, link.tag)) return null;
  if (list.some(([k]) => k === code && k !== was)) return null;
  const next = [code, { go: link.go, ...(link.tag ? { tag: link.tag } : {}) }] as const;
  if (was === null && list.length >= MAX_LINKS) return null;
  const rows = was === null ? [...list, next] : list.map((x) => (x[0] === was ? next : x));
  return { ...spec, links: Object.fromEntries(rows) };
}

/** Новая ссылка: ведёт в начало, пока владелец не выбрал другой шаг. */
export const addLink = (spec: BotSpec, code: string): BotSpec | null =>
  putLink(spec, null, { code, go: spec.start });

export function removeLink(spec: BotSpec, code: string): BotSpec | null {
  const { links, ...bare } = spec;
  const { [code]: gone, ...left } = links ?? {};
  if (!gone) return null;
  return prune(Object.keys(left).length ? { ...bare, links: left } : bare, gone.go);
}

/** Включить или выключить помощь ИИ в разговоре. */
export function setAiHelp(spec: BotSpec, key: "understand" | "hear", on: boolean): BotSpec {
  const { ai, ...bare } = spec;
  const { [key]: _, ...rest } = ai ?? {};
  const next = on ? { ...rest, [key]: true } : rest;
  return Object.keys(next).length ? { ...bare, ai: next } : bare;
}
