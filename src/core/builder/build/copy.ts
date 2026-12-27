import { z } from "zod/v4";
import type { BotSpec, Lang, LocalText, Step } from "../spec";
import { freeId, home, setLink, stepLinks, tidyPayments, usedVars } from "./edit";
import { hasRoomForButton, NEW_BUTTON, type Added } from "./palette";
import { insertButton, settleStep } from "./buttons";
import { LANGUAGES, Step as StepSchema, Table } from "../spec/schema";
import { BUILTIN_VARS } from "../spec/validate";

/**
 * Копия шага или целой ветки: вставить рядом, в другое место, в другого бота. Кусок несёт с собой
 * всё, без чего не живёт: таблицы, метки, счётчики. Номера шагов и имена ответов при вставке
 * получают новые, поэтому копия вопроса не затирает ответ на первый.
 */
const Names = z.record(z.string(), z.string().max(40));
export const Clip = z.object({
  v: z.literal(1),
  /** Черновик, откуда скопировано: в нём же внешние переходы остаются на месте. */
  from: z.string().max(80),
  /** Магазин: загруженные файлы другому магазину не видны. */
  shop: z.string().max(80),
  title: z.string().max(80),
  root: z.string(),
  steps: z.record(z.string(), StepSchema),
  tables: z.record(z.string(), Table),
  tags: Names,
  counters: Names,
  notes: z.record(
    z.string(),
    z.object({ name: z.string().max(60).optional(), text: z.string().max(500).optional() }),
  ),
});
export type Clip = z.infer<typeof Clip>;

/** Длиннее ветки не копируем: столько шагов за раз никто не проверит глазами. */
export const MAX_CLIP = 60;

/** Шаги, куда попадают только через id: сам шаг и всё, что без него осиротеет. */
export function branchOf(spec: BotSpec, id: string): string[] {
  const walk = (from: string[], closed?: string) => {
    const seen = new Set<string>();
    const queue = from.filter((x) => x !== closed);
    for (let at = queue.pop(); at !== undefined; at = queue.pop()) {
      if (seen.has(at) || !Object.hasOwn(spec.steps, at)) continue;
      seen.add(at);
      for (const l of stepLinks(spec.steps[at]!)) if (l.to && l.to !== closed) queue.push(l.to);
    }
    return seen;
  };
  const other = walk(
    [
      spec.start,
      ...Object.values(spec.commands ?? {}),
      ...(spec.menu?.buttons ?? []).map((b) => b.go),
      ...(spec.words ?? []).map((w) => w.go),
      ...(spec.fallback ? [spec.fallback] : []),
      ...Object.values(spec.links ?? {}).map((l) => l.go),
    ],
    id,
  );
  return [id, ...[...walk([id])].filter((x) => x !== id && !other.has(x))];
}

const tableRefs = (step: Step): string[] => {
  if (step.type === "pick" || step.type === "cards") return step.from ? [step.from] : [];
  if (step.type === "save") return [step.table];
  if (step.type !== "block") return [];
  return Object.values(step.params ?? {}).filter((v): v is string => typeof v === "string");
};

/** null — такого шага нет или ветка слишком длинная. */
export function takeClip(
  spec: BotSpec,
  id: string,
  o: { branch: boolean; from: string; shop: string; title: string },
): Clip | null {
  if (!spec.steps[id]) return null;
  const ids = o.branch ? branchOf(spec, id) : [id];
  if (ids.length > MAX_CLIP) return null;
  const steps = Object.fromEntries(ids.map((x) => [x, spec.steps[x]!]));
  const need = new Set(Object.values(steps).flatMap(tableRefs));
  // Таблица тянет за собой те, на которые ссылается.
  for (const key of need)
    for (const f of Object.values(spec.tables[key]?.fields ?? {}))
      if (f.type === "ref" && f.ref) need.add(f.ref);
  const said = JSON.stringify(steps);
  const mentioned = (part: Record<string, string> | undefined) =>
    Object.fromEntries(
      Object.entries(part ?? {}).filter(([k]) => said.includes(`"${k}"`) || said.includes(`.${k}`)),
    );
  return {
    v: 1,
    from: o.from,
    shop: o.shop,
    title: o.title.slice(0, 80),
    root: id,
    steps,
    tables: Object.fromEntries(
      [...need].flatMap((k) => (spec.tables[k] ? [[k, spec.tables[k]]] : [])),
    ),
    tags: mentioned(spec.tags),
    counters: mentioned(spec.counters),
    notes: Object.fromEntries(
      ids.flatMap((x) => (spec.notes?.[x] ? [[x, spec.notes[x]] as const] : [])),
    ),
  };
}

const LANG = new Set<string>(LANGUAGES);
const isLocal = (v: object): v is LocalText => {
  const all = Object.entries(v);
  return all.length > 0 && all.every(([k, x]) => LANG.has(k) && typeof x === "string");
};

/** Тексты — на языки этого бота: чего нет, берём из имеющегося, владелец переведёт. */
function speak(text: LocalText, bot: BotSpec["bot"]): LocalText {
  const spare = text[bot.defaultLanguage] ?? Object.values(text).find(Boolean) ?? "";
  return Object.fromEntries(bot.languages.map((l: Lang) => [l, text[l] ?? spare]));
}

const VAR_KEYS = new Set(["var", "saveAs", "as", "service"]);

/** Переписывает имена ответов и языки во всём шаге. */
function rewrite(
  v: unknown,
  key: string,
  names: Map<string, string>,
  bot: BotSpec["bot"],
): unknown {
  if (typeof v === "string") {
    if (VAR_KEYS.has(key)) {
      const [name, ...rest] = v.split(".");
      return [names.get(name!) ?? name, ...rest].join(".");
    }
    return v.replace(/\{([a-z][a-z0-9_]*)/g, (all, name: string) =>
      names.has(name) ? `{${names.get(name)}` : all,
    );
  }
  if (Array.isArray(v)) return v.map((x) => rewrite(x, "", names, bot));
  if (typeof v !== "object" || v === null) return v;
  const out = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, rewrite(x, k, names, bot)]));
  return isLocal(out) ? speak(out, bot) : out;
}

/** Файлы другого магазина нам не открыть: шаг остаётся с текстом. */
function withoutUploads(step: Step): Step {
  const mine = (url: string | undefined) => !url?.startsWith("upload:");
  if (step.type === "message") {
    const { media, album, ...bare } = step;
    const kept = album?.filter((x) => mine(x.url));
    return {
      ...bare,
      ...(media && mine(media.url) ? { media } : {}),
      ...(kept && kept.length > 1 ? { album: kept } : {}),
    };
  }
  if (step.type === "cards" && step.items)
    return {
      ...step,
      items: step.items.map(({ photo, ...x }) => ({ ...x, ...(mine(photo) ? { photo } : {}) })),
    };
  return step;
}

/** Убирает из текстов ответы, которых в этом боте никто не спрашивает. */
function dropUnknown(v: unknown, known: (name: string) => boolean): unknown {
  if (typeof v === "string")
    return v.replace(
      /[ \t]?\{([a-z][a-z0-9_]*)(?:\.[a-z0-9_]+)?(?:\|[^{}]*)?\}/g,
      (all, name: string) => (known(name) ? all : ""),
    );
  if (Array.isArray(v)) return v.map((x) => dropUnknown(x, known));
  if (typeof v !== "object" || v === null) return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, dropUnknown(x, known)]));
}

/**
 * Вставить копию на выход slot шага after; прежнее продолжение идёт за ней. null — сюда нельзя.
 */
export function pasteClip(
  spec: BotSpec,
  clip: Clip,
  after: string,
  slot: string,
  here: { from: string; shop: string },
): Added | null {
  const from = spec.steps[after];
  const fresh = slot === NEW_BUTTON;
  const link = from && stepLinks(from).find((l) => l.slot === slot);
  if (!from || !clip.steps[clip.root] || (fresh ? !hasRoomForButton(from) : !link)) return null;
  const back = link?.to ? { spec, id: link.to } : home(spec, ...(fresh ? [] : [after]));
  const base = back.spec;

  const ids = new Map<string, string>();
  const taken: Record<string, unknown> = { ...base.steps };
  for (const id of Object.keys(clip.steps)) {
    const next = freeId(taken, "step");
    taken[next] = true;
    ids.set(id, next);
  }
  const names = new Map<string, string>();
  const vars: Record<string, true> = usedVars(base);
  for (const name of Object.keys(usedVars({ ...base, steps: clip.steps }))) {
    if (Object.hasOwn(vars, name)) names.set(name, freeId(vars, name.replace(/_\d+$/, "")));
    vars[names.get(name) ?? name] = true;
  }

  const same = clip.from === here.from;
  const steps = { ...base.steps };
  let last = ids.get(clip.root)!;
  let lastSlot = "next";
  let ended = false;
  const known = (name: string) =>
    Object.hasOwn(vars, name) || BUILTIN_VARS.has(name) || blockVars.has(name);
  const blockVars = new Set(
    [...Object.values(base.steps), ...Object.values(clip.steps)].flatMap((s) =>
      s.type === "block"
        ? [
            typeof s.params?.saveAs === "string" ? s.params.saveAs : "",
            {
              "seats.pick": "seats",
              "quiz.run": "quiz",
              "ticket.issue": "ticket",
              "pay.terms": "bill",
              "gift.issue": "gift",
            }[s.block] ?? "",
            s.block.startsWith("pay.") ? "invoice" : s.block.startsWith("invite.") ? "invite" : "",
          ]
        : [],
    ),
  );
  for (const [id, was] of Object.entries(clip.steps)) {
    const mine = ids.get(id)!;
    let step = rewrite(was, "", names, base.bot) as Step;
    if (step.type === "notify_owner" && step.photo) {
      const photo = names.get(step.photo) ?? step.photo;
      const { photo: _, ...bare } = step;
      step = known(photo) ? { ...step, photo } : bare;
    }
    if (clip.shop !== here.shop) step = withoutUploads(step);
    if (!same) step = dropUnknown(step, known) as Step;
    for (const l of stepLinks(was)) {
      if (!l.to) continue;
      const inner = ids.get(l.to);
      const outer = same && Object.hasOwn(base.steps, l.to) && Object.keys(clip.steps).length > 1;
      const to = inner ?? (outer ? l.to : back.id);
      if (!inner && !outer && !ended) {
        ended = true;
        [last, lastSlot] = [mine, l.slot];
      }
      step = setLink(step, l.slot, to);
    }
    steps[mine] = step;
  }
  const root = ids.get(clip.root)!;
  const step = clip.steps[clip.root]!;
  const title = step.type === "message" && step.buttons?.[0]?.text;
  const label = speak(
    title || ("text" in step && step.text) || { [base.bot.defaultLanguage]: clip.title },
    base.bot,
  );
  const short = Object.fromEntries(
    Object.entries(label).map(([l, v]) => [
      l,
      (v ?? "")
        .replace(/\{[^}]*\}|[*_~`]/g, "")
        .split("\n")[0]!
        .trim()
        .slice(0, 30) || clip.title,
    ]),
  );
  steps[after] =
    fresh && from.type === "message"
      ? { ...from, buttons: insertButton(spec, from, { text: short, go: root }) }
      : setLink(from, slot, root);

  const tables = { ...base.tables };
  for (const [key, t] of Object.entries(clip.tables)) {
    const has = tables[key];
    const table = rewrite(t, "", new Map(), base.bot) as typeof t;
    tables[key] = has ? { ...has, fields: { ...table.fields, ...has.fields } } : table;
  }
  const merge = (a: Record<string, string> | undefined, b: Record<string, string>) => {
    const all = { ...b, ...a };
    return Object.keys(all).length ? all : undefined;
  };
  const [tags, counters] = [merge(base.tags, clip.tags), merge(base.counters, clip.counters)];
  const notes = {
    ...base.notes,
    ...Object.fromEntries(Object.entries(clip.notes).map(([id, n]) => [ids.get(id)!, n])),
  };
  const out: BotSpec = {
    ...base,
    steps,
    tables,
    ...(tags ? { tags } : {}),
    ...(counters ? { counters } : {}),
    ...(Object.keys(notes).length ? { notes } : {}),
  };
  return {
    id: root,
    last,
    lastSlot,
    spec: tidyPayments(slot.startsWith("button:") ? settleStep(spec, out, after) : out),
  };
}
