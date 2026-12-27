import type { BotSpec, Step } from "../spec";
import { stepLinks } from "./edit";
import { bareSpec } from "./notes";

/** Чем одно описание бота отличается от другого: для экрана «что изменилось с прошлой версии». */
export type StepChange = "kind" | "text" | "buttons" | "links" | "settings";
export type PartChange =
  | "bot"
  | "start"
  | "commands"
  | "menu"
  | "payments"
  | "tags"
  | "counters"
  | "words"
  | "fallback"
  | "links"
  | "events"
  | "join"
  | "group"
  | "ai";

export interface SpecDiff {
  added: string[];
  removed: string[];
  changed: Array<{ id: string; what: StepChange[] }>;
  tables: { added: string[]; removed: string[]; changed: string[] };
  parts: PartChange[];
}

const same = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

/** База данных порядок ключей не хранит: сравниваем без него. */
function sorted(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sorted);
  if (typeof v !== "object" || v === null) return v;
  return Object.fromEntries(
    Object.entries(v)
      .filter(([, x]) => x !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, x]) => [k, sorted(x)]),
  );
}

function changes(a: Step, b: Step): StepChange[] {
  if (a.type !== b.type) return ["kind"];
  const out: StepChange[] = [];
  const get = (s: Step, k: string) => (s as unknown as Record<string, unknown>)[k];
  if (!same(get(a, "text"), get(b, "text"))) out.push("text");
  const looks = (s: Step) =>
    s.type === "message" ? (s.buttons ?? []).map(({ go: _, ...rest }) => rest) : [];
  if (!same(looks(a), looks(b))) out.push("buttons");
  const ways = (s: Step) => stepLinks(s).filter((l) => l.to);
  if (!same(ways(a), ways(b))) out.push("links");
  const rest = (s: Step) => {
    const { text: _t, buttons: _b, ...x } = s as unknown as Record<string, unknown>;
    for (const l of stepLinks(s)) if (!l.slot.includes(":")) delete x[l.slot];
    return x;
  };
  if (!same(rest(a), rest(b)) && !(out.includes("links") && onlyLinks(a, b))) out.push("settings");
  return out.length ? out : ["settings"];
}

/** Изменились только переходы, которые лежат внутри настроек: у веток, счёта, напоминания. */
function onlyLinks(a: Step, b: Step): boolean {
  const blind = (s: Step) => {
    const to = new Set(stepLinks(s).flatMap((l) => (l.to ? [l.to] : [])));
    return JSON.stringify(sorted(s), (_, v) => (typeof v === "string" && to.has(v) ? "→" : v));
  };
  return blind(a) === blind(b);
}

export function compareSpecs(before: BotSpec, after: BotSpec): SpecDiff {
  const [a, b] = [bareSpec(before), bareSpec(after)];
  const keys = (x: Record<string, unknown>, y: Record<string, unknown>) =>
    Object.keys(x).filter((k) => !Object.hasOwn(y, k));
  const both = Object.keys(b.steps).filter((id) => Object.hasOwn(a.steps, id));
  const parts: PartChange[] = [
    "bot",
    "start",
    "commands",
    "menu",
    "payments",
    "tags",
    "counters",
    "words",
    "fallback",
    "links",
    "events",
    "join",
    "group",
    "ai",
  ];
  return {
    added: keys(b.steps, a.steps),
    removed: keys(a.steps, b.steps),
    changed: both.flatMap((id) =>
      same(a.steps[id], b.steps[id]) ? [] : [{ id, what: changes(a.steps[id]!, b.steps[id]!) }],
    ),
    tables: {
      added: keys(b.tables, a.tables),
      removed: keys(a.tables, b.tables),
      changed: Object.keys(b.tables).filter(
        (k) => Object.hasOwn(a.tables, k) && !same(a.tables[k], b.tables[k]),
      ),
    },
    parts: parts.filter((k) => !same(a[k], b[k])),
  };
}

export const isSame = (d: SpecDiff) =>
  !d.added.length &&
  !d.removed.length &&
  !d.changed.length &&
  !d.parts.length &&
  !Object.values(d.tables).some((x) => x.length);
