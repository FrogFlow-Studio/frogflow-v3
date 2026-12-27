import { LANGUAGES, type BotSpec, type Lang, type LocalText, type Step } from "../spec";
import { filledByBot, freeId, usedVars } from "./edit";
import { addStep, NEW_BUTTON, type AddOptions, type StepKind } from "./palette";
import { starter, starterOne, type StarterKey } from "./starter";
import { templateSpec, type TemplateOptions } from "./templates";

/**
 * Первая сборка без знания о шагах: владелец отвечает, что бот должен делать, получает рабочую
 * схему из тех же шагов, что в палитре, и заполняет её по одному вопросу (guideItems).
 */

export const GOALS = ["answers", "booking", "orders", "payment", "form"] as const;
export type Goal = (typeof GOALS)[number];

/** Порядок кнопок в меню: сначала дело, вопросы ниже, «Написать человеку» всегда последняя. */
const ORDER: Goal[] = ["booking", "orders", "payment", "form", "answers"];

const put = (spec: BotSpec, id: string, step: Step): BotSpec => ({
  ...spec,
  steps: { ...spec.steps, [id]: step },
});
const same = (spec: BotSpec, value: string): LocalText =>
  Object.fromEntries(spec.bot.languages.map((l) => [l, value]));

/** Шаги подряд: первый на новой кнопке приветствия, остальные друг за другом. */
function chain(
  spec: BotSpec,
  kinds: StepKind[],
  o: AddOptions,
): { spec: BotSpec; ids: string[]; last: string } {
  let out = spec;
  let after = spec.start;
  let slot = NEW_BUTTON;
  const ids: string[] = [];
  for (const kind of kinds) {
    const made = addStep(out, after, slot, kind, o);
    if (!made) throw new Error(`goal step ${kind} has no place`);
    ({ spec: out, last: after, lastSlot: slot } = made);
    ids.push(made.id);
  }
  return { spec: out, ids, last: after };
}

/** Подпись новой кнопки приветствия, которая ведёт в шаг to. */
function label(spec: BotSpec, to: string, key: StarterKey): BotSpec {
  const hello = spec.steps[spec.start]!;
  if (hello.type !== "message") return spec;
  const buttons = hello.buttons?.map((b) => (b.go === to ? { ...b, text: starter(spec, key) } : b));
  return put(spec, spec.start, { ...hello, ...(buttons ? { buttons } : {}) });
}

/** Оплата называет то, что выбрал клиент, а не просто «Оплата». */
function titled(spec: BotSpec, pay: string, picked: string | undefined): BotSpec {
  const step = spec.steps[pay];
  const pick = picked ? spec.steps[picked] : undefined;
  if (step?.type !== "block" || pick?.type !== "pick") return spec;
  const title = same(spec, `{${pick.saveAs}.${pick.label}}`);
  return put(spec, pay, { ...step, params: { ...step.params, title } });
}

/** Вопросы и готовые ответы: клиент выбирает вопрос кнопкой. */
function answers(spec: BotSpec, o: AddOptions): BotSpec {
  const { spec: added, ids } = chain(spec, ["message"], o);
  const show = ids[0]!;
  const pick = freeId(added.steps, "step");
  const saveAs = freeId(usedVars(added), "faq");
  // Готовая схема начинается с пустого листа: имя свободно.
  const table = "faq";
  const t = (key: StarterKey) => starter(added, key);
  const row = (key: StarterKey) => ({
    question: starterOne(added, key),
    answer: starterOne(added, "faqAnswer"),
  });
  const hello = added.steps[added.start]!;
  const out: BotSpec = {
    ...added,
    tables: {
      ...added.tables,
      [table]: {
        label: t("faqTable"),
        fields: {
          question: { type: "text", label: t("faqQuestion"), required: true },
          answer: { type: "text", label: t("faqReply") },
        },
        rows: [row("faqPrice"), row("faqWhere")],
      },
    },
    steps: {
      ...added.steps,
      ...(hello.type === "message"
        ? {
            [added.start]: {
              ...hello,
              buttons: hello.buttons!.map((b) => (b.go === show ? { ...b, go: pick } : b)),
            },
          }
        : {}),
      [pick]: {
        type: "pick",
        text: t("faqChoose"),
        from: table,
        label: "question",
        saveAs,
        next: show,
      },
      [show]: {
        type: "message",
        text: same(added, `{${saveAs}.answer}`),
        buttons: [
          { text: t("faqMore"), go: pick },
          { text: t("toMenu"), go: added.start },
        ],
      },
    },
  };
  return label(out, pick, "goQuestion");
}

function form(spec: BotSpec, o: AddOptions): BotSpec {
  const { spec: made, ids } = chain(spec, ["form", "save", "notify_owner", "message"], o);
  const [first, save, , bye] = ids as [string, string, string, string];
  let out = made;
  const sheet = out.steps[first]!;
  const ask = sheet.type === "form" ? sheet.next : "";
  const question = out.steps[ask]!;
  if (question.type === "ask") out = put(out, ask, { ...question, text: starter(out, "needText") });
  out = put(out, bye, { ...out.steps[bye]!, text: starter(out, "requestDone") } as Step);
  // Вопрос владелец перепишет, а столбец заявок должен остаться понятным.
  const kept = out.steps[save]!;
  if (kept.type !== "save" || question.type !== "ask") return out;
  const field = Object.keys(kept.values).find((k) => kept.values[k] === `{${question.saveAs}}`);
  const table = out.tables[kept.table]!;
  if (!field) return out;
  return {
    ...out,
    tables: {
      ...out.tables,
      [kept.table]: {
        ...table,
        fields: {
          ...table.fields,
          [field]: { ...table.fields[field]!, label: starter(out, "needLabel") },
        },
      },
    },
  };
}

/** Рабочая схема под выбранные цели. Без целей — пустой лист. */
export function goalSpec(goals: readonly Goal[], o: TemplateOptions): BotSpec {
  let spec = templateSpec("blank", o);
  if (!goals.length) return spec;
  const want = new Set(goals);
  const hello = spec.steps[spec.start]!;
  const name = o.name.replace(/[{}‹›]/g, "").trim();
  if (hello.type === "message")
    spec = put(spec, spec.start, {
      ...hello,
      text: Object.fromEntries(
        Object.entries(starter(spec, name ? "menuHello" : "menuHelloPlain")).map(([l, v]) => [
          l,
          v!.replace("{0}", name),
        ]),
      ),
    });
  const pay = want.has("payment");
  for (const goal of ORDER.filter((g) => want.has(g))) {
    if (goal === "answers") spec = answers(spec, o);
    else if (goal === "form") spec = form(spec, o);
    else if (goal === "booking" || goal === "orders") {
      const kind = goal === "booking" ? "booking" : "shop";
      const made = chain(spec, pay ? [kind, "transfer"] : [kind], o);
      spec = pay ? titled(made.spec, made.ids[1]!, made.ids[0]) : made.spec;
    } else if (!want.has("booking") && !want.has("orders")) {
      const made = chain(spec, ["pick", "transfer"], o);
      spec = label(titled(made.spec, made.ids[1]!, made.ids[0]), made.ids[0]!, "goPay");
    }
  }
  return spec;
}

/** Один вопрос владельцу. at — все места, куда идёт один и тот же ответ. */
export type GuideItem =
  | { kind: "text"; about: "hello" | "ask" | "payTo" | "other"; step: string; at: Spot[] }
  | { kind: "table"; about: "services" | "products" | "faq" | "other"; step: string; table: string }
  | { kind: "hours"; about: "hours"; step: string };

export interface Spot {
  step: string;
  path: string[];
}

const BLANK = /‹[^›]*›/;
type Tree = Record<string, unknown>;
const isTree = (v: unknown): v is Tree => typeof v === "object" && v !== null;
const isLocal = (v: unknown): v is LocalText =>
  isTree(v) &&
  Object.keys(v).length > 0 &&
  Object.entries(v).every(
    ([k, x]) => (LANGUAGES as readonly string[]).includes(k) && typeof x === "string",
  );

function blankSpots(v: unknown, path: string[] = []): string[][] {
  if (isLocal(v)) return Object.values(v).some((x) => BLANK.test(x!)) ? [path] : [];
  if (!isTree(v)) return [];
  return Object.entries(v).flatMap(([k, x]) => blankSpots(x, [...path, k]));
}

const read = (spec: BotSpec, { step, path }: Spot): LocalText | undefined => {
  let at: unknown = spec.steps[step];
  for (const k of path) at = isTree(at) ? at[k] : undefined;
  return isLocal(at) ? at : undefined;
};

function write(v: unknown, path: string[], value: LocalText): unknown {
  const [k, ...rest] = path;
  if (k === undefined) return value;
  if (Array.isArray(v)) return v.map((x, i) => (String(i) === k ? write(x, rest, value) : x));
  return { ...(v as Tree), [k]: write((v as Tree)[k], rest, value) };
}

const ABOUT = { services: "services", products: "products", faq: "faq" } as const;

/** Что спросить у владельца и в каком порядке: приветствие, списки и цены, время, остальное. */
export function guideItems(spec: BotSpec): GuideItem[] {
  const out: GuideItem[] = [
    {
      kind: "text",
      about: "hello",
      step: spec.start,
      at: [{ step: spec.start, path: ["text"] }],
    },
  ];
  const steps = Object.entries(spec.steps);
  const byBot = filledByBot(spec);
  for (const [table, t] of Object.entries(spec.tables)) {
    if (byBot.has(table) || !t.rows) continue;
    const user = steps.find(
      ([, s]) =>
        ((s.type === "pick" || s.type === "cards") && s.from === table) ||
        (s.type === "block" && s.params?.table === table),
    );
    out.push({
      kind: "table",
      about: Object.hasOwn(ABOUT, table) ? ABOUT[table as keyof typeof ABOUT] : "other",
      step: user?.[0] ?? spec.start,
      table,
    });
  }
  for (const [id, s] of steps)
    if (s.type === "block" && s.block === "booking.slots")
      out.push({ kind: "hours", about: "hours", step: id });
  for (const [id, s] of steps) {
    if (s.type !== "form") continue;
    const ask = spec.steps[s.next];
    if (ask?.type === "ask")
      out.push({ kind: "text", about: "ask", step: id, at: [{ step: s.next, path: ["text"] }] });
  }
  const groups = new Map<string, Extract<GuideItem, { kind: "text" }>>();
  const taken = new Set(
    out.flatMap((x) => (x.kind === "text" ? x.at.map((a) => `${a.step}:${a.path.join()}`) : [])),
  );
  const payTo = ["params", "to"];
  for (const [id, s] of steps) {
    // Реквизиты спрашиваем и заполненные: в них ошибаются чаще всего.
    const paths = blankSpots(s);
    if (
      s.type === "block" &&
      s.block === "pay.transfer" &&
      isLocal(s.params?.to) &&
      !paths.some((p) => p.join() === payTo.join())
    )
      paths.push(payTo);
    for (const path of paths) {
      const spot = { step: id, path };
      if (taken.has(`${id}:${path.join()}`)) continue;
      const key = JSON.stringify(read(spec, spot));
      const known = groups.get(key);
      if (known) known.at.push(spot);
      else
        groups.set(key, {
          kind: "text",
          about:
            s.type === "block" && s.block === "pay.transfer" && path.at(-1) === "to"
              ? "payTo"
              : "other",
          step: id,
          at: [spot],
        });
    }
  }
  return [...out, ...groups.values()];
}

export const itemText = (
  spec: BotSpec,
  item: Extract<GuideItem, { kind: "text" }>,
  lang: Lang,
): string => read(spec, item.at[0]!)?.[lang] ?? "";

/**
 * Ответ на одном языке. Остальные языки повторяют основной, пока в них пусто или стоит тот же текст:
 * номер карты не нужно вписывать дважды, а написанный отдельно перевод не затирается.
 */
export function setItemText(
  spec: BotSpec,
  item: GuideItem,
  lang: Lang,
  value: string,
): BotSpec | null {
  if (item.kind !== "text" || !value.trim()) return null;
  const main = spec.bot.defaultLanguage;
  let out = spec;
  for (const spot of item.at) {
    const was = read(out, spot);
    if (!was) return null;
    const next = Object.fromEntries(
      Object.entries(was).map(([l, v]) => [
        l,
        l === lang || BLANK.test(v!) || (lang === main && v === was[lang]) ? value : v,
      ]),
    ) as LocalText;
    out = put(out, spot.step, write(out.steps[spot.step], spot.path, next) as Step);
  }
  return out;
}

const empty = (v: unknown) => v === null || v === undefined || v === "";

/** Отвечено ли: в тексте и в строках не осталось ‹пустых мест›, у каждой строки есть название. */
export function itemReady(spec: BotSpec, item: GuideItem): boolean {
  if (item.kind === "hours") return true;
  if (item.kind === "text")
    return item.at.every((a) => {
      const v = read(spec, a);
      return !!v && Object.values(v).every((x) => x!.trim() && !BLANK.test(x!));
    });
  const t = spec.tables[item.table];
  const [name] = Object.keys(t?.fields ?? {});
  return (
    !!name &&
    !!t?.rows?.length &&
    t.rows.every(
      (r) =>
        !empty(r[name]) && !Object.values(r).some((v) => typeof v === "string" && BLANK.test(v)),
    )
  );
}

/** Строки, которые завели и не заполнили, клиенту не нужны. Последняя остаётся. */
export function dropEmptyRows(spec: BotSpec, table: string): BotSpec {
  const t = spec.tables[table];
  if (!t?.rows) return spec;
  const kept = t.rows.filter((r) => !Object.values(r).every(empty));
  if (kept.length === t.rows.length || !kept.length) return spec;
  return { ...spec, tables: { ...spec.tables, [table]: { ...t, rows: kept } } };
}
