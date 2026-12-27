import type { BlockContext, BotStore, Row } from "../types";

/**
 * Остатки. В столбце товара лежит, сколько штук завезли всего; каждая проданная штука занимает
 * свой ключ stock:<таблица>:<строка>:<номер>, поэтому последнюю получает только один покупатель.
 * Отмена заказа освобождает его ключи, и штука снова в продаже.
 */
const PREFIX = "stock:";

/** Сколько завезли; null — остаток не ведётся (клетка пустая). */
export function stockOf(row: Row, field: string | null): number | null {
  if (!field) return null;
  const v = row[field];
  if (v === null || v === undefined || v === "") return null;
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.max(0, n) : null;
}

/** Номера проданных штук по строкам таблицы. */
export async function soldUnits(
  store: Pick<BotStore, "claimedKeys">,
  table: string,
  row = "",
): Promise<Map<string, Set<number>>> {
  const out = new Map<string, Set<number>>();
  const prefix = `${PREFIX}${table}:${row && `${row}:`}`;
  for (const key of await store.claimedKeys(prefix)) {
    const [id, n] = key.slice(`${PREFIX}${table}:`.length).split(":");
    if (!id || !n) continue;
    out.set(id, (out.get(id) ?? new Set()).add(Number(n)));
  }
  return out;
}

/** Осталось в продаже. Продали больше, чем указано теперь, значит ничего не осталось. */
export const leftOf = (total: number, sold: Set<number> | undefined) =>
  Math.max(0, total - (sold?.size ?? 0));

/**
 * Занимает qty штук. Не хватило: возвращает занятое обратно и говорит, сколько осталось.
 * Успешные ключи помнит effects.claimed: если событие не сохранится, движок их отпустит.
 */
export async function takeUnits(
  ctx: BlockContext,
  table: string,
  id: string,
  qty: number,
  total: number,
): Promise<{ keys: string[] } | { left: number }> {
  const me = ctx.conv.chatId;
  const sold = (await soldUnits(ctx.store, table, id)).get(id) ?? new Set<number>();
  const free = leftOf(total, sold);
  if (free < qty) return { left: free };
  const keys: string[] = [];
  // Номера идут дальше total, если раньше завозили больше: важно число занятых, а не номер.
  for (let n = 1; keys.length < qty && n <= total + sold.size; n++) {
    if (sold.has(n)) continue;
    const key = `${PREFIX}${table}:${id}:${n}`;
    // Чужое и своё из соседнего нажатия одинаково заняты: «mine» здесь не наша штука.
    if ((await ctx.store.claim(key, me)) !== "claimed") {
      sold.add(n);
      if (leftOf(total, sold) - keys.length < qty - keys.length) break;
      continue;
    }
    keys.push(key);
    ctx.effects.claimed.push(key);
  }
  if (keys.length === qty) return { keys };
  await giveBack(ctx, keys);
  return { left: leftOf(total, (await soldUnits(ctx.store, table, id)).get(id)) };
}

export async function giveBack(ctx: BlockContext, keys: string[]) {
  for (const key of keys) await ctx.store.release(key, ctx.conv.chatId);
  ctx.effects.claimed = ctx.effects.claimed.filter((k) => !keys.includes(k));
}

/** Штуки заказа из его строки. */
export function unitsOf(row: Row): string[] {
  try {
    const v: unknown = JSON.parse(String(row.units ?? "[]"));
    return Array.isArray(v) ? v.filter((k): k is string => String(k).startsWith(PREFIX)) : [];
  } catch {
    return [];
  }
}
