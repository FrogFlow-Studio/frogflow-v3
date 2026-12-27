import type { BotSpec, Lang, LocalText, Step } from "../spec";
import { stepLinks, stepOrder } from "./edit";

/** Что бот уже знает о клиенте к этому шагу: ответы, выбранная строка, запись, заказ, оплата. */
export interface VarInfo {
  /** Как вставить в текст: name_1 или service.price, без скобок. */
  ref: string;
  kind: "text" | "number" | "choice" | "photo" | "place";
  /** Шаг, который её задаёт; null — известно всегда (имя в Telegram). */
  from: string | null;
  /** Понятное имя из описания: вопрос или столбец таблицы. */
  label: LocalText | null;
  /** Имя из словаря экрана, если в описании его нет. */
  key: SysVar | null;
}

/** Поля, которые готовые блоки кладут в разговор. */
const OUTPUT = {
  "booking.slots": ["booking", ["date", "time"], []],
  "shop.cart": ["order", ["items"], ["number", "total"]],
  "quiz.run": ["quiz", ["result_text"], ["score"]],
  "seats.pick": ["seats", ["list"], ["count", "total"]],
  "ticket.issue": ["ticket", ["number"], []],
  "invite.link": ["invite", [], ["count"]],
  "pay.terms": [
    "bill",
    ["delivery_name", "address", "code"],
    ["now", "total", "rest", "discount", "delivery", "tip"],
  ],
  "gift.issue": ["gift", ["code", "sum", "until"], []],
  "pay.transfer": ["invoice", ["currency"], ["amount"]],
  "pay.invoice": ["invoice", ["currency"], ["amount"]],
} as const;

export const SYS_VARS = [
  "user.name",
  "now.date",
  "now.tomorrow",
  "now.weekday",
  "now.time",
  "now.clock",
  "now.day",
  "booking.date",
  "booking.time",
  "order.items",
  "order.number",
  "order.total",
  "quiz.result_text",
  "quiz.score",
  "seats.list",
  "seats.count",
  "seats.total",
  "ticket.number",
  "invite.count",
  "invoice.currency",
  "invoice.amount",
  "bill.now",
  "bill.total",
  "bill.rest",
  "bill.discount",
  "bill.delivery",
  "bill.delivery_name",
  "bill.address",
  "bill.tip",
  "bill.code",
  "gift.code",
  "gift.sum",
  "gift.until",
  "payment.amount",
  "buyer.n",
  "join.title",
] as const;
export type SysVar = (typeof SYS_VARS)[number];

/** Шаги, через которые клиент мог прийти к этому. Возврат в начало прошлым не считается. */
export function stepsBefore(spec: BotSpec, id: string): Set<string> {
  const into = new Map<string, string[]>();
  for (const [from, step] of Object.entries(spec.steps))
    for (const { to } of stepLinks(step))
      if (to && to !== spec.start) into.set(to, [...(into.get(to) ?? []), from]);
  // Бот без своего «после оплаты» у шага: туда ведёт любой его счёт.
  const paid = spec.payments?.onPaid;
  if (paid)
    for (const [from, step] of Object.entries(spec.steps))
      if (
        step.type === "block" &&
        step.block.startsWith("pay.") &&
        step.block !== "pay.terms" &&
        !step.params?.onPaid
      )
        into.set(paid, [...(into.get(paid) ?? []), from]);
  const seen = new Set<string>();
  const queue = [...(into.get(id) ?? [])];
  for (let at = queue.pop(); at !== undefined; at = queue.pop()) {
    if (seen.has(at)) continue;
    seen.add(at);
    queue.push(...(into.get(at) ?? []));
  }
  return seen;
}

/** Клиент попадает в шаг только после подтверждённой оплаты. */
export function paidBefore(spec: BotSpec, id: string): boolean {
  const before = new Set([id, ...stepsBefore(spec, id)]);
  const after = (s: Step) =>
    s.type === "block" && s.block.startsWith("pay.") && s.block !== "pay.terms"
      ? ((s.params?.onPaid as string | undefined) ?? spec.payments?.onPaid)
      : undefined;
  return [...before].some((b) => {
    const s = spec.steps[b];
    const paid = s && after(s);
    return paid !== undefined && before.has(paid);
  });
}

const ASK_KIND: Partial<Record<Extract<Step, { type: "ask" }>["input"], VarInfo["kind"]>> = {
  number: "number",
  rating: "number",
  choice: "choice",
  many: "choice",
  photo: "photo",
  photos: "photo",
  file: "photo",
  voice: "photo",
  video: "photo",
  location: "place",
};

const NIGHTS: Record<Lang, string> = {
  ru: "сколько ночей",
  kk: "неше түн",
  uz: "necha kecha",
  en: "nights",
  ky: "канча түн",
};

/** «Когда заезд: сколько ночей». */
const withWord = (text: LocalText, word: Record<Lang, string>): LocalText =>
  Object.fromEntries(Object.entries(text).map(([l, v]) => [l, `${v}: ${word[l as Lang]}`]));

/** Расчёт знает только то, что в нём включили: пустые строки в записке владельцу не нужны. */
function counted(p: Record<string, unknown>, key: SysVar): boolean {
  const ways = Array.isArray(p.delivery) ? (p.delivery as Array<{ ask?: string }>) : [];
  const codes = !!(p.promo || p.gifts);
  switch (key) {
    case "bill.delivery":
    case "bill.delivery_name":
      return ways.length > 0;
    case "bill.address":
      return ways.some((w) => w.ask === "address");
    case "bill.code":
      return codes;
    case "bill.tip":
      return Array.isArray(p.tips) && p.tips.length > 0;
    case "bill.rest":
      return typeof p.prepay === "number" && p.prepay > 0 && p.prepay < 100;
    case "bill.discount":
      return codes || !!p.discountPercent;
    default:
      return true;
  }
}

export function stepVars(spec: BotSpec, id: string): VarInfo[] {
  const step = spec.steps[id];
  if (!step) return [];
  if (step.type === "message")
    return [...new Set((step.buttons ?? []).flatMap((b) => (b.set ? [b.set.as] : [])))].map(
      (ref) => ({ ref, kind: "choice" as const, from: id, label: step.text, key: null }),
    );
  if (step.type === "ask") {
    return [
      {
        ref: step.input === "location" ? `${step.saveAs}.map` : step.saveAs,
        kind: ASK_KIND[step.input] ?? "text",
        from: id,
        label: step.text,
        key: null,
      },
      ...(step.input === "period"
        ? [
            {
              ref: `${step.saveAs}.days`,
              kind: "number" as const,
              from: id,
              label: withWord(step.text, NIGHTS),
              key: null,
            },
          ]
        : []),
    ];
  }
  if (step.type === "poll")
    return [{ ref: step.saveAs, kind: "choice", from: id, label: step.text, key: null }];
  if (step.type === "cards" && step.items)
    return [{ ref: step.saveAs, kind: "choice", from: id, label: step.choose ?? null, key: null }];
  const found = step.type === "block" && step.block === "table.find" ? step.params : undefined;
  const [from, as] = found
    ? [String(found.table), String(found.saveAs)]
    : step.type === "pick" || step.type === "cards"
      ? [step.from ?? "", step.saveAs]
      : ["", null];
  if (as !== null)
    return Object.entries(spec.tables[from]?.fields ?? {}).map(([field, f]) => ({
      ref: `${as}.${field}`,
      kind: ["number", "money", "calc"].includes(f.type) ? ("number" as const) : ("text" as const),
      from: id,
      label: f.label,
      key: null,
    }));
  if (step.type === "block" && step.block === "web.send") {
    const p = step.params ?? {};
    const as = typeof p.saveAs === "string" ? p.saveAs : "answer";
    // Что вернёт сервис, знает только владелец: он перечислил поля сам.
    return p.wait === true
      ? ((p.returns as string[] | undefined) ?? []).map((field) => ({
          ref: `${as}.${field}`,
          kind: "text" as const,
          from: id,
          label: Object.fromEntries(spec.bot.languages.map((l) => [l, field])),
          key: null,
        }))
      : [];
  }
  if (step.type !== "block" || !Object.hasOwn(OUTPUT, step.block)) return [];
  const [def, texts, numbers] = OUTPUT[step.block as keyof typeof OUTPUT];
  const name = typeof step.params?.saveAs === "string" ? step.params.saveAs : def;
  const info = (kind: "text" | "number") => (field: string) => ({
    ref: `${name}.${field}`,
    kind,
    from: id,
    label: null,
    key: `${def}.${field}` as SysVar,
  });
  const all = [...texts.map(info("text")), ...numbers.map(info("number"))];
  return step.block === "pay.terms" ? all.filter((v) => counted(step.params ?? {}, v.key!)) : all;
}

/** Что пришло вместе с событием чужого сервиса, которое начало этот разговор. */
export const eventVars = (spec: BotSpec, id: string): VarInfo[] =>
  (spec.events ?? [])
    .filter((e) => e.go === id)
    .flatMap((e) => e.fields ?? [])
    .map((field) => ({
      ref: `event.${field}`,
      kind: "text" as const,
      from: null,
      label: Object.fromEntries(spec.bot.languages.map((l) => [l, field])),
      key: null,
    }));

const counterVars = (spec: BotSpec): VarInfo[] =>
  Object.entries(spec.counters ?? {}).map(([key, name]) => ({
    ref: `calc.${key}`,
    kind: "number" as const,
    from: null,
    label: Object.fromEntries(spec.bot.languages.map((l) => [l, name])),
    key: null,
  }));

/** Всё, что бот может знать о клиенте, в порядке разговора. */
export function allVars(spec: BotSpec): VarInfo[] {
  const seen = new Set<string>();
  return [
    ...stepOrder(spec).flatMap(({ id }) => [...eventVars(spec, id), ...stepVars(spec, id)]),
    ...counterVars(spec),
  ].filter(({ ref }) => !seen.has(ref) && seen.add(ref));
}

/** Всё, что можно вставить в текст этого шага, в порядке разговора. */
export function varsBefore(spec: BotSpec, id: string): VarInfo[] {
  const before = stepsBefore(spec, id);
  const out: VarInfo[] = [
    { ref: "user.name", kind: "text", from: null, label: null, key: "user.name" },
    ...(["date", "tomorrow", "weekday", "time"] as const).map((f) => ({
      ref: `now.${f}`,
      kind: "text" as const,
      from: null,
      label: null,
      key: `now.${f}` as const,
    })),
    ...counterVars(spec),
    // Текст карточки видит столбцы своей строки.
    ...(spec.steps[id]?.type === "cards" && !spec.steps[id].items ? stepVars(spec, id) : []),
    // Заявку бот помнит, пока не ответил на неё: дальше первого шага названия канала уже нет.
    ...(spec.join?.go === id
      ? [
          {
            ref: "join.title",
            kind: "text" as const,
            from: null,
            label: null,
            key: "join.title" as const,
          },
        ]
      : []),
  ];
  const seen = new Set(out.map((v) => v.ref));
  for (const at of [id, ...before])
    for (const v of eventVars(spec, at))
      if (!seen.has(v.ref)) {
        seen.add(v.ref);
        out.push(v);
      }
  // Порядок описания случаен: идём от начала вглубь.
  const order: string[] = [];
  const queue = [spec.start, ...before];
  const visited = new Set<string>();
  while (queue.length) {
    const at = queue.shift()!;
    if (visited.has(at) || !spec.steps[at]) continue;
    visited.add(at);
    if (before.has(at)) order.push(at);
    queue.unshift(...stepLinks(spec.steps[at]).flatMap((l) => (l.to ? [l.to] : [])));
  }
  for (const at of order)
    for (const v of stepVars(spec, at))
      if (!seen.has(v.ref)) {
        seen.add(v.ref);
        out.push(v);
      }
  return out;
}
