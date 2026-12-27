import type { RowQuery } from "@/app/admin/builder-rows.server";

/** Отбор строк в адресе выгрузки: Excel получает то же, что на экране. */
export type RowFilter = Pick<RowQuery, "q" | "where" | "sort">;

const NAME = /^[a-z][a-z0-9_]{0,39}$/;

export function exportUrl(table: string, f: RowFilter): string {
  const p = new URLSearchParams({ table });
  if (f.q) p.set("q", f.q);
  for (const [k, v] of Object.entries(f.where ?? {})) p.set(`w.${k}`, v);
  return `/api/admin/export/builder?${p}`;
}

export function rowQueryOf(p: URLSearchParams): RowFilter {
  const where: Record<string, string> = {};
  for (const [k, v] of p)
    if (k.startsWith("w.") && NAME.test(k.slice(2)) && /^[\w-]{0,60}$/.test(v))
      where[k.slice(2)] = v;
  const q = p.get("q")?.slice(0, 100);
  return { ...(q ? { q } : {}), ...(Object.keys(where).length ? { where } : {}) };
}
