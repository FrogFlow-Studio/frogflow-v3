import type { TenantContext } from "@/core/tenant/resolve.server";
import { smartSearchEnabled, smartSearchProductIds } from "./smart.server";

/**
 * Текстовый поиск покупателя, если умный поиск включён.
 * Сначала модель; без товаров — оставить поиск по словам.
 * «off» — поиск выключен (квота не тратится). «busy» — кулдаун, дневной
 * счётчик или предел долларов. «failed» — пустой баланс, сбой или пустой ответ.
 */
export type SmartFirst =
  { ok: false; reason: "off" | "busy" | "failed" } | { ok: true; ids: string[] };

export async function smartSearchFirst(
  ctx: TenantContext,
  query: string,
  consume: () => Promise<boolean>,
): Promise<SmartFirst> {
  if (!(await smartSearchEnabled(ctx))) return { ok: false, reason: "off" };
  if (!(await consume())) return { ok: false, reason: "busy" };
  try {
    const ids = await smartSearchProductIds(ctx, query);
    if (!ids?.length) return { ok: false, reason: "failed" };
    return { ok: true, ids };
  } catch (e) {
    console.error(`[smart-search:${ctx.tenant.id}]`, e);
    return { ok: false, reason: "failed" };
  }
}
