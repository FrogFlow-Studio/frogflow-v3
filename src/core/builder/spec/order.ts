import type { BotSpec } from "./schema";

/**
 * База хранит описание в jsonb и ключи в нём переставляет: сперва короткие, потом по алфавиту.
 * А порядок столбцов, пунктов меню и шагов задал владелец. Поэтому рядом с описанием лежит
 * order: путь и ключи по порядку. Описания, записанные раньше, читаются как были.
 */
type Order = Record<string, string[]>;
type Rec = Record<string, unknown>;

const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);

/** Места, где порядок ключей видит человек. */
function* places(spec: Rec): Generator<[path: string, holder: Rec, key: string]> {
  for (const key of ["tables", "steps", "commands", "tags", "counters"])
    if (isRec(spec[key])) yield [key, spec, key];
  for (const [id, table] of Object.entries(isRec(spec.tables) ? spec.tables : {}))
    if (isRec(table) && isRec(table.fields)) yield [`tables.${id}`, table, "fields"];
  for (const [id, step] of Object.entries(isRec(spec.steps) ? spec.steps : {}))
    if (isRec(step) && isRec(step.values)) yield [`steps.${id}`, step, "values"];
}

export function toStored(spec: BotSpec): BotSpec & { order: Order } {
  const order: Order = {};
  for (const [path, holder, key] of places(spec as unknown as Rec))
    order[path] = Object.keys(holder[key] as Rec);
  return { ...spec, order };
}

export function fromStored(stored: unknown): unknown {
  if (!isRec(stored) || !isRec(stored.order)) return stored;
  const { order, ...spec } = structuredClone(stored);
  for (const [path, holder, key] of [...places(spec)]) {
    const keys = (order as Order)[path];
    if (!Array.isArray(keys)) continue;
    const from = holder[key] as Rec;
    const sorted: Rec = {};
    for (const k of [...keys.filter((x) => Object.hasOwn(from, x)), ...Object.keys(from)])
      sorted[k] = from[k];
    holder[key] = sorted;
  }
  return spec;
}
