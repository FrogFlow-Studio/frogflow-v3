import { CABINET_TEXTS } from "../channels/buyer-texts";
import { sha256 } from "../core/access/access";
import type { V4Db } from "../core/db";

export { CABINET_TEXTS };

/**
 * Кабинет покупателя по ссылке (решение 12, migrations/v4/013): купленное и
 * файлы на языке покупателя. Ссылка — секрет: в базе только её sha256,
 * читает сервисная роль. Неверная или старая ссылка — пустой кабинет.
 */

export type CabinetLang = "ru" | "kk" | "en" | "uz";
export type CabinetEntry = {
  accessId: string;
  title: string;
  kind: "file" | "club";
  endsAt: Date | null;
  files: Array<{ id: string; name: string }>;
  /** Уроки курса (067): у закрытого — только название и дата открытия. */
  lessons: CabinetLesson[];
};
export type CabinetLesson = {
  id: string;
  title: string;
  position: number;
  opensAt: Date;
  open: boolean;
  done: boolean;
  body: string | null;
  link: string | null;
  /** У урока тест (156): «Пройдено» засчитывает только сданный тест в чате. */
  quiz: boolean;
};
export type Cabinet = { lang: CabinetLang; entries: CabinetEntry[] } | null;

const TOKEN_RE = /^[A-Za-z0-9_-]{20,64}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const validCabinetParams = (botId: string, token: string) =>
  UUID_RE.test(botId) && TOKEN_RE.test(token);

export async function openCabinet(db: V4Db, botId: string, token: string): Promise<Cabinet> {
  if (!validCabinetParams(botId, token)) return null;
  const rows = await db.call("cabinet_files", { p_bot_id: botId, p_token_sha256: sha256(token) });
  if (!rows.length) return null;
  const lang = (["ru", "kk", "en", "uz"] as const).find((l) => l === rows[0]!.language) ?? "ru";
  const byAccess = new Map<string, CabinetEntry>();
  for (const r of rows) {
    const id = String(r.access_id);
    let e = byAccess.get(id);
    if (!e) {
      e = {
        accessId: id,
        title: String(r.title),
        kind: r.kind === "club" ? "club" : "file",
        endsAt: r.ends_at ? new Date(String(r.ends_at)) : null,
        files: [],
        lessons: [],
      };
      byAccess.set(id, e);
    }
    if (r.file_id) e.files.push({ id: String(r.file_id), name: String(r.file_name) });
  }
  for (const l of await cabinetLessons(db, botId, token)) {
    byAccess.get(l.accessId)?.lessons.push(l.lesson);
  }
  return { lang, entries: [...byAccess.values()] };
}

/** Уроки курсов покупателя (067). */
async function cabinetLessons(
  db: V4Db,
  botId: string,
  token: string,
): Promise<{ accessId: string; lesson: CabinetLesson }[]> {
  const rows = await db.call("cabinet_lessons", {
    p_bot_id: botId,
    p_token_sha256: sha256(token),
  });
  return rows.map((r) => ({
    accessId: String(r.access_id),
    lesson: {
      id: String(r.lesson_id),
      title: String(r.title),
      position: Number(r.position),
      opensAt: new Date(String(r.opens_at)),
      open: r.open === true,
      done: r.done === true,
      body: typeof r.body === "string" ? r.body : null,
      link: typeof r.link === "string" ? r.link : null,
      quiz: r.quiz === true,
    },
  }));
}

export type CompleteResult = "ok" | "already" | "closed" | "quiz" | "no_access";

/** «Пройдено» из кабинета: только свой открытый урок по живой ссылке. */
export async function cabinetComplete(
  db: V4Db,
  botId: string,
  token: string,
  lessonId: string,
): Promise<CompleteResult> {
  if (!validCabinetParams(botId, token) || !UUID_RE.test(lessonId)) return "no_access";
  const r = (
    await db.call("cabinet_complete", {
      p_bot_id: botId,
      p_token_sha256: sha256(token),
      p_lesson_id: lessonId,
    })
  )[0]?.cabinet_complete;
  return r === "ok" || r === "already" || r === "closed" || r === "quiz" ? r : "no_access";
}

/** Путь файла в хранилище, если ссылка жива и доступ к товару действует; иначе null. */
export async function cabinetFile(
  db: V4Db,
  botId: string,
  token: string,
  fileId: string,
): Promise<{ storagePath: string; fileName: string } | null> {
  if (!validCabinetParams(botId, token) || !UUID_RE.test(fileId)) return null;
  const r = (
    await db.call("cabinet_file", {
      p_bot_id: botId,
      p_token_sha256: sha256(token),
      p_file_id: fileId,
    })
  )[0];
  return r?.storage_path
    ? { storagePath: String(r.storage_path), fileName: String(r.file_name) }
    : null;
}

/** Для знака на PDF (169): включён ли он у магазина, кто покупатель и номер заказа на файл. */
export type CabinetStamp = {
  watermark: boolean;
  buyerId: string;
  buyerName: string | null;
  telegramId: number | null;
  orderNo: number | null;
};

/** То же право, что у cabinetFile: живая ссылка и действующий доступ; иначе null. */
export async function cabinetFileStamp(
  db: V4Db,
  botId: string,
  token: string,
  fileId: string,
): Promise<CabinetStamp | null> {
  if (!validCabinetParams(botId, token) || !UUID_RE.test(fileId)) return null;
  const r = (
    await db.call("cabinet_file_stamp", {
      p_bot_id: botId,
      p_token_sha256: sha256(token),
      p_file_id: fileId,
    })
  )[0];
  if (!r?.buyer_id) return null;
  const tg = Number(r.telegram_id);
  const no = Number(r.order_no);
  return {
    watermark: r.watermark === true,
    buyerId: String(r.buyer_id),
    buyerName: typeof r.buyer_name === "string" && r.buyer_name ? r.buyer_name : null,
    telegramId: Number.isSafeInteger(tg) && tg > 0 ? tg : null,
    orderNo: r.order_no != null && Number.isSafeInteger(no) && no > 0 ? no : null,
  };
}
