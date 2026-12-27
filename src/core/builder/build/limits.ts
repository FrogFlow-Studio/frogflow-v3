import type { BotSpec } from "../spec";
import { OWNER_ROWS } from "./screen";

/**
 * Пределы одного бота. Они технические, не тарифные: описание читается целиком на каждое
 * сообщение клиента, а страница правит его целиком в памяти. Клиентов, заявок, заказов и ответов
 * это не касается: их бот пишет в базу, и предела у них нет.
 */
export const LIMITS = { steps: 300, tables: 30, rows: OWNER_ROWS, size: 300_000 } as const;
export type LimitKey = keyof typeof LIMITS;

export function usage(spec: BotSpec): Record<LimitKey, number> {
  const tables = Object.values(spec.tables);
  return {
    steps: Object.keys(spec.steps).length,
    tables: tables.length,
    rows: Math.max(0, ...tables.map((t) => t.rows?.length ?? 0)),
    size: JSON.stringify(spec).length,
  };
}

/**
 * Во что упёрлась правка. Предел держит только рост: бот, который уже больше, можно править и
 * уменьшать, иначе владелец не смог бы из него выйти.
 */
export function overLimit(before: BotSpec, after: BotSpec): LimitKey | null {
  const [a, b] = [usage(before), usage(after)];
  return (Object.keys(LIMITS) as LimitKey[]).find((k) => b[k] > LIMITS[k] && b[k] > a[k]) ?? null;
}
