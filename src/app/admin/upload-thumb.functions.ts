import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { isIssuedUploadKey, THUMB_MAX_BYTES, thumbKey } from "@/core/storage/upload";

const adminWrite = async () =>
  (await import("@/app/auth/guards.server")).requireAdminRole("manager");

/**
 * Подписанная ссылка на WebP-превью рядом с загруженным фото товара
 * (`<key>.thumb.webp`). Нужна, чтобы витрина `/api/img?w=320|640` отдавала
 * лёгкое превью даже на тарифе Supabase без Image Transformations.
 */
export const signImageThumbFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        key: z.string().min(1).max(200),
        size: z.number().int().min(1).max(THUMB_MAX_BYTES),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await adminWrite();
    if (!isIssuedUploadKey(ctx.tenant.id, data.key)) return null;
    const { serviceDb } = await import("@/core/db/client.server");
    const bucket = serviceDb().storage.from("product-images");
    const signed = await bucket.createSignedUploadUrl(thumbKey(data.key), { upsert: true });
    if (signed.error || !signed.data) return null;
    return { url: signed.data.signedUrl };
  });
