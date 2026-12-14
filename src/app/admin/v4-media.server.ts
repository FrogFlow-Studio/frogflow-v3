import { isTenantStorageKey } from "@/core/storage/keys";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { v4NotReady, type V4Db, type V4Result } from "@/v4/core/db";
import {
  addProductFile,
  listCurrencyPrices,
  listFxRates,
  listProductFiles,
  productCircle,
  productPhotoPaths,
  removeProductFile,
  setCurrencyPrice,
  setFxRate,
  setProductCircle,
  setProductPhotos,
  type CurrencyPrice,
  type FxRate,
  type ProductFile,
} from "@/v4/seller/media-rates";
import { v4DbOf } from "@/v4/core/db";

/**
 * Файлы, фото и курс товара v4 из панели (079). Ключи хранилища выдаёт только
 * /api/admin/upload под префиксом магазина; здесь это проверяется ещё раз до
 * базы, а база проверяет сама. Миграции 079 ещё нет — «не подключено».
 */

type Ctx = Pick<TenantContext, "db" | "tenant">;
type Refused = { ok: false; code: "bad_key" };

export async function loadV4ProductFiles(
  ctx: Ctx,
  productId: string,
  db: V4Db = v4DbOf(ctx),
): Promise<{ files: ProductFile[]; connected: boolean }> {
  try {
    return { files: await listProductFiles(db, ctx.tenant.id, productId), connected: true };
  } catch (e) {
    if (v4NotReady(e)) return { files: [], connected: false };
    throw e;
  }
}

export async function addV4ProductFile(
  ctx: Ctx,
  input: {
    productId: string;
    key: string;
    fileName: string;
    fileBytes: number | null;
    language: ProductFile["language"];
  },
  db: V4Db = v4DbOf(ctx),
): Promise<V4Result<string> | Refused> {
  if (!isTenantStorageKey(ctx.tenant.id, input.key)) return { ok: false, code: "bad_key" };
  // Папка `<магазин>/wm/` — копии со знаком: их чистит крон retention через
  // 21 день, оригинал там пропал бы (pruneStampedCopies смотрит ссылки только v3).
  if (input.key.startsWith(`${ctx.tenant.id}/wm/`)) return { ok: false, code: "bad_key" };
  return addProductFile(db, {
    botId: ctx.tenant.id,
    productId: input.productId,
    language: input.language,
    storagePath: input.key,
    fileName: input.fileName,
    fileBytes: input.fileBytes,
  });
}

export function removeV4ProductFile(
  ctx: Ctx,
  fileId: string,
  db: V4Db = v4DbOf(ctx),
): Promise<boolean> {
  return removeProductFile(db, { botId: ctx.tenant.id, fileId });
}

export async function loadV4ProductPhotos(
  ctx: Ctx,
  productId: string,
  db: V4Db = v4DbOf(ctx),
): Promise<{ keys: string[]; connected: boolean }> {
  try {
    return { keys: await productPhotoPaths(db, ctx.tenant.id, productId), connected: true };
  } catch (e) {
    if (v4NotReady(e)) return { keys: [], connected: false };
    throw e;
  }
}

export async function setV4ProductPhotos(
  ctx: Ctx,
  input: { productId: string; keys: string[] },
  db: V4Db = v4DbOf(ctx),
): Promise<V4Result<boolean> | Refused> {
  if (!input.keys.every((k) => isTenantStorageKey(ctx.tenant.id, k)))
    return { ok: false, code: "bad_key" };
  return setProductPhotos(db, {
    botId: ctx.tenant.id,
    productId: input.productId,
    paths: input.keys,
  });
}

export async function loadV4ProductCircle(
  ctx: Ctx,
  productId: string,
  db: V4Db = v4DbOf(ctx),
): Promise<{ key: string | null }> {
  return { key: (await productCircle(db, ctx.tenant.id, productId))?.path ?? null };
}

export async function setV4ProductCircle(
  ctx: Ctx,
  input: { productId: string; key: string | null },
  db: V4Db = v4DbOf(ctx),
): Promise<V4Result<boolean> | Refused> {
  if (input.key && !isTenantStorageKey(ctx.tenant.id, input.key))
    return { ok: false, code: "bad_key" };
  return setProductCircle(db, {
    botId: ctx.tenant.id,
    productId: input.productId,
    path: input.key,
  });
}

export async function loadV4Rates(
  ctx: Ctx,
  db: V4Db = v4DbOf(ctx),
): Promise<{ rates: FxRate[]; connected: boolean }> {
  try {
    return { rates: await listFxRates(db, ctx.tenant.id), connected: true };
  } catch (e) {
    if (v4NotReady(e)) return { rates: [], connected: false };
    throw e;
  }
}

export function saveV4Rate(
  ctx: Ctx,
  input: { currency: string; unitsPerBase: number },
  db: V4Db = v4DbOf(ctx),
): Promise<V4Result<boolean>> {
  return setFxRate(db, { botId: ctx.tenant.id, ...input });
}

/** Цены товара по валютам (094): своя или по курсу. Без 094 — «не подключено». */
export async function loadV4CurrencyPrices(
  ctx: Ctx,
  productId: string,
  db: V4Db = v4DbOf(ctx),
): Promise<{ prices: CurrencyPrice[]; connected: boolean }> {
  try {
    return { prices: await listCurrencyPrices(db, ctx.tenant.id, productId), connected: true };
  } catch (e) {
    if (v4NotReady(e)) return { prices: [], connected: false };
    throw e;
  }
}

export function saveV4CurrencyPrice(
  ctx: Ctx,
  input: { productId: string; currency: string; amountMinor: number | null },
  db: V4Db = v4DbOf(ctx),
): Promise<V4Result<boolean>> {
  return setCurrencyPrice(db, { botId: ctx.tenant.id, ...input });
}
