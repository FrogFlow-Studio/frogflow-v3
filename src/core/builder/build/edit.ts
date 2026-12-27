import { withoutTerms } from "./pay";
import type { BotSpec, Button, Lang, LocalText, Step } from "../spec";
import { keepButtons } from "../spec/buttons";
import { LANGUAGES } from "../spec/schema";

/**
 * Правка схемы руками, без ИИ. Чистые функции: берут описание и отдают новое, старое не
 * трогают. Экран зовёт их у себя и шлёт на сервер только разницу (diffSpec), сервер проверяет.
 * null — так изменить нельзя.
 */

/**
 * Выход из шага. slot: next, then, else, empty, onPaid, onFail, onExpire, run, nudge (клиент
 * замолчал), button:N, case:N (ветка развилки) или option:N (случайная ветка).
 */
export interface Link {
  slot: string;
  /** Куда ведёт; null — выход есть, но никуда не ведёт. */
  to: string | null;
  /** Без этого выхода шаг тоже работает. */
  optional: boolean;
}

export const stepLinks = (step: Step): Link[] => [
  ...ways(step),
  ...("nudge" in step && step.nudge ? [{ slot: "nudge", to: step.nudge.run, optional: true }] : []),
];

function ways(step: Step): Link[] {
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
    case "review":
    case "form":
    case "poll":
    case "save":
    case "notify_owner":
    case "unschedule":
    case "tag":
    case "calc":
      return [need("next", step.next)];
    case "choose":
      return [...step.cases.map((c, i) => need(`case:${i}`, c.go)), need("else", step.else)];
    case "random":
      return step.options.map((o, i) => need(`option:${i}`, o.go));
    case "call":
      return [need("run", step.run), need("next", step.next)];
    case "pick":
      return [need("next", step.next), may("empty", step.empty)];
    case "place":
    case "contact":
      return [may("next", step.next)];
    case "cards":
      return [may("next", step.next), ...(step.from ? [may("empty", step.empty)] : [])];
    case "branch":
      return [need("then", step.then), need("else", step.else)];
    case "block":
      return [
        may("next", step.next),
        ...(step.block.startsWith("pay.") && step.block !== "pay.terms"
          ? [may("onPaid", step.params?.onPaid)]
          : []),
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

/** Кнопка без действия: подпись, вид, место и условие остаются. */
export function bareButton(b: Button): Button {
  const { go: _go, back: _back, url: _url, app: _app, copy: _copy, share: _share, ...bare } = b;
  return bare;
}

export function setLink(step: Step, slot: string, to: string | null): Step {
  if (slot.startsWith("button:") && step.type === "message") {
    const i = Number(slot.slice(7));
    return {
      ...step,
      buttons: (step.buttons ?? []).map((b, n) =>
        n === i && to ? { ...bareButton(b), go: to } : b,
      ),
    };
  }
  const at = Number(slot.split(":")[1]);
  if (slot.startsWith("case:") && step.type === "choose")
    return { ...step, cases: step.cases.map((c, n) => (n === at && to ? { ...c, go: to } : c)) };
  if (slot.startsWith("option:") && step.type === "random")
    return {
      ...step,
      options: step.options.map((o, n) => (n === at && to ? { ...o, go: to } : o)),
    };
  if (slot === "nudge" && "nudge" in step && step.nudge) {
    const { nudge, ...bare } = step;
    return to ? { ...step, nudge: { ...nudge, run: to } } : bare;
  }
  // Эти два выхода блок держит среди своих настроек: их запускает не разговор, а срок и оплата.
  if ((slot === "onExpire" || slot === "onPaid") && step.type === "block") {
    const { [slot]: _, ...params } = step.params ?? {};
    return { ...step, params: to ? { ...params, [slot]: to } : params };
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
    ...(spec.menu
      ? {
          menu: { ...spec.menu, buttons: spec.menu.buttons.map((b) => ({ ...b, go: swap(b.go) })) },
        }
      : {}),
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
    ...(spec.words ? { words: spec.words.map((w) => ({ ...w, go: swap(w.go) })) } : {}),
    ...(spec.fallback ? { fallback: swap(spec.fallback) } : {}),
    ...(spec.links
      ? {
          links: Object.fromEntries(
            Object.entries(spec.links).map(([code, l]) => [code, { ...l, go: swap(l.go) }]),
          ),
        }
      : {}),
  };
}

export function freeId(taken: Record<string, unknown>, prefix: string): string {
  for (let n = 1; ; n++) if (!Object.hasOwn(taken, `${prefix}_${n}`)) return `${prefix}_${n}`;
}

/** Шаг показывает что-то и сам останавливается: вернуться в него можно без зацикливания. */
const stops = (step: Step | undefined) =>
  step?.type === "message" && !!step.buttons?.length && !step.next;

/**
 * Куда вести, когда продолжения нет: в начало, если там меню, иначе в тихий конец разговора.
 * avoid — шаги, куда нельзя: сам в себя шаг вести не может, а убираемый сейчас исчезнет.
 */
export function home(spec: BotSpec, ...avoid: string[]): { spec: BotSpec; id: string } {
  if (!avoid.includes(spec.start) && stops(spec.steps[spec.start])) return { spec, id: spec.start };
  const quiet = Object.entries(spec.steps).find(
    ([id, s]) => s.type === "end" && !s.text && !avoid.includes(id),
  );
  if (quiet) return { spec, id: quiet[0] };
  const id = freeId(spec.steps, "step");
  return { spec: put(spec, id, { type: "end" }), id };
}

/** Сообщение осталось без кнопок: если идти некуда, ведём клиента в меню или заканчиваем разговор. */
export function withoutButtons(spec: BotSpec, id: string, ...avoid: string[]): BotSpec {
  const step = spec.steps[id];
  if (step?.type !== "message") return spec;
  const { buttons: _, ...bare } = step;
  if (bare.next) return put(spec, id, bare);
  const to = home(spec, id, ...avoid);
  return put(to.spec, id, { ...bare, next: to.id });
}

const leads = (step: Step | undefined) =>
  step?.type === "message" && !!step.buttons?.some((b) => b.go || b.back);

/**
 * После правки кнопок. Ссылка и копирование разговор не продолжают: без другого выхода ведём
 * дальше сами. Появилась первая кнопка, которая ведёт, — шаг ждёт нажатия, и запасное «дальше»
 * в меню или в тихий конец снимаем: иначе бот слал бы меню, не дожидаясь клиента.
 */
export function settleButtons(before: BotSpec, spec: BotSpec, id: string): BotSpec {
  const step = spec.steps[id];
  if (step?.type !== "message") return spec;
  if (!leads(step)) {
    if (step.next) return spec;
    const to = home(spec, id);
    return put(to.spec, id, { ...step, next: to.id });
  }
  if (!step.next || leads(before.steps[id])) return spec;
  const on = spec.steps[step.next];
  const spare = (step.next === spec.start && stops(on)) || (on?.type === "end" && !on.text);
  if (!spare) return spec;
  const { next, ...bare } = step;
  return prune(put(spec, id, bare), next!);
}

/** Убирает цепочку, в которую больше никто не ведёт. */
export function prune(spec: BotSpec, from: string): BotSpec {
  const used = (s: BotSpec, id: string) =>
    entries(s).includes(id) ||
    Object.values(s.steps).some((x) => stepLinks(x).some((l) => l.to === id));
  let out = spec;
  const queue = [from];
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    const step = out.steps[id];
    if (!step || used(out, id)) continue;
    queue.push(...stepLinks(step).flatMap((l) => (l.to ? [l.to] : [])));
    const { [id]: _, ...steps } = out.steps;
    out = { ...out, steps };
  }
  return out;
}

/** Шаги, куда клиент попадает не из другого шага: начало, команды, меню, оплата, слова, ссылки. */
const entries = (spec: BotSpec): string[] => [
  spec.start,
  ...Object.values(spec.commands ?? {}),
  ...(spec.menu?.buttons ?? []).map((b) => b.go),
  ...(spec.payments ? [spec.payments.onPaid] : []),
  ...(spec.words ?? []).map((w) => w.go),
  ...(spec.fallback ? [spec.fallback] : []),
  ...Object.values(spec.links ?? {}).map((l) => l.go),
];

/** Раздел оплат нужен, пока в боте есть счёт или перевод; без них он держал бы лишний шаг. */
export function tidyPayments(spec: BotSpec): BotSpec {
  const paid = Object.values(spec.steps).flatMap((s) =>
    s.type === "block" && s.block.startsWith("pay.") && s.block !== "pay.terms"
      ? [s.params?.onPaid]
      : [],
  );
  if (!paid.length) {
    const { payments: _, ...rest } = spec;
    return rest;
  }
  // У каждого счёта своё «после оплаты»: общее повторяет первое, чтобы не держать чужой шаг.
  const first = paid.every((x) => typeof x === "string") ? paid[0] : undefined;
  if (typeof first !== "string" || spec.payments?.onPaid === first) return spec;
  return { ...spec, payments: { table: spec.payments?.table ?? "payments", onPaid: first } };
}

/** Имена, под которыми шаг запоминает ответ клиента. */
const savedVars = (s: Step): string[] =>
  s.type === "message"
    ? (s.buttons ?? []).flatMap((b) => (b.set ? [b.set.as] : []))
    : "saveAs" in s && s.saveAs
      ? [s.saveAs]
      : s.type === "block" && s.block === "pay.terms"
        ? [param(s, "saveAs", "bill")]
        : s.type === "block" && s.block === "web.send"
          ? [param(s, "saveAs", "answer")]
          : [];

export function usedVars(spec: BotSpec): Record<string, true> {
  return Object.fromEntries(
    Object.values(spec.steps).flatMap((s) => savedVars(s).map((v) => [v, true as const])),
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
  let out = withoutTerms(spec, id);
  let to = on;
  if (!to) {
    // Конец разговора: кнопки, которые вели только сюда, больше ни к чему.
    for (const [k, s] of Object.entries(spec.steps)) {
      if (s.type !== "message" || !s.buttons?.some((b) => b.go === id)) continue;
      const buttons = keepButtons(s.buttons, (b) => b.go !== id);
      out = !buttons.length
        ? withoutButtons(out, k, id)
        : settleButtons(out, put(out, k, { ...s, buttons }), k);
    }
    if (out.menu) {
      const buttons = keepButtons(out.menu.buttons, (b) => b.go !== id);
      const { menu, ...bare } = out;
      out = buttons.length ? { ...bare, menu: { ...menu, buttons } } : bare;
    }
    const back = home(out, id);
    // Тихий конец заводим, только если кто-то ещё ведёт сюда.
    if (Object.values(out.steps).some((s) => stepLinks(s).some((l) => l.to === id)))
      out = back.spec;
    to = back.id;
  }
  out = retarget(out, id, to, [id]);
  const { [id]: _, ...steps } = out.steps;
  return forgetUnused(tidyPayments({ ...out, steps }), step);
}

/** Шаг убрали или поменяли: что он запоминал и больше не запоминает никто, уходит из бота. */
export function forgetUnused(spec: BotSpec, was: Step): BotSpec {
  const left = usedVars(spec);
  return [...new Set(savedVars(was))].filter((v) => !Object.hasOwn(left, v)).reduce(forget, spec);
}

/** Ответа больше нет: ссылки на него уходят из текстов, записей в таблицу и условий кнопок. */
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
  const local = (t: LocalText): LocalText =>
    Object.fromEntries(Object.entries(t).map(([lang, v]) => [lang, clean(v) || v]));
  const steps = Object.entries(spec.steps).map(([id, step]) => {
    if (step.type === "save") {
      const values = Object.entries(step.values).map(([k, v]) => [k, clean(v)]);
      return [id, { ...step, values: Object.fromEntries(values.filter(([, v]) => v)) }];
    }
    if (!("text" in step) || !step.text) return [id, step];
    const text = local(step.text);
    if (step.type !== "message" || !step.buttons) return [id, { ...step, text }];
    const buttons = step.buttons.map(({ when, copy, share, ...b }) => ({
      ...b,
      text: local(b.text),
      ...(copy ? { copy: local(copy) } : {}),
      ...(share ? { share: local(share) } : {}),
      // Условие на забытый ответ никогда бы не сбылось: кнопка снова видна всем.
      ...(when && when.var !== name ? { when } : {}),
    }));
    return [id, { ...step, text, buttons }];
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
  const queue = [...new Set(entries(spec))].filter((id) => Object.hasOwn(spec.steps, id));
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

/** На каких языках в шаге осталось незаполненное место: русский текст готов, а казахский ещё нет. */
export function blankLangs(step: Step): Set<Lang> {
  const out = new Set<Lang>();
  const look = (v: unknown): void => {
    if (typeof v !== "object" || v === null) return;
    for (const [k, x] of Object.entries(v)) {
      if (typeof x !== "string") look(x);
      else if (BLANK.test(x) && (LANGUAGES as readonly string[]).includes(k)) out.add(k as Lang);
    }
  };
  look(step);
  return out;
}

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
    if (step.block.startsWith("pay.") && step.block !== "pay.terms") out.add("invoices");
    if (step.block === "gift.issue") out.add(param(step, "table", "gifts"));
    if (step.block === "ticket.issue") out.add(param(step, "table", "tickets"));
    if (step.block === "invite.credit") out.add(param(step, "table", "invites"));
  }
  if (spec.payments) out.add(spec.payments.table);
  return out;
}

/** Разделы, которые правка присылает целиком. */
const TOP = [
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
  "notes",
  "map",
] as const;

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
  for (const key of TOP) if (!same(before[key], after[key])) out[key] = after[key] ?? null;
  return out;
}
