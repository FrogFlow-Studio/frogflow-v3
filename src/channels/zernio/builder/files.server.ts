import { randomBytes } from "node:crypto";
import { env } from "@/config/env";
import type { InFile } from "@/core/builder/engine";
import { CLIENT_FILE, parseUpload, uploadUrl } from "@/core/builder/spec/files";
import { serviceDb } from "@/core/db/client.server";
import { decryptSecret, encryptSecret } from "@/core/secrets/vault";
import { isIssuedUploadKey, newUploadKey } from "@/core/storage/upload";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { reportError } from "@/lib/errors";
import { serverFailure } from "@/lib/server-failure";
import type { ParsedZernioMessage } from "../message";
import type { ZernioTransport } from "../api.server";
import { fileKind } from "./inbound";

const BUCKET = { img: "product-images", file: "product-files" } as const;
/** Meta скачивает файл сразу, но ссылка может остаться в переписке и текстом. */
const LINK_SECONDS = 7 * 24 * 3600;

/** Ссылка на загруженный файл; null — файла нет или его знает только Telegram. */
export async function signedUpload(
  ctx: TenantContext,
  url: string,
  seconds = LINK_SECONDS,
): Promise<string | null> {
  if (/^https:\/\//.test(url)) return url;
  const file = parseUpload(url);
  if (!file || !isIssuedUploadKey(ctx.tenant.id, file.key)) return null;
  const { data, error } = await serviceDb()
    .storage.from(BUCKET[file.place])
    .createSignedUrl(file.key, seconds);
  if (error || !data) {
    console.warn(`[builder] файл ${file.key}: ${error?.message ?? "нет ссылки"}`);
    return null;
  }
  return data.signedUrl;
}

const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "application/pdf": "pdf",
};

/**
 * Файлы клиента: ссылки Instagram живут недолго, а ссылки WhatsApp открываются только с нашим
 * ключом, поэтому сразу кладём файл в закрытое хранилище магазина.
 */
export async function keepFiles(
  ctx: TenantContext,
  m: ParsedZernioMessage,
  download: NonNullable<ZernioTransport["download"]>,
): Promise<InFile[]> {
  const found = m.attachments.flatMap((a) => {
    const kind = fileKind(a.type, a.mimeType);
    return kind && a.url ? [{ url: a.url, kind }] : [];
  });
  const kept = await Promise.all(
    found.map(async ({ url, kind }): Promise<InFile | null> => {
      try {
        const got = await download(url, m.accountId);
        if (!got) return null;
        const mime = got.mime.split(";")[0]!.trim().toLowerCase();
        const key = newUploadKey(
          ctx.tenant.id,
          CLIENT_FILE + randomBytes(9).toString("hex"),
          `file.${EXT[mime] ?? "bin"}`,
        );
        const { error } = await serviceDb()
          .storage.from(BUCKET.file)
          .upload(key, got.bytes, { contentType: mime });
        if (error) throw serverFailure(`Файл клиента не сохранён: ${error.message}`);
        return { id: uploadUrl("file", key), kind };
      } catch (e) {
        await reportError(e, { where: "builder.meta.file", botId: ctx.tenant.id });
        return null;
      }
    }),
  );
  const files = kept.filter((f) => f !== null);
  return files.length > 1 ? files.map((f) => ({ ...f, grouped: true })) : files;
}

/** QR билета картинкой по ссылке: код внутри зашифрован, ссылка живёт неделю. */
export function qrLink(ctx: TenantContext, text: string, now = Date.now()): string {
  const t = encryptSecret(
    JSON.stringify({ b: ctx.tenant.id, d: text, e: now + LINK_SECONDS * 1000 }),
    env().SECRETS_KEY,
  );
  return `${env().APP_URL}/api/builder/${ctx.tenant.id}/qr?t=${encodeURIComponent(t)}`;
}

export function qrText(botId: string, t: string | null, now = Date.now()): string | null {
  if (!t || t.length > 2000) return null;
  try {
    const v = JSON.parse(decryptSecret(t, env().SECRETS_KEY)) as Record<string, unknown>;
    return v.b === botId && typeof v.d === "string" && Number(v.e) > now ? v.d : null;
  } catch {
    return null;
  }
}
