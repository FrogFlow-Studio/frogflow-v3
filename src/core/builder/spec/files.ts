import type { Media } from "./schema";

/**
 * Файл, который владелец загрузил в панели. В описании он лежит как «upload:img/<ключ>» (фото,
 * закрытый бакет картинок) или «upload:file/<ключ>» (остальное). Ключ начинается с номера клиента.
 */
export type UploadPlace = "img" | "file";

export const uploadUrl = (place: UploadPlace, key: string) => `upload:${place}/${key}`;

export function parseUpload(url: string): { place: UploadPlace; key: string } | null {
  const m = /^upload:(img|file)\/([0-9a-z-]+\/[0-9a-f]{24}\.[a-z0-9]{1,8})$/.exec(url);
  return m ? { place: m[1] as UploadPlace, key: m[2]! } : null;
}

/**
 * Начало имени у файлов, которые прислал клиент (Instagram, WhatsApp). По нему видно, что файл
 * клиента, а не владельца: удаляя клиента, стираем только его файлы.
 */
export const CLIENT_FILE = "c11e47";

/** Ключи файлов клиента, на которые ссылаются эти данные. */
export const clientFiles = (data: unknown): string[] => [
  ...new Set(
    [
      ...JSON.stringify(data ?? null).matchAll(
        /upload:file\/([0-9a-z-]+\/c11e47[0-9a-f]{18}\.[a-z0-9]{1,8})/g,
      ),
    ].map((m) => m[1]!),
  ),
];

/** Адрес картинки для показа в панели; null — показать нечего. */
export function previewUrl(url: string): string | null {
  if (!url.startsWith("upload:")) return url;
  const file = parseUpload(url);
  return file?.place === "img" ? `/api/img/${file.key}` : null;
}

/** Чем отправить файл: по расширению. Кружок и голос владелец выбирает сам. */
export function mediaKindOf(name: string): Media["kind"] {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (["jpg", "jpeg", "png", "webp"].includes(ext)) return "photo";
  if (["mp4", "mov"].includes(ext)) return "video";
  if (ext === "gif") return "animation";
  if (["mp3", "m4a"].includes(ext)) return "audio";
  if (["ogg", "oga", "opus"].includes(ext)) return "voice";
  return "document";
}

/** Во что ещё можно превратить файл этого вида. */
export function mediaKindsFor(kind: Media["kind"]): Array<Media["kind"]> {
  if (kind === "video" || kind === "video_note") return ["video", "video_note", "document"];
  if (kind === "voice" || kind === "audio") return ["voice", "audio", "document"];
  if (kind === "photo") return ["photo", "document"];
  return [kind];
}
