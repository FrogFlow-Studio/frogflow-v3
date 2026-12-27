import { clientFiles } from "@/core/builder/spec/files";
import type { TelegramApi } from "../api";
import { serviceDb } from "@/core/db/client.server";
import type { TenantContext } from "@/core/tenant/resolve.server";

/** Файл клиента: из закрытого хранилища магазина или из Telegram. null — его уже нет. */
export async function openClientFile(
  ctx: TenantContext,
  telegram: () => Promise<TelegramApi>,
  file: string,
): Promise<{ body: ReadableStream<Uint8Array> | null; ext: string } | null> {
  // Instagram и WhatsApp: файл клиента лежит в закрытом хранилище этого магазина.
  const own = clientFiles(file)[0];
  if (own) {
    if (!own.startsWith(`${ctx.tenant.id}/`)) return null;
    const { data, error } = await serviceDb().storage.from("product-files").download(own);
    if (error) return null;
    return { body: data.stream(), ext: own.split(".").pop()! };
  }
  if (!ctx.tenant.telegramTokenEnc) return null;
  const api = await telegram();
  const info = await api.call<{ file_path?: string }>("getFile", { file_id: file });
  const path = info.result?.file_path;
  if (!info.ok || !path) return null;
  const res = await fetch(api.fileUrl(path), { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) {
    await res.body?.cancel();
    return null;
  }
  const ext = /\.([a-z0-9]{1,8})$/i.exec(path)?.[1]?.toLowerCase() ?? "bin";
  return { body: res.body, ext };
}

/** Голосовое целиком в память: распознаванию нужен файл, а не ссылка с токеном бота. */
export async function readClientFile(
  ctx: TenantContext,
  api: TelegramApi,
  file: string,
): Promise<{ bytes: Uint8Array<ArrayBuffer>; ext: string } | null> {
  const open = await openClientFile(ctx, async () => api, file);
  if (!open?.body) return null;
  return { bytes: new Uint8Array(await new Response(open.body).arrayBuffer()), ext: open.ext };
}
