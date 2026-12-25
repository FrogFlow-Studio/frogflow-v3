import type { BotSpec, FieldType, Lang, LocalText, Step } from "../spec";
import { filledByBot, freeId, retarget } from "./edit";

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

export function setButtonText(
  spec: BotSpec,
  id: string,
  index: number,
  lang: Lang,
  value: string,
): BotSpec | null {
  const step = spec.steps[id];
  const button = step?.type === "message" ? step.buttons?.[index] : undefined;
  if (step?.type !== "message" || !button) return null;
  const buttons = step.buttons!.map((b, i) =>
    i === index ? { ...b, text: { ...b.text, [lang]: value } } : b,
  );
  return put(spec, id, { ...step, buttons });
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

/** В Telegram под сообщением не больше 12 кнопок (так и в описании). */
export const MAX_BUTTONS = 12;

export function addButton(spec: BotSpec, id: string, text: LocalText, go: string): BotSpec | null {
  const step = spec.steps[id];
  if (step?.type !== "message" || !Object.hasOwn(spec.steps, go)) return null;
  const buttons = step.buttons ?? [];
  if (buttons.length >= MAX_BUTTONS) return null;
  return put(spec, id, { ...step, buttons: [...buttons, { text, go }] });
}

export function removeButton(spec: BotSpec, id: string, index: number): BotSpec | null {
  const step = spec.steps[id];
  if (step?.type !== "message" || !step.buttons?.[index]) return null;
  const buttons = step.buttons.filter((_, i) => i !== index);
  const { buttons: _, ...bare } = step;
  // Без кнопок и без продолжения клиент упёрся бы в тупик: ведём его в начало.
  if (!buttons.length) return put(spec, id, bare.next ? bare : { ...bare, next: spec.start });
  return put(spec, id, { ...step, buttons });
}

type Cell = string | number | boolean | null;

/** Значение ячейки по типу поля. undefined — так записать нельзя (буквы в цене). */
function cellValue(type: FieldType, raw: string): Cell | undefined {
  const v = raw.trim();
  if (!v) return null;
  if (type === "number" || type === "money") {
    const n = Number(v.replace(/[\s\u00a0]/g, "").replace(",", "."));
    return Number.isFinite(n) ? n : undefined;
  }
  if (type === "bool") return ["1", "да", "yes", "true", "иә", "ha"].includes(v.toLowerCase());
  return v;
}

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
  const value = cellValue(f.type, raw);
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

export function removeRow(spec: BotSpec, key: string, row: number): BotSpec | null {
  const table = ownerTable(spec, key);
  if (!table?.rows?.[row]) return null;
  return withRows(
    spec,
    key,
    table.rows.filter((_, i) => i !== row),
  );
}

const usedVars = (spec: BotSpec): Record<string, true> =>
  Object.fromEntries(
    Object.values(spec.steps).flatMap((s) =>
      "saveAs" in s && s.saveAs ? [[s.saveAs, true as const]] : [],
    ),
  );

/**
 * Новый столбец. В таблицу владельца — пустой у каждой строки. В таблицу, которую пишет бот,
 * — только вместе с вопросом (ask): бот задаёт его перед каждой записью в эту таблицу и пишет
 * ответ в столбец. Без вопроса такой столбец навсегда остался бы пустым.
 */
export function addColumn(
  spec: BotSpec,
  key: string,
  label: string,
  type: Exclude<FieldType, "ref">,
  ask?: string,
): { spec: BotSpec; key: string; ask?: string } | null {
  const table = spec.tables[key];
  if (!table || !label.trim()) return null;
  const field = freeId(table.fields, "col");
  let out: BotSpec = {
    ...spec,
    tables: {
      ...spec.tables,
      [key]: {
        ...table,
        fields: { ...table.fields, [field]: { type, label: everyLang(spec, label.trim()) } },
        ...(table.rows ? { rows: table.rows.map((r) => ({ ...r, [field]: null })) } : {}),
      },
    },
  };
  if (!filledByBot(spec).has(key)) return { spec: out, key: field };
  const saves = Object.entries(spec.steps).filter(([, s]) => s.type === "save" && s.table === key);
  if (!ask?.trim() || !saves.length) return null;
  const input =
    type === "phone"
      ? "phone"
      : type === "number" || type === "money"
        ? "number"
        : type === "date"
          ? "date"
          : "text";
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
      saveAs,
      next: saveId,
    });
    if (save.type === "save")
      out = put(out, saveId, { ...save, values: { ...save.values, [field]: `{${saveAs}}` } });
  }
  return { spec: out, key: field, ...(first ? { ask: first } : {}) };
}
