import { allVars, type VarInfo } from "./build/vars";
import { createEngine, type BotStore, type Outbox, type Row, type Vars } from "./engine";
import type { BotSpec, Lang } from "./spec";

/** Ответ клиента так, как его читает человек: вопрос из описания и слова вместо кодов. */
export interface Answer {
  about: Pick<VarInfo, "ref" | "label" | "key">;
  /** Пусто — прислан файл или место, они видны в переписке. */
  text: string;
}

/** Что бот знает о клиенте, в порядке разговора. Служебное и пустое не показываем. */
export function answersOf(spec: BotSpec, vars: Vars, lang: Lang): Answer[] {
  // Слова подставляет сам движок: наружу он здесь ничего не отправляет и базу не читает.
  const { worded } = createEngine({ spec, store: {} as BotStore, outbox: {} as Outbox });
  const human = worded(vars, lang, true);
  return allVars(spec).flatMap(({ ref, label, key }) => {
    const [name, field] = ref.split(".") as [string, string?];
    if (vars[name] === undefined || vars[name] === null) return [];
    const whole = human[name];
    const row = typeof whole === "object" && whole !== null ? (whole as Row) : null;
    const value = field ? (row?.[field] ?? null) : row ? (row._text ?? row.address ?? "") : whole;
    if (value === null || value === undefined || (value === "" && field)) return [];
    if (typeof value === "object") return [];
    return [{ about: { ref, label, key }, text: String(value) }];
  });
}
