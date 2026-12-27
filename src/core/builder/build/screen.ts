import type { BotSpec, FieldType, Lang, LocalText, Step } from "../spec";
import type { AskInput } from "../spec/answers";
import { readCell } from "../spec/cells";
import { newField } from "./columns";
import { filledByBot, freeId, retarget, usedVars } from "./edit";

/**
 * Правки, которые экран конструктора делает руками: тексты, кнопки, строки и столбцы таблиц.
 * Чистые функции, как в edit.ts: старое описание не трогают, null — так изменить нельзя.
 * На сервер уходит только разница (diffSpec), там правку проверяют заново.
 */

const put = (spec: BotSpec, id: string, step: Step): BotSpec => ({
  ...spec,
  steps: { ...spec.steps, [id]: step },
});

/** Одинаковый текст на всех языках бота: владелец пишет на одном, остальные поправит потом. */
export const everyLang = (spec: BotSpec, value: string): LocalText =>
  Object.fromEntries(spec.bot.languages.map((l) => [l, value]));

/** Текст шага на одном языке. */
export function setText(spec: BotSpec, id: string, lang: Lang, value: string): BotSpec | null {
  const step = spec.steps[id];
  if (!step || !("text" in step)) return null;
  return put(spec, id, { ...step, text: { ...step.text, [lang]: value } } as Step);
}

/** Вариант ответа: кнопка вопроса с выбором или строка опроса. */
export function setChoiceText(
  spec: BotSpec,
  id: string,
  index: number,
  lang: Lang,
  value: string,
): BotSpec | null {
  const step = spec.steps[id];
  const rename = <T extends { text: LocalText }>(xs: T[]) =>
    xs.map((x, i) => (i === index ? { ...x, text: { ...x.text, [lang]: value } } : x));
  if (step?.type === "ask" && step.choices?.[index])
    return put(spec, id, { ...step, choices: rename(step.choices) });
  if (step?.type === "poll" && step.options[index])
    return put(spec, id, { ...step, options: rename(step.options) });
  return null;
}

type Cell = string | number | boolean | null;

/** Таблица, которую ведёт владелец (услуги, события): её строки лежат в описании. */
const ownerTable = (spec: BotSpec, key: string) =>
  spec.tables[key] && !filledByBot(spec).has(key) ? spec.tables[key] : undefined;

const withRows = (spec: BotSpec, key: string, rows: Array<Record<string, Cell>>): BotSpec => ({
  ...spec,
  tables: { ...spec.tables, [key]: { ...spec.tables[key]!, rows } },
});

export function setCell(
  spec: BotSpec,
  key: string,
  row: number,
  field: string,
  raw: string,
): BotSpec | null {
  const table = ownerTable(spec, key);
  const f = table?.fields[field];
  const rows = table?.rows ?? [];
  if (!table || !f || !rows[row]) return null;
  const value = readCell(f, raw);
  if (value === undefined) return null;
  return withRows(
    spec,
    key,
    rows.map((r, i) => (i === row ? { ...r, [field]: value } : r)),
  );
}

export function addRow(spec: BotSpec, key: string): BotSpec | null {
  const table = ownerTable(spec, key);
  if (!table) return null;
  const empty = Object.fromEntries(Object.keys(table.fields).map((f) => [f, null]));
  return withRows(spec, key, [...(table.rows ?? []), empty]);
}

/** Сколько строк держит своя таблица: больше боту незачем носить с собой в описании. */
export const OWNER_ROWS = 500;

/** Строки из файла в конец таблицы; пустые строки, заведённые заранее, уходят. */
export function addRows(
  spec: BotSpec,
  key: string,
  rows: Array<Record<string, Cell>>,
): BotSpec | null {
  const table = ownerTable(spec, key);
  if (!table) return null;
  const empty = Object.fromEntries(Object.keys(table.fields).map((f) => [f, null]));
  const kept = (table.rows ?? []).filter((r) => Object.values(r).some((v) => v !== null));
  const next = [...kept, ...rows.map((r) => ({ ...empty, ...r }))];
  return next.length > OWNER_ROWS ? null : withRows(spec, key, next);
}

export function removeRow(spec: BotSpec, key: string, row: number): BotSpec | null {
  const table = ownerTable(spec, key);
  if (!table?.rows?.[row]) return null;
  return withRows(
    spec,
    key,
    table.rows.filter((_, i) => i !== row),
  );
}

/** Каким вопросом бот наполняет столбец. Статус, расчёт и связь вопросом не наполняются. */
export const ASKED: Partial<Record<FieldType, AskInput>> = {
  text: "text",
  number: "number",
  money: "number",
  phone: "phone",
  date: "date",
  datetime: "text",
  bool: "text",
  list: "choice",
  tag: "many",
  photo: "photo",
  file: "file",
  link: "text",
};

/**
 * Новый столбец. В таблицу владельца — пустой у каждой строки. В таблицу, которую пишет бот,
 * — вместе с вопросом (ask): бот задаёт его перед каждой записью в эту таблицу и пишет ответ в
 * столбец. Без вопроса столбец заполняет сам владелец в разделе «Данные».
 */
export function addColumn(
  spec: BotSpec,
  key: string,
  label: string,
  type: FieldType,
  ask?: string,
  ref?: string,
): { spec: BotSpec; key: string; ask?: string } | null {
  const table = spec.tables[key];
  if (!table || !label.trim()) return null;
  const field = freeId(table.fields, "col");
  const made = newField(spec, type, everyLang(spec, label.trim()), table, ref);
  if (!made) return null;
  let out: BotSpec = {
    ...spec,
    tables: {
      ...spec.tables,
      [key]: {
        ...table,
        fields: { ...table.fields, [field]: made },
        ...(table.rows ? { rows: table.rows.map((r) => ({ ...r, [field]: null })) } : {}),
      },
    },
  };
  if (!filledByBot(spec).has(key) || !ask?.trim() || !ASKED[type]) return { spec: out, key: field };
  const saves = Object.entries(spec.steps).filter(([, s]) => s.type === "save" && s.table === key);
  if (!saves.length) return null;
  const input = ASKED[type]!;
  let first: string | undefined;
  for (const [saveId, save] of saves) {
    const askId = freeId(out.steps, "ask");
    const saveAs = freeId(usedVars(out), field);
    first ??= askId;
    out = retarget(out, saveId, askId);
    out = put(out, askId, {
      type: "ask",
      text: everyLang(spec, ask.trim()),
      input,
      ...(made.options
        ? { choices: made.options.map(({ value, text }) => ({ value, text })) }
        : {}),
      saveAs,
      next: saveId,
    });
    if (save.type === "save")
      out = put(out, saveId, { ...save, values: { ...save.values, [field]: `{${saveAs}}` } });
  }
  return { spec: out, key: field, ...(first ? { ask: first } : {}) };
}
