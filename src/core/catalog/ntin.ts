import type { TenantContext } from "@/core/tenant/resolve.server";
import { chunksOf } from "@/lib/in-chunks";
import { getSettingsStrict } from "@/core/settings/settings";
import { serverFailure } from "@/lib/server-failure";
import { normalizeNtin, NTIN_PREFIX, ntinKey } from "./ntin-pure";

export { normalizeNtin, NTIN_PREFIX, ntinKey } from "./ntin-pure";

/**
 * НТИН товара (национальный каталог товаров Казахстана) — для фискального
 * чека и счёта Kaspi Pay. Своей колонки у товара нет (схема не меняется):
 * значение лежит в app_settings под ключом `ntin:<id товара>`. Только у
 * физических товаров: цифровой фискальным НТИН не маркируется.
 */

/** НТИН товаров одним чтением на пачку; нет записи — товара нет в ответе. */
export async function loadNtins(
  ctx: TenantContext,
  productIds: readonly (string | null | undefined)[],
): Promise<Map<string, string>> {
  const ids = [...new Set(productIds.filter((x): x is string => Boolean(x)))];
  const out = new Map<string, string>();
  for (const chunk of chunksOf(ids)) {
    const values = await getSettingsStrict(ctx, chunk.map(ntinKey));
    for (const [key, value] of Object.entries(values)) {
      const ntin = normalizeNtin(value);
      if (ntin) out.set(key.slice(NTIN_PREFIX.length), ntin);
    }
  }
  return out;
}

export async function loadNtin(ctx: TenantContext, productId: string): Promise<string | null> {
  return (await loadNtins(ctx, [productId])).get(productId) ?? null;
}

/**
 * Записать или стереть НТИН товара. Пусто — стереть. Неверный формат сюда не
 * доходит: форму проверяет сервер (normalizeNtin) до записи.
 */
export async function saveNtin(
  ctx: TenantContext,
  productId: string,
  ntin: string | null,
): Promise<void> {
  const key = ntinKey(productId);
  if (!ntin) {
    const { error } = await ctx.db.from("app_settings").delete().eq("key", key);
    if (error) throw serverFailure(`НТИН товара: не стёрт: ${error.message}`);
    return;
  }
  const { error } = await ctx.db
    .from("app_settings")
    .upsert(
      { bot_id: ctx.tenant.id, key, value: ntin, updated_at: new Date().toISOString() },
      { onConflict: "bot_id,key" },
    );
  if (error) throw serverFailure(`НТИН товара: не записан: ${error.message}`);
}
