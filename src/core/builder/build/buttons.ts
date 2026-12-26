import type { BotSpec, Button, Lang, LocalText, Step } from "../spec";
import { buttonRows, keepButtons, MAX_IN_ROW, packRows } from "../spec/buttons";
import {
  bareButton,
  forgetUnused,
  freeId,
  settleButtons,
  tidyPayments,
  usedVars,
  withoutButtons,
} from "./edit";
import { buttonVars, nextCondition, type ConditionChange } from "./settings";
import { starter } from "./starter";

/**
 * Кнопки сообщения руками: ряды, порядок, действие, вид, условие. Чистые функции, как в screen.ts:
 * старое описание не трогают, null — так нельзя.
 */

/** Под сообщением и в постоянном меню не больше 12 кнопок (так и в описании). */
export const MAX_BUTTONS = 12;

type Message = Extract<Step, { type: "message" }>;

const message = (spec: BotSpec, id: string): Message | null => {
  const step = spec.steps[id];
  return step?.type === "message" ? step : null;
};
const put = (spec: BotSpec, id: string, step: Step): BotSpec => ({
  ...spec,
  steps: { ...spec.steps, [id]: step },
});

/** Кнопки вместе с рядами; старые columns при этом уходят. */
function withRows(step: Message, rows: Button[][]): Message {
  const { columns: _, ...bare } = step;
  return { ...bare, buttons: packRows(rows) };
}

const change = (
  spec: BotSpec,
  id: string,
  i: number,
  fn: (b: Button) => Button,
): BotSpec | null => {
  const step = message(spec, id);
  if (!step?.buttons?.[i]) return null;
  return put(spec, id, { ...step, buttons: step.buttons.map((b, n) => (n === i ? fn(b) : b)) });
};

/** Новая кнопка встаёт над «Написать человеку»: разговор с человеком остаётся последним в меню. */
export function insertButton(spec: BotSpec, step: Message, button: Button): Button[] {
  const buttons = step.buttons ?? [];
  const last = buttons.at(-1);
  const human = last?.go !== undefined && spec.steps[last.go]?.type === "handoff";
  if (!buttons.some((b) => b.join !== undefined))
    return human ? [...buttons.slice(0, -1), button, last] : [...buttons, button];
  const rows = buttonRows(buttons);
  rows.splice(human ? -1 : rows.length, 0, [button]);
  return packRows(rows);
}

/* ─── Действие ────────────────────────────────────────────────────────────────────────── */

export type ButtonAction =
  | { kind: "go"; to: string }
  | { kind: "back" }
  | { kind: "url" | "app"; url: string }
  | { kind: "copy" | "share" };
export type ActionKind = ButtonAction["kind"];

export const actionOf = (b: Button): ActionKind =>
  b.app ? "app" : b.copy ? "copy" : b.share ? "share" : b.back ? "back" : b.url ? "url" : "go";

function withAction(spec: BotSpec, b: Button, a: ButtonAction): Button | null {
  const { set, ...bare } = bareButton(b);
  switch (a.kind) {
    case "go":
      return Object.hasOwn(spec.steps, a.to)
        ? { ...bare, go: a.to, ...(set ? { set } : {}) }
        : null;
    case "back":
      return { ...bare, back: true };
    case "url":
    case "app": {
      const url = a.url.trim();
      return /^https:\/\/\S+$/.test(url) && URL.canParse(url) ? { ...bare, [a.kind]: url } : null;
    }
    case "copy":
      return { ...bare, copy: b.copy ?? starter(spec, "copyText") };
    case "share":
      return { ...bare, share: b.share ?? starter(spec, "shareText") };
  }
}

/** Кнопки шага запоминают нажатие: имя ответа. null — не запоминают. */
export const remembers = (step: Step | undefined): string | null =>
  (step?.type === "message" && step.buttons?.find((b) => b.set)?.set?.as) || null;

/** Порядок после любой правки кнопок: ответ запоминают все кнопки с шагом, у сообщения есть выход. */
export function settleStep(before: BotSpec, after: BotSpec, id: string): BotSpec {
  const step = message(after, id);
  const was = before.steps[id];
  if (!step) return after;
  const as = remembers(was);
  const out = as ? put(after, id, marked(step, as)) : after;
  const settled = settleButtons(before, out, id);
  return tidyPayments(was ? forgetUnused(settled, was) : settled);
}

/** У каждой кнопки, которая ведёт в шаг, своя метка ответа. */
function marked(step: Message, as: string): Message {
  const taken: Record<string, true> = {};
  for (const b of step.buttons ?? []) if (b.go && b.set) taken[b.set.value] = true;
  const buttons = (step.buttons ?? []).map((b) => {
    if (!b.go || b.set) return b;
    const value = freeId(taken, "b");
    taken[value] = true;
    return { ...b, set: { as, value } };
  });
  return { ...step, buttons };
}

export function setButtonAction(
  spec: BotSpec,
  id: string,
  index: number,
  action: ButtonAction,
): BotSpec | null {
  const b = message(spec, id)?.buttons?.[index];
  const next = b && withAction(spec, b, action);
  const out = next && change(spec, id, index, () => next);
  return out ? settleStep(spec, out, id) : null;
}

/** Подпись, если владелец свою не написал. */
const USUAL = { back: "back", copy: "copy", share: "share" } as const;

/** Новая кнопка своим рядом. text null — обычная подпись этого действия («Назад», «Поделиться»). */
export function addButton(
  spec: BotSpec,
  id: string,
  text: LocalText | null,
  action: ButtonAction,
): { spec: BotSpec; index: number } | null {
  const step = message(spec, id);
  if (!step || (step.buttons?.length ?? 0) >= MAX_BUTTONS) return null;
  const usual =
    action.kind in USUAL
      ? starter(spec, USUAL[action.kind as keyof typeof USUAL])
      : action.kind === "go" && action.to === spec.start
        ? starter(spec, "toStart")
        : null;
  const words = text ?? usual;
  const button = words && withAction(spec, { text: words }, action);
  if (!button) return null;
  const buttons = insertButton(spec, step, button);
  const index = (step.buttons ?? []).length;
  const at = buttons.findIndex((b) => b.text === words);
  return {
    spec: settleStep(spec, put(spec, id, { ...step, buttons }), id),
    index: at < 0 ? index : at,
  };
}

export function removeButton(spec: BotSpec, id: string, index: number): BotSpec | null {
  const step = message(spec, id);
  if (!step?.buttons?.[index]) return null;
  const buttons = keepButtons(step.buttons, (_, i) => i !== index);
  if (!buttons.length) return forgetUnused(tidyPayments(withoutButtons(spec, id)), step);
  return settleStep(spec, put(spec, id, { ...step, buttons }), id);
}

/** Такая же кнопка следующим рядом. */
export function duplicateButton(
  spec: BotSpec,
  id: string,
  index: number,
): { spec: BotSpec; index: number } | null {
  const step = message(spec, id);
  const b = step?.buttons?.[index];
  if (!step?.buttons || !b || step.buttons.length >= MAX_BUTTONS) return null;
  const { set: _, ...copy } = b;
  const rows = buttonRows(step.buttons, step.columns);
  const at = rows.findIndex((row) => row.includes(b));
  rows.splice(at + 1, 0, [copy]);
  const index2 = rows.slice(0, at + 1).flat().length;
  return { spec: settleStep(spec, put(spec, id, withRows(step, rows)), id), index: index2 };
}

/* ─── Тексты и вид ────────────────────────────────────────────────────────────────────── */

export const setButtonText = (
  spec: BotSpec,
  id: string,
  index: number,
  lang: Lang,
  value: string,
  part: "text" | "copy" | "share" = "text",
): BotSpec | null => {
  const now = message(spec, id)?.buttons?.[index]?.[part];
  return now ? change(spec, id, index, (b) => ({ ...b, [part]: { ...now, [lang]: value } })) : null;
};

export const setButtonStyle = (
  spec: BotSpec,
  id: string,
  index: number,
  style: Button["style"] | null,
): BotSpec | null => change(spec, id, index, ({ style: _, ...b }) => (style ? { ...b, style } : b));

/** Эмодзи Premium перед подписью: его номер; пусто — убрать. */
export function setButtonIcon(
  spec: BotSpec,
  id: string,
  index: number,
  raw: string,
): BotSpec | null {
  const icon = raw.trim();
  if (icon && !/^\d{5,30}$/.test(icon)) return null;
  return change(spec, id, index, ({ icon: _, ...b }) => (icon ? { ...b, icon } : b));
}

/** Показывать кнопку только по условию; null — всегда. */
export function setButtonWhen(
  spec: BotSpec,
  id: string,
  index: number,
  next: ConditionChange | null,
): BotSpec | null {
  const now = message(spec, id)?.buttons?.[index]?.when;
  if (!next) return change(spec, id, index, ({ when: _, ...b }) => b);
  const when = nextCondition(buttonVars(spec, now), now, next);
  return when && change(spec, id, index, (b) => ({ ...b, when }));
}

/** Запоминать, какую кнопку нажал клиент: ответ годится для условий, текстов и таблицы. */
export function setRemember(spec: BotSpec, id: string, on: boolean): BotSpec | null {
  const step = message(spec, id);
  if (!step?.buttons?.some((b) => b.go)) return null;
  if (on) return put(spec, id, marked(step, remembers(step) ?? freeId(usedVars(spec), "choice")));
  const buttons = step.buttons.map(({ set: _, ...b }) => b);
  return forgetUnused(put(spec, id, { ...step, buttons }), step);
}

/* ─── Место ───────────────────────────────────────────────────────────────────────────── */

export type Side = "left" | "right" | "up" | "down";

/**
 * Сдвинуть кнопку. Влево и вправо — внутри ряда. Вверх и вниз — одна в ряду встаёт к соседнему
 * ряду, а из общего ряда выходит в свой. null — дальше некуда.
 */
export function moveIn<T>(rows: readonly T[][], index: number, side: Side): T[][] | null {
  const out = rows.map((row) => [...row]);
  let r = 0;
  let c = index;
  while (out[r] && c >= out[r]!.length) c -= out[r++]!.length;
  const row = out[r];
  if (!row) return null;
  if (side === "left" || side === "right") {
    const to = side === "left" ? c - 1 : c + 1;
    if (to < 0 || to >= row.length) return null;
    [row[c], row[to]] = [row[to]!, row[c]!];
    return out;
  }
  const step = side === "up" ? -1 : 1;
  const [b] = row.splice(c, 1);
  if (row.length) {
    out.splice(side === "up" ? r : r + 1, 0, [b!]);
    return out;
  }
  const next = out[r + step];
  if (!next) return null;
  if (next.length >= MAX_IN_ROW) {
    out.splice(r, 1);
    out.splice(r + step, 0, [b!]);
    return out;
  }
  if (side === "up") next.push(b!);
  else next.unshift(b!);
  out.splice(r, 1);
  return out;
}

/** Куда отпустили кнопку: рядом с другой (до или после неё) или своим рядом перед рядом row. */
export type Drop = { at: number; after: boolean } | { row: number };

export function dropIn<T>(rows: readonly T[][], index: number, to: Drop): T[][] | null {
  const flat = rows.flat();
  const b = flat[index];
  if (b === undefined) return null;
  const out = rows.map((row) => row.filter((x) => x !== b));
  if ("row" in to) {
    if (to.row < 0 || to.row > rows.length) return null;
    out.splice(to.row, 0, [b]);
  } else {
    const near = flat[to.at];
    if (near === undefined || near === b) return null;
    const row = out.find((x) => x.includes(near))!;
    if (row.length >= MAX_IN_ROW) return null;
    row.splice(row.indexOf(near) + (to.after ? 1 : 0), 0, b);
  }
  return out.filter((row) => row.length);
}

/** Переставить кнопку сообщения. Возвращает и её новое место: редактор держит её выбранной. */
export function moveButton(
  spec: BotSpec,
  id: string,
  index: number,
  to: Side | Drop,
): { spec: BotSpec; index: number } | null {
  const step = message(spec, id);
  const b = step?.buttons?.[index];
  if (!step?.buttons || !b) return null;
  const rows = buttonRows(step.buttons, step.columns);
  const next = typeof to === "string" ? moveIn(rows, index, to) : dropIn(rows, index, to);
  return next && { spec: put(spec, id, withRows(step, next)), index: next.flat().indexOf(b) };
}

/* ─── Постоянное меню ─────────────────────────────────────────────────────────────────── */

type MenuButton = NonNullable<BotSpec["menu"]>["buttons"][number];

const withMenu = (spec: BotSpec, buttons: MenuButton[]): BotSpec => {
  const { menu, ...bare } = spec;
  if (!buttons.length) return bare;
  return { ...bare, menu: { ...(menu ?? { text: starter(spec, "menuText") }), buttons } };
};

/** Новая кнопка меню; первая заводит и само меню. */
export function addMenuButton(spec: BotSpec, text: LocalText, go: string): BotSpec | null {
  const buttons = spec.menu?.buttons ?? [];
  if (buttons.length >= MAX_BUTTONS || !Object.hasOwn(spec.steps, go)) return null;
  // Нажатие приходит боту словами: две одинаковые подписи он бы не различил.
  const said = (t: LocalText) => Object.values(t).map((x) => x.trim());
  if (buttons.some((b) => said(b.text).some((x) => said(text).includes(x)))) return null;
  return withMenu(spec, packRows([...buttonRows(buttons), [{ text, go }]]));
}

export const removeMenuButton = (spec: BotSpec, index: number): BotSpec | null =>
  spec.menu?.buttons[index]
    ? withMenu(
        spec,
        keepButtons(spec.menu.buttons, (_, i) => i !== index),
      )
    : null;

export function moveMenuButton(
  spec: BotSpec,
  index: number,
  to: Side | Drop,
): { spec: BotSpec; index: number } | null {
  const b = spec.menu?.buttons[index];
  if (!spec.menu || !b) return null;
  const rows = buttonRows(spec.menu.buttons);
  const next = typeof to === "string" ? moveIn(rows, index, to) : dropIn(rows, index, to);
  return next && { spec: withMenu(spec, packRows(next)), index: next.flat().indexOf(b) };
}

export function setMenuButton(
  spec: BotSpec,
  index: number,
  next: { go: string } | { lang: Lang; value: string },
): BotSpec | null {
  if (!spec.menu?.buttons[index]) return null;
  if ("go" in next && !Object.hasOwn(spec.steps, next.go)) return null;
  return withMenu(
    spec,
    spec.menu.buttons.map((b, i) =>
      i !== index
        ? b
        : "go" in next
          ? { ...b, go: next.go }
          : { ...b, text: { ...b.text, [next.lang]: next.value } },
    ),
  );
}

/** Строка, с которой меню приходит, и подсказка в поле ввода (пустая уходит совсем). */
export function setMenuText(
  spec: BotSpec,
  part: "text" | "hint",
  lang: Lang,
  value: string,
): BotSpec | null {
  if (!spec.menu) return null;
  const { hint, ...menu } = spec.menu;
  if (part === "text")
    return { ...spec, menu: { ...spec.menu, text: { ...menu.text, [lang]: value } } };
  // Языки, где подсказка та же, идут следом: перевод владелец впишет потом.
  const was = hint?.[lang];
  const next: LocalText = Object.fromEntries(
    spec.bot.languages.map((l) => [
      l,
      l === lang || !hint || hint[l] === was ? value : (hint[l] ?? value),
    ]),
  );
  return {
    ...spec,
    menu: Object.values(next).some((x) => x?.trim()) ? { ...menu, hint: next } : menu,
  };
}
