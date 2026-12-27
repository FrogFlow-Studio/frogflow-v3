import type { BotSpec, LocalText } from "../spec";
import { freeId, prune } from "./edit";
import { answerStep, goodPhrases, splitPhrases } from "./logic";
import { starter } from "./starter";

/**
 * Что будит бота без клиента в разговоре: событие чужого сервиса, заявка в закрытый канал,
 * жизнь группы. Правила те же, что в logic.ts: старое описание не меняется, null — так нельзя.
 */
export type ServiceEvent = NonNullable<BotSpec["events"]>[number];

const MAX_EVENTS = 50;
const MAX_ANSWERS = 50;
const MAX_FIELDS = 10;
const CODE = /^[a-z0-9_-]{1,40}$/;
const FIELD = /^[a-z][a-z0-9_]{0,39}$/;

/** «track, Sum» — поля, которые пришлёт сервис. */
const fieldsOf = (raw: string) => [
  ...new Set(
    raw
      .split(/[,;\s]+/)
      .map((x) => x.toLowerCase())
      .filter(Boolean),
  ),
];

/** to: null — завести новое сообщение клиенту. */
export function addEvent(
  spec: BotSpec,
  raw: string,
  to: string | null,
): { spec: BotSpec; go: string } | null {
  const code = raw.trim().toLowerCase();
  const list = spec.events ?? [];
  if (!CODE.test(code) || list.some((e) => e.code === code) || list.length >= MAX_EVENTS)
    return null;
  const at = answerStep(spec, to, "eventSaid");
  return at && { go: at.id, spec: { ...at.spec, events: [...list, { code, go: at.id }] } };
}

export function setEvent(
  spec: BotSpec,
  i: number,
  change: { code?: string; go?: string; fields?: string },
): BotSpec | null {
  const now = spec.events?.[i];
  if (!now) return null;
  const code = change.code === undefined ? now.code : change.code.trim().toLowerCase();
  const go = change.go ?? now.go;
  const fields = change.fields === undefined ? (now.fields ?? []) : fieldsOf(change.fields);
  if (!CODE.test(code) || spec.events!.some((e, n) => n !== i && e.code === code)) return null;
  if (!Object.hasOwn(spec.steps, go)) return null;
  if (fields.length > MAX_FIELDS || !fields.every((f) => FIELD.test(f))) return null;
  const next = { code, go, ...(fields.length ? { fields } : {}) };
  const out = { ...spec, events: spec.events!.map((e, n) => (n === i ? next : e)) };
  return go === now.go ? out : prune(out, now.go);
}

export function removeEvent(spec: BotSpec, i: number): BotSpec | null {
  const { events, ...bare } = spec;
  const now = events?.[i];
  if (!now) return null;
  const left = events!.filter((_, n) => n !== i);
  return prune(left.length ? { ...bare, events: left } : bare, now.go);
}

/**
 * Заявка в закрытый канал. true — готовая цепочка: правила, «Согласен», бот принимает заявку;
 * строка — свой шаг; null — бот на заявки не отвечает.
 */
export function setJoin(spec: BotSpec, on: string | true | null): BotSpec | null {
  const { join, ...bare } = spec;
  const tidy = (next: BotSpec) => (join && join.go !== next.join?.go ? prune(next, join.go) : next);
  if (on === null) return tidy(bare);
  if (on !== true)
    return Object.hasOwn(spec.steps, on) ? tidy({ ...bare, join: { go: on } }) : null;
  if (join) return spec;
  const steps = { ...spec.steps };
  const add = (step: BotSpec["steps"][string]) => {
    const id = freeId(steps, "step");
    steps[id] = step;
    return id;
  };
  const text = (key: "joinIn" | "joinOff" | "joinAsk" | "joinAgree") => starter(spec, key);
  const yes = add({ type: "end", text: text("joinIn") });
  const no = add({ type: "end", text: text("joinOff") });
  const approve = add({ type: "block", block: "access.approve", next: yes, onFail: no });
  const go = add({
    type: "message",
    text: text("joinAsk"),
    buttons: [{ text: text("joinAgree"), go: approve }],
  });
  return { ...spec, steps, join: { go } };
}

type Group = NonNullable<BotSpec["group"]>;

/** Пустого раздела не оставляем: бот без дел в группе её сообщений не слушает. */
const withGroup = (spec: BotSpec, group: Group): BotSpec => {
  const { group: _, ...bare } = spec;
  const { welcome, check, answers } = group;
  const next: Group = {
    ...(welcome ? { welcome, ...(check ? { check } : {}) } : {}),
    ...(answers?.length ? { answers } : {}),
  };
  return Object.keys(next).length ? { ...bare, group: next } : bare;
};

/** true — приветствие с готовым текстом, null — убрать вместе с проверкой. */
export const setWelcome = (spec: BotSpec, on: LocalText | true | null): BotSpec => {
  const { welcome: _, ...rest } = spec.group ?? {};
  return withGroup(
    spec,
    on === null ? rest : { ...rest, welcome: on === true ? starter(spec, "groupHello") : on },
  );
};

/** «Я не робот» висит под приветствием: без приветствия проверять нечем. */
export const setHumanCheck = (spec: BotSpec, on: boolean): BotSpec | null =>
  spec.group?.welcome ? withGroup(spec, { ...spec.group, check: on }) : null;

/** Ответ сначала один на всех языках: поправить перевод владелец может тут же. */
export function addGroupAnswer(spec: BotSpec, raw: string, text: string): BotSpec | null {
  const any = splitPhrases(raw);
  const said = text.trim();
  const list = spec.group?.answers ?? [];
  if (!goodPhrases(any) || !said || list.length >= MAX_ANSWERS) return null;
  const local = Object.fromEntries(spec.bot.languages.map((l) => [l, said])) as LocalText;
  return withGroup(spec, { ...spec.group, answers: [...list, { any, text: local }] });
}

export function setGroupAnswer(
  spec: BotSpec,
  i: number,
  change: { phrases?: string; text?: LocalText },
): BotSpec | null {
  const now = spec.group?.answers?.[i];
  if (!now) return null;
  const any = change.phrases === undefined ? now.any : splitPhrases(change.phrases);
  if (!goodPhrases(any)) return null;
  const next = { any, text: change.text ?? now.text };
  return withGroup(spec, {
    ...spec.group,
    answers: spec.group!.answers!.map((a, n) => (n === i ? next : a)),
  });
}

export const removeGroupAnswer = (spec: BotSpec, i: number): BotSpec =>
  withGroup(spec, { ...spec.group, answers: spec.group?.answers?.filter((_, n) => n !== i) });
