import type { CatalogEntry } from "@/core/assistant/agent/catalog-types";
import { serverFailure } from "@/lib/server-failure";
import { LOADERS } from "./catalog.gen";

type ServerFn = (opts: { data?: unknown }) => Promise<unknown>;

/**
 * Вызов серверной функции панели изнутри запроса помощника. Это та же функция,
 * что вызывает браузер: её прослойки (журнал команды, перевод ошибок) и гвард
 * видят ту же сессию, поэтому роль и магазин — того, кто пишет помощнику.
 */
export async function invokeEntry(entry: CatalogEntry, data: unknown): Promise<unknown> {
  const load = LOADERS[entry.file];
  if (!load) throw serverFailure(`assistant: нет модуля ${entry.file}`);
  const mod = await load();
  const fn = mod[entry.name];
  if (typeof fn !== "function") throw serverFailure(`assistant: нет функции ${entry.name}`);
  return (fn as ServerFn)(data === undefined ? {} : { data });
}
