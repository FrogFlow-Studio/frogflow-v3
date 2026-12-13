import { serverFailure } from "@/lib/server-failure";
import { attempt, type V4Db, type V4Result } from "../core/db";

/**
 * Файлы, фото и курсы товара из панели v4 (migrations/v4/079). Логика и
 * проверки в SQL; модуль только вызывает функции и разбирает строки.
 */

export type ProductFile = {
  id: string;
  language: "ru" | "kk" | "en" | "uz" | null;
  fileName: string;
  fileBytes: number | null;
};

export type FxRate = { currency: string; unitsPerBase: number; updatedAt: string };

const LANGS = new Set(["ru", "kk", "en", "uz"]);

function firstCell(rows: Record<string, unknown>[], fn: string): unknown {
  const r = rows[0];
  if (!r) throw serverFailure(`v4.${fn}: пустой ответ`);
  return r[fn];
}

export async function listProductFiles(
  db: V4Db,
  botId: string,
  productId: string,
): Promise<ProductFile[]> {
  const rows = await db.call("list_product_files", { p_bot_id: botId, p_product_id: productId });
  return rows.map((r) => ({
    id: String(r.id),
    language: LANGS.has(String(r.language)) ? (r.language as ProductFile["language"]) : null,
    fileName: String(r.file_name),
    fileBytes: r.file_bytes == null ? null : Number(r.file_bytes),
  }));
}

export function addProductFile(
  db: V4Db,
  input: {
    botId: string;
    productId: string;
    language: ProductFile["language"];
    storagePath: string;
    fileName: string;
    fileBytes: number | null;
  },
): Promise<V4Result<string>> {
  return attempt(async () =>
    String(
      firstCell(
        await db.call("add_product_file", {
          p_bot_id: input.botId,
          p_product_id: input.productId,
          p_language: input.language,
          p_storage_path: input.storagePath,
          p_file_name: input.fileName,
          p_file_bytes: input.fileBytes,
        }),
        "add_product_file",
      ),
    ),
  );
}

/** Снять файл: покупатель его больше не видит. Уже снятый — false. */
export async function removeProductFile(
  db: V4Db,
  input: { botId: string; fileId: string },
): Promise<boolean> {
  const rows = await db.call("remove_product_file", {
    p_bot_id: input.botId,
    p_file_id: input.fileId,
  });
  return rows[0]?.remove_product_file === true;
}

export function setProductPhotos(
  db: V4Db,
  input: { botId: string; productId: string; paths: string[] },
): Promise<V4Result<boolean>> {
  return attempt(async () => {
    await db.call("set_product_photos", {
      p_bot_id: input.botId,
      p_product_id: input.productId,
      p_paths: input.paths,
    });
    return true;
  });
}

export async function productPhotoPaths(
  db: V4Db,
  botId: string,
  productId: string,
): Promise<string[]> {
  const rows = await db.call("product_photo_paths", { p_bot_id: botId, p_product_id: productId });
  const v = rows[0]?.product_photo_paths;
  return Array.isArray(v) ? v.map(String) : [];
}

/** Видео-кружок товара (139): путь в хранилище и file_id Telegram после первой загрузки. */
export type ProductCircle = { path: string; fileId: string | null };

export function setProductCircle(
  db: V4Db,
  input: { botId: string; productId: string; path: string | null },
): Promise<V4Result<boolean>> {
  return attempt(async () => {
    await db.call("set_product_video_note", {
      p_bot_id: input.botId,
      p_product_id: input.productId,
      p_path: input.path ?? "",
    });
    return true;
  });
}

export async function productCircle(
  db: V4Db,
  botId: string,
  productId: string,
): Promise<ProductCircle | null> {
  const r = (await db.call("product_video_note", { p_bot_id: botId, p_product_id: productId }))[0];
  if (!r || typeof r.path !== "string" || !r.path) return null;
  return { path: r.path, fileId: typeof r.file_id === "string" && r.file_id ? r.file_id : null };
}

export async function rememberCircle(
  db: V4Db,
  input: { botId: string; productId: string; path: string; fileId: string },
): Promise<boolean> {
  const rows = await db.call("remember_video_note", {
    p_bot_id: input.botId,
    p_product_id: input.productId,
    p_path: input.path,
    p_file_id: input.fileId,
  });
  return rows[0]?.remember_video_note === true;
}

export function setFxRate(
  db: V4Db,
  input: { botId: string; currency: string; unitsPerBase: number },
): Promise<V4Result<boolean>> {
  return attempt(async () => {
    await db.call("set_fx_rate", {
      p_bot_id: input.botId,
      p_currency: input.currency,
      p_units_per_base: input.unitsPerBase,
    });
    return true;
  });
}

export async function listFxRates(db: V4Db, botId: string): Promise<FxRate[]> {
  const rows = await db.call("list_fx_rates", { p_bot_id: botId });
  return rows.map((r) => ({
    currency: String(r.currency),
    unitsPerBase: Number(r.units_per_base),
    updatedAt: new Date(r.updated_at as string | Date).toISOString(),
  }));
}

/** Цена товара в валюте: своя (own) или по курсу продавца (094). */
export type CurrencyPrice = { currency: string; amountMinor: number | null; own: boolean };

/**
 * Своя цена товара в другой валюте (094, разбор 22.16). amountMinor = null —
 * снова по курсу. Основная валюта магазина и незнакомая валюта — bad_status.
 */
export function setCurrencyPrice(
  db: V4Db,
  input: { botId: string; productId: string; currency: string; amountMinor: number | null },
): Promise<V4Result<boolean>> {
  return attempt(async () => {
    await db.call("set_currency_price", {
      p_bot_id: input.botId,
      p_product_id: input.productId,
      p_currency: input.currency,
      p_amount_minor: input.amountMinor,
    });
    return true;
  });
}

export async function listCurrencyPrices(
  db: V4Db,
  botId: string,
  productId: string,
): Promise<CurrencyPrice[]> {
  const rows = await db.call("list_currency_prices", { p_bot_id: botId, p_product_id: productId });
  return rows.map((r) => ({
    currency: String(r.currency),
    amountMinor: r.amount_minor == null ? null : Number(r.amount_minor),
    own: r.own === true,
  }));
}
