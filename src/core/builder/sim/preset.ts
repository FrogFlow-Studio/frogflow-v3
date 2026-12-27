import type { Conversation, Row, Vars } from "../engine";
import { eventVars, stepsBefore, stepVars } from "../build/vars";
import type { BotSpec, Lang } from "../spec";
import { checkPage, samplePage } from "../spec/answers";

/** Кем притвориться в пробе. */
export interface Persona {
  name?: string;
  tags?: string[];
  /** Код ссылки, по которой клиент пришёл. */
  source?: string;
}

/** Ответы, с которыми клиент дошёл бы до шага: первый вариант, первая строка таблицы, пример. */
export function answersBefore(spec: BotSpec, id: string, today: string): Vars {
  const out: Vars = {};
  const before = stepsBefore(spec, id);
  for (const at of [id, ...before])
    for (const v of eventVars(spec, at))
      out.event = { ...(out.event as Row), [v.ref.slice("event.".length)]: "…" };
  if (spec.join?.go === id || [...before].includes(spec.join?.go ?? "")) out.join = { title: "…" };
  for (const at of before) {
    const step = spec.steps[at];
    if (!step) continue;
    if (step.type === "message")
      for (const b of step.buttons ?? []) if (b.set) out[b.set.as] ??= b.set.value;
    if (step.type === "ask") {
      if (step.input === "location") out[step.saveAs] = { map: "43.238, 76.945" };
      else {
        const r = checkPage(step, samplePage(step, today), today.slice(0, 10));
        if (r.ok) out[step.saveAs] = r.value as Vars[string];
      }
    }
    if (step.type === "poll") out[step.saveAs] = step.options[0]!.value;
    if (step.type === "cards" && step.items) out[step.saveAs] = step.items[0]!.value;
    if ((step.type === "pick" || step.type === "cards") && step.from) {
      const row = spec.tables[step.from]?.rows?.[0];
      if (row) out[step.saveAs] = { ...row } as Row;
    }
    if (step.type !== "block") continue;
    for (const v of stepVars(spec, at)) {
      const [name, field] = v.ref.split(".") as [string, string];
      const value = v.kind === "number" ? 1 : field === "date" ? today.slice(0, 10) : "…";
      out[name] = { ...(out[name] as Row), [field]: field === "time" ? "12:00" : value };
    }
  }
  return out;
}

export function presetConversation(
  spec: BotSpec,
  o: {
    chatId: string;
    lang: Lang;
    from?: string | undefined;
    who?: Persona | undefined;
    today: string;
  },
): Conversation | null {
  const { who, from } = o;
  if (!from && !who?.tags?.length && !who?.source) return null;
  return {
    chatId: o.chatId,
    lang: o.lang,
    waiting: null,
    mode: "bot",
    rev: 1,
    vars: {
      ...(from ? answersBefore(spec, from, o.today) : {}),
      ...(who?.tags?.length ? { tags: Object.fromEntries(who.tags.map((t) => [t, true])) } : {}),
      ...(who?.source ? { _src: who.source } : {}),
    },
  };
}
