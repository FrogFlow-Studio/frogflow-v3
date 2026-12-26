import type { TenantContext } from "@/core/tenant/resolve.server";
import { getSettingsStrict, getSettingStrict, setSetting } from "@/core/settings/settings";
import { chunksOf } from "@/lib/in-chunks";
import {
  EMPTY_MATERIAL_META,
  materialMetaKey,
  parseMaterialMeta,
  serializeMaterialMeta,
  type MaterialMeta,
} from "./material-meta";

/**
 * Привязка файлов к вариантам и описания (core/catalog/material-meta).
 * Чтение строгое: не прочиталось — сбой, а не «все файлы для всех вариантов»
 * (иначе покупатель «1 класса» получил бы и файлы «2 класса»).
 */
export async function getMaterialMeta(
  ctx: TenantContext,
  productId: string,
): Promise<MaterialMeta> {
  return parseMaterialMeta(await getSettingStrict(ctx, materialMetaKey(productId)));
}

export async function loadMaterialMeta(
  ctx: TenantContext,
  productIds: readonly string[],
): Promise<Map<string, MaterialMeta>> {
  const out = new Map<string, MaterialMeta>();
  const ids = [...new Set(productIds.filter(Boolean))];
  for (const chunk of chunksOf(ids)) {
    const raw = await getSettingsStrict(ctx, chunk.map(materialMetaKey));
    for (const id of chunk) {
      const meta = parseMaterialMeta(raw[materialMetaKey(id)]);
      if (Object.keys(meta.files).length > 0) out.set(id, meta);
    }
  }
  return out;
}

/** Товары с подгруженной записью: `material_meta` у каждого (пустая — если записи нет). */
export async function withMaterialMeta<T extends { id: string }>(
  ctx: TenantContext,
  products: readonly T[],
): Promise<Array<T & { material_meta: MaterialMeta }>> {
  const metas = await loadMaterialMeta(
    ctx,
    products.map((p) => p.id),
  );
  return products.map((p) => ({ ...p, material_meta: metas.get(p.id) ?? EMPTY_MATERIAL_META }));
}

export async function saveMaterialMeta(
  ctx: TenantContext,
  productId: string,
  files: ReadonlyArray<{ filePath: string; variant?: string | null; note?: string | null }>,
): Promise<void> {
  await setSetting(ctx, materialMetaKey(productId), serializeMaterialMeta(files));
}
