import type { BotSpec, LocalText, Step } from "../spec";

/**
 * Правка схемы руками, без ИИ. Чистые функции: берут описание и отдают новое, старое не
 * трогают. Экран зовёт их у себя и шлёт на сервер только разницу (diffSpec), сервер проверяет.
 * null — так изменить нельзя.
 */

/** Выход из шага. slot: next, then, else, empty, onFail, onExpire, run или button:N. */
export interface Link {
  slot: string;
  /** Куда ведёт; null — выход есть, но никуда не ведёт. */
  to: string | null;
  /** Без этого выхода шаг тоже работает. */
  optional: boolean;
}

export function stepLinks(step: Step): Link[] {
  const need = (slot: string, to: string): Link => ({ slot, to, optional: false });
  const may = (slot: string, to: unknown): Link => ({
    slot,
    to: typeof to === "string" ? to : null,
    optional: true,
  });
  switch (step.type) {
    case "message":
      return [
        ...(step.buttons ?? []).flatMap((b, i) => (b.go ? [need(`button:${i}`, b.go)] : [])),
        may("next", step.next),
      ];
    case "ask":
    case "poll":
    case "save":
    case "notify_owner":
    case "unschedule":
      return [need("next", step.next)];
    case "pick":
      return [need("next", step.next), may("empty", step.empty)];
    case "branch":
      return [need("then", step.then), need("else", step.else)];
    case "block":
      return [
        may("next", step.next),
        may("onFail", step.onFail),
        ...(step.block === "access.invite" || step.block === "seats.pick"
          ? [may("onExpire", step.params?.onExpire)]
          : []),
      ];
    case "schedule":
      return [need("next", step.next), need("run", step.run)];
    case "handoff":
    case "end":
      return [];
  }
}

export function setLink(step: Step, slot: string, to: string | null): Step {
  if (slot.startsWith("button:") && step.type === "message") {
    const i = Number(slot.slice(7));
    return {
      ...step,
      buttons: (step.buttons ?? []).map((b, n) => (n === i && to ? { ...b, go: to } : b)),
    };
  }
  if (slot === "onExpire" && step.type === "block") {
    const { onExpire: _, ...params } = step.params ?? {};
    return { ...step, params: to ? { ...params, onExpire: to } : params };
  }
  const out: Record<string, unknown> = { ...step, [slot]: to };
  if (to === null) delete out[slot];
  return out as Step;
}

const put = (spec: BotSpec, id: string, step: Step): BotSpec => ({
  ...spec,
  steps: { ...spec.steps, [id]: step },
});

/** Все входы в шаг from переводит на to. skip — шаги, чьи выходы не трогаем. */
export function retarget(spec: BotSpec, from: string, to: string, skip: string[] = []): BotSpec {
  const steps = Object.fromEntries(
    Object.entries(spec.steps).map(([id, step]) => [
      id,
      skip.includes(id)
        ? step
        : stepLinks(step)
            .filter((l) => l.to === from)
            .reduce((s, l) => setLink(s, l.slot, to), step),
    ]),
  );
  const swap = (x: string) => (x === from ? to : x);
  return {
    ...spec,
    steps,
    start: swap(spec.start),
    ...(spec.commands
      ? {
          commands: Object.fromEntries(
            Object.entries(spec.commands).map(([c, target]) => [c, swap(target)]),
          ),
        }
      : {}),
    ...(spec.payments
      ? { payments: { ...spec.payments, onPaid: swap(spec.payments.onPaid) } }
      : {}),
  };
}

export function freeId(taken: Record<string, unknown>, prefix: string): string {
  for (let n = 1; ; n++) if (!Object.hasOwn(taken, `${prefix}_${n}`)) return `${prefix}_${n}`;
}

export type NewStepKind = "message" | "ask" | "phone" | "notify_owner" | "handoff" | "end";
export const NEW_STEP_KINDS: NewStepKind[] = [
  "message",
  "ask",
  "phone",
  "notify_owner",
  "handoff",
  "end",
];

/** Новый шаг на выходе slot шага after; прежнее продолжение идёт за ним. */
export function insertStep(
  spec: BotSpec,
  after: string,
  slot: string,
  kind: NewStepKind,
  text: LocalText,
): { spec: BotSpec; id: string } | null {
  const from = spec.steps[after];
  const link = from && stepLinks(from).find((l) => l.slot === slot);
  if (!from || !link) return null;
  const id = freeId(spec.steps, "step");
  // Продолжения не было: после нового шага клиент возвращается в начало, а не в тупик.
  const next = link.to ?? spec.start;
  const saveAs = freeId(usedVars(spec), kind === "phone" ? "phone" : "answer");
  const step: Step = {
    message: { type: "message" as const, text, next },
    ask: { type: "ask" as const, text, input: "text" as const, saveAs, next },
    phone: { type: "ask" as const, text, input: "phone" as const, saveAs, next },
    notify_owner: { type: "notify_owner" as const, text, next },
    handoff: { type: "handoff" as const, text },
    end: { type: "end" as const, text },
  }[kind];
  return { id, spec: put(put(spec, id, step), after, setLink(from, slot, id)) };
}

function usedVars(spec: BotSpec): Record<string, true> {
  return Object.fromEntries(
    Object.values(spec.steps).flatMap((s) =>
      "saveAs" in s && s.saveAs ? [[s.saveAs, true as const]] : [],
    ),
  );
}

/** Убирает шаг: кто вёл в него, ведёт теперь в его продолжение. */
export function removeStep(spec: BotSpec, id: string): BotSpec | null {
  const step = spec.steps[id];
  if (!step) return null;
  const links = stepLinks(step).filter((l) => l.to && l.to !== id);
  const on = (links.find((l) => l.slot === "next") ?? links[0])?.to ?? null;
  const entry = spec.start === id || spec.payments?.onPaid === id;
  if (entry && !on) return null;
  let out = spec;
  if (!on)
    // Конец разговора: кнопки, которые вели только сюда, больше ни к чему.
    out = {
      ...spec,
      steps: Object.fromEntries(
        Object.entries(spec.steps).map(([k, s]) => {
          if (s.type !== "message" || !s.buttons?.some((b) => b.go === id)) return [k, s];
          const buttons = s.buttons.filter((b) => b.go !== id);
          const { buttons: _, ...bare } = s;
          if (buttons.length) return [k, { ...s, buttons }];
          return [k, s.next || k === spec.start ? bare : { ...bare, next: spec.start }];
        }),
      ),
    };
  out = retarget(out, id, on ?? spec.start, [id]);
  const { [id]: _, ...steps } = out.steps;
  const gone = "saveAs" in step ? step.saveAs : undefined;
  return gone && !Object.hasOwn(usedVars({ ...out, steps }), gone)
    ? forget({ ...out, steps }, gone)
    : { ...out, steps };
}

/** Вопрос убрали: его ответа больше нет, и ссылки на него уходят из текстов и записей в таблицу. */
function forget(spec: BotSpec, name: string): BotSpec {
  const ref = new RegExp(`\\{${name}(\\.[a-z0-9_]+)?\\}[,;]?\\s*`, "g");
  const clean = (s: string) => {
    if (s.search(ref) < 0) return s;
    const cut = s
      .replace(ref, "")
      .replace(/[,;:]?\s+([!?.])/g, "$1")
      .replace(/[,;:\s]+$/, "");
    return s.startsWith("{") ? cut.charAt(0).toUpperCase() + cut.slice(1) : cut;
  };
  const steps = Object.entries(spec.steps).map(([id, step]) => {
    if (step.type === "save") {
      const values = Object.entries(step.values).map(([k, v]) => [k, clean(v)]);
      return [id, { ...step, values: Object.fromEntries(values.filter(([, v]) => v)) }];
    }
    if (!("text" in step) || !step.text) return [id, step];
    const text = Object.entries(step.text).map(([lang, v]) => [lang, clean(v) || v]);
    return [id, { ...step, text: Object.fromEntries(text) }];
  });
  return { ...spec, steps: Object.fromEntries(steps) };
}

/** Меняет шаг местами со следующим: A, B, C становится B, A, C. */
export function moveDown(spec: BotSpec, id: string): BotSpec | null {
  const step = spec.steps[id];
  const nextId = step && stepLinks(step).find((l) => l.slot === "next")?.to;
  const next = nextId ? spec.steps[nextId] : undefined;
  if (!step || !nextId || !next || nextId === id) return null;
  const after = stepLinks(next).find((l) => l.slot === "next")?.to;
  if (!after || after === id) return null;
  // Входы самого шага, кроме следующего за ним, теперь ведут в следующий.
  const out = retarget(spec, id, nextId, [id, nextId]);
  return put(put(out, nextId, setLink(next, "next", id)), id, setLink(step, "next", after));
}

/** Шаг, который идёт прямо перед этим: только если вход один и он «дальше». */
export function previousStep(spec: BotSpec, id: string): string | null {
  const from = Object.entries(spec.steps).flatMap(([k, s]) =>
    stepLinks(s).flatMap((l) => (l.to === id ? [{ k, slot: l.slot }] : [])),
  );
  return from.length === 1 && from[0]!.slot === "next" ? from[0]!.k : null;
}

export function moveUp(spec: BotSpec, id: string): BotSpec | null {
  const prev = previousStep(spec, id);
  return prev === null ? null : moveDown(spec, prev);
}

/** Порядок показа: от начала вглубь, как идёт клиент; недостижимые в конце. */
export function stepOrder(spec: BotSpec): Array<{ id: string; depth: number | null }> {
  const depth = new Map<string, number>();
  const queue = [
    spec.start,
    ...Object.values(spec.commands ?? {}),
    ...(spec.payments ? [spec.payments.onPaid] : []),
  ].filter((id) => Object.hasOwn(spec.steps, id));
  queue.forEach((id) => depth.set(id, 0));
  for (let id = queue.shift(); id !== undefined; id = queue.shift())
    for (const { to } of stepLinks(spec.steps[id]!)) {
      if (!to || depth.has(to) || !Object.hasOwn(spec.steps, to)) continue;
      depth.set(to, depth.get(id)! + 1);
      queue.push(to);
    }
  return [
    ...[...depth].map(([id, d]) => ({ id, depth: d })),
    ...Object.keys(spec.steps)
      .filter((id) => !depth.has(id))
      .map((id) => ({ id, depth: null })),
  ];
}

/** Незаполненное место в готовом боте: «‹номер Kaspi›». Без замены запускать нельзя. */
const BLANK = /‹[^›]*›/;
const hasBlank = (v: unknown): boolean =>
  typeof v === "string"
    ? BLANK.test(v)
    : typeof v === "object" && v !== null && Object.values(v).some(hasBlank);

export function blanks(spec: BotSpec): { steps: string[]; tables: string[] } {
  const keys = (part: Record<string, unknown>) =>
    Object.keys(part).filter((k) => hasBlank(part[k]));
  return { steps: keys(spec.steps), tables: keys(spec.tables) };
}

const param = (step: Step, key: string, fallback: string) => {
  const v = step.type === "block" ? step.params?.[key] : undefined;
  return typeof v === "string" ? v : fallback;
};

/**
 * Таблицы, строки которых пишет бот: заявки, записи, заказы. Остальные ведёт владелец (услуги,
 * события): их строки лежат в описании и доходят до клиентов при запуске.
 */
export function filledByBot(spec: BotSpec): Set<string> {
  const out = new Set<string>();
  for (const step of Object.values(spec.steps)) {
    if (step.type === "save") out.add(step.table);
    if (step.type !== "block") continue;
    if (step.block === "booking.slots") out.add(param(step, "table", "bookings"));
    if (step.block === "shop.cart") out.add(param(step, "ordersTable", "orders"));
    if (step.block === "quiz.run" && typeof step.params?.table === "string")
      out.add(step.params.table);
    if (step.block.startsWith("pay.")) out.add("invoices");
    if (step.block === "ticket.issue") out.add(param(step, "table", "tickets"));
    if (step.block === "invite.credit") out.add(param(step, "table", "invites"));
  }
  if (spec.payments) out.add(spec.payments.table);
  return out;
}

/** Разница двух описаний в том же виде, что и правка ИИ (applyPatch). */
export function diffSpec(before: BotSpec, after: BotSpec): Record<string, unknown> {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const out: Record<string, unknown> = {};
  for (const key of ["steps", "tables"] as const) {
    const [a, b] = [before[key] as Record<string, unknown>, after[key] as Record<string, unknown>];
    const part: Record<string, unknown> = {};
    for (const id of Object.keys(b)) if (!same(a[id], b[id])) part[id] = b[id];
    for (const id of Object.keys(a)) if (!Object.hasOwn(b, id)) part[id] = null;
    if (Object.keys(part).length) out[key] = part;
  }
  for (const key of ["bot", "start", "commands", "payments"] as const)
    if (!same(before[key], after[key])) out[key] = after[key] ?? null;
  return out;
}
