import type { TenantContext } from "@/core/tenant/resolve.server";
import { builderStore } from "@/core/builder/store.server";
import { parseUpload } from "@/core/builder/spec/files";
import { serviceDb } from "@/core/db/client.server";
import { isIssuedUploadKey } from "@/core/storage/upload";
import type { OwnFiles } from "./outbox";

const BUCKET = { img: "product-images", file: "product-files" } as const;
/** Эти виды Telegram по ссылке не берёт или берёт не в том виде: шлём сам файл. */
const AS_DATA = new Set(["document", "voice", "video_note", "audio"]);
const LINK_SECONDS = 600;

/** Файлы, которые владелец загрузил в панели: только его собственные. */
export function ownFiles(ctx: TenantContext): OwnFiles {
  const store = builderStore(ctx);
  // Номер файла действует только у того бота, который его получил.
  const bot = ctx.tenant.settings.telegram?.username ?? "";
  const cacheKey = (url: string, kind: string) => `file:${bot}:${kind}:${url.slice(7)}`;
  return {
    async open(url, kind, name) {
      const file = parseUpload(url);
      if (!file || !isIssuedUploadKey(ctx.tenant.id, file.key)) return { missing: true };
      const known = await store.ownerOf(cacheKey(url, kind));
      if (known) return { fileId: known };
      const bucket = serviceDb().storage.from(BUCKET[file.place]);
      if (AS_DATA.has(kind)) {
        const { data, error } = await bucket.download(file.key);
        if (error || !data) {
          console.warn(`[builder] файл ${file.key}: ${error?.message ?? "пусто"}`);
          return { missing: true };
        }
        const ext = file.key.split(".").pop()!;
        return { data, name: name?.trim() || `file.${ext}` };
      }
      const { data, error } = await bucket.createSignedUrl(file.key, LINK_SECONDS);
      if (error || !data) {
        console.warn(`[builder] файл ${file.key}: ${error?.message ?? "нет ссылки"}`);
        return { missing: true };
      }
      return { url: data.signedUrl };
    },
    async sent(url, kind, fileId) {
      await store.claim(cacheKey(url, kind), fileId);
    },
  };
}
