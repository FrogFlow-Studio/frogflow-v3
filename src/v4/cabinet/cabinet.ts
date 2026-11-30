import { sha256 } from "../core/access/access";
import type { V4Db } from "../core/db";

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

const NO_FN = /PGRST202|Could not find the function/i;

/** Уроки курсов покупателя (067). Функции ещё нет в базе — без уроков, не сбой. */
async function cabinetLessons(
  db: V4Db,
  botId: string,
  token: string,
): Promise<{ accessId: string; lesson: CabinetLesson }[]> {
  let rows: Record<string, unknown>[];
  try {
    rows = await db.call("cabinet_lessons", { p_bot_id: botId, p_token_sha256: sha256(token) });
  } catch (e) {
    if (e instanceof Error && NO_FN.test(e.message)) return [];
    throw e;
  }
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
    },
  }));
}

export type CompleteResult = "ok" | "already" | "closed" | "no_access";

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
  return r === "ok" || r === "already" || r === "closed" ? r : "no_access";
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

export const CABINET_TEXTS = {
  title: {
    ru: "Мои покупки",
    kk: "Менің сатып алғандарым",
    en: "My purchases",
    uz: "Mening xaridlarim",
  },
  invalid: {
    ru: "Ссылка устарела или неверна. Напишите продавцу — он пришлёт новую.",
    kk: "Сілтеме ескірген немесе қате. Сатушыға жазыңыз — ол жаңасын жібереді.",
    en: "This link has expired or is wrong. Message the seller and they'll send a new one.",
    uz: "Havola eskirgan yoki noto'g'ri. Sotuvchiga yozing — u yangisini yuboradi.",
  },
  until: {
    ru: "Доступ до",
    kk: "Қолжетімділік мерзімі",
    en: "Access until",
    uz: "Kirish muddati",
  },
  lessons: { ru: "Уроки", kk: "Сабақтар", en: "Lessons", uz: "Darslar" },
  opensOn: {
    ru: "Откроется",
    kk: "Ашылады",
    en: "Opens on",
    uz: "Ochiladi",
  },
  done: { ru: "Пройдено", kk: "Өтілді", en: "Done", uz: "O'tildi" },
  markDone: {
    ru: "Отметить пройденным",
    kk: "Өтілді деп белгілеу",
    en: "Mark as done",
    uz: "O'tildi deb belgilash",
  },
  openLink: {
    ru: "Открыть материал",
    kk: "Материалды ашу",
    en: "Open material",
    uz: "Materialni ochish",
  },
  noFiles: {
    ru: "Файлов нет — продавец пришлёт материалы в переписке.",
    kk: "Файлдар жоқ — сатушы материалдарды хат алмасуда жібереді.",
    en: "No files here — the seller will send the materials in the chat.",
    uz: "Fayllar yo'q — sotuvchi materiallarni yozishmada yuboradi.",
  },
} satisfies Record<string, Record<CabinetLang, string>>;
