/** Что показать покупателю: товары модели, либо уже найденные по словам. */

export type SmartViewState = "idle" | "loading" | "ok" | "busy" | "none";

export function catalogSearchView<T>(
  word: readonly T[],
  smart: { state: SmartViewState; items: readonly T[] },
): { items: T[]; fromModel: boolean } {
  if (smart.state === "ok" && smart.items.length > 0)
    return { items: [...smart.items], fromModel: true };
  return { items: [...word], fromModel: false };
}
