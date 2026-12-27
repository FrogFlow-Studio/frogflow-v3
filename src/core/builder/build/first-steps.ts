import type { BotSpec } from "../spec";
import { blanks } from "./edit";

export const FIRST_STEPS = ["add", "fill", "try", "telegram", "launch"] as const;
export type FirstStep = (typeof FIRST_STEPS)[number];

/** Бот, в котором кроме приветствия и связи с человеком ничего нет. */
export const isBlankBot = (spec: BotSpec) =>
  Object.values(spec.steps).every((x) => x.type === "message" || x.type === "handoff") &&
  Object.keys(spec.steps).length <= 2;

/**
 * Путь первой сборки: что уже сделано, видно по самому боту, а не по отметкам. Заполнять нечего,
 * пока нет ни одного своего шага: на пустом листе второй пункт не должен стоять готовым.
 */
export function firstSteps(
  spec: BotSpec,
  o: { tried: boolean; telegram: boolean; live: boolean },
): Array<{ key: FirstStep; done: boolean }> {
  const added = !isBlankBot(spec);
  const gaps = blanks(spec);
  const done: Record<FirstStep, boolean> = {
    add: added,
    fill: added && !gaps.steps.length && !gaps.tables.length,
    try: o.tried,
    telegram: o.telegram,
    launch: o.live,
  };
  return FIRST_STEPS.map((key) => ({ key, done: done[key] }));
}
