import { serviceDb } from "@/core/db/client.server";
import { signedFileUrl } from "@/core/orders/deliver-order";
import { cabinetComplete, cabinetFile, cabinetFileStamp, openCabinet } from "@/v4/cabinet/cabinet";
import { isPdfMaterial, watermarkLine } from "@/core/delivery/watermark";
import { isTenantStorageKey } from "@/core/storage/keys";
import { reportError } from "@/lib/errors";
import { postgrestV4Db, type V4Db } from "@/v4/core/db";

/**
 * Точки входа кабинета v4 (/c/<bot>/<token>). Ссылку создаёт только выдача v4
 * (src/v4/jobs/deliver.ts), поэтому у клиентов v3 ссылок нет и кабинет пуст.
 * Пока схема v4 не открыта в PostgREST, кабинет тоже пуст, а не падает.
 */

const SCHEMA_NOT_EXPOSED = /schema must be one of|PGRST106/i;
const svc = (): V4Db => postgrestV4Db(serviceDb());

export async function loadCabinet(botId: string, token: string, db: V4Db = svc()) {
  try {
    return await openCabinet(db, botId, token);
  } catch (e) {
    if (e instanceof Error && SCHEMA_NOT_EXPOSED.test(e.message)) return null;
    throw e;
  }
}

/** Копия со знаком: ключ или null (тогда — исходный файл). */
export type StampCopy = (key: string, path: string, line: string) => Promise<string | null>;

async function defaultStamp(key: string, path: string, line: string) {
  return (await import("@/core/delivery/watermark.server")).stampedCopyAt(key, path, line);
}

/**
 * Путь для выдачи: у магазина со знаком (169) PDF из его хранилища — копия
 * с именем покупателя и номером заказа, как в v3. Любая неудача знака —
 * исходный файл: покупатель заплатил и должен получить материал.
 */
async function deliverablePath(
  db: V4Db,
  botId: string,
  token: string,
  fileId: string,
  f: { storagePath: string; fileName: string },
  stamp: StampCopy,
): Promise<string> {
  if (!isPdfMaterial({ path: f.storagePath, name: f.fileName })) return f.storagePath;
  if (!isTenantStorageKey(botId, f.storagePath)) return f.storagePath;
  try {
    const who = await cabinetFileStamp(db, botId, token, fileId);
    if (!who?.watermark) return f.storagePath;
    const { stampedKeyV4 } = await import("@/core/delivery/watermark.server");
    const line = watermarkLine(
      { display_name: who.buyerName, telegram_id: who.telegramId },
      who.orderNo,
    );
    const key = await stamp(
      stampedKeyV4(botId, who.orderNo, who.buyerId, f.storagePath),
      f.storagePath,
      line,
    );
    return key ?? f.storagePath;
  } catch (e) {
    await reportError(e, { where: "v4.cabinet.watermark", botId });
    return f.storagePath;
  }
}

/** Скачивание: 302 на подписанную ссылку на 5 минут; всё прочее — 404 без подробностей. */
export async function cabinetFileResponse(
  botId: string,
  token: string,
  fileId: string,
  db: V4Db = svc(),
  sign: typeof signedFileUrl = signedFileUrl,
  stamp: StampCopy = defaultStamp,
): Promise<Response> {
  const notFound = () =>
    new Response("Not found", { status: 404, headers: { "x-robots-tag": "noindex" } });
  let f: Awaited<ReturnType<typeof cabinetFile>>;
  try {
    f = await cabinetFile(db, botId, token, fileId);
  } catch (e) {
    if (e instanceof Error && SCHEMA_NOT_EXPOSED.test(e.message)) return notFound();
    throw e;
  }
  if (!f) return notFound();
  const path = await deliverablePath(db, botId, token, fileId, f, stamp);
  const url = await sign(path, 300, f.fileName);
  if (!url) return notFound();
  return new Response(null, {
    status: 302,
    headers: { location: url, "cache-control": "no-store", "x-robots-tag": "noindex" },
  });
}

/** «Пройдено» из кабинета (067). Схема не открыта — no_access, не сбой. */
export async function completeFromCabinet(
  botId: string,
  token: string,
  lessonId: string,
  db: V4Db = svc(),
) {
  try {
    return await cabinetComplete(db, botId, token, lessonId);
  } catch (e) {
    if (e instanceof Error && SCHEMA_NOT_EXPOSED.test(e.message)) return "no_access" as const;
    throw e;
  }
}
