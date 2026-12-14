import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * Водяной знак на PDF в кабинете (169), как v3 delivery.pdf_watermark.
 * Смотрит вся команда, меняет менеджер и выше.
 */
export const v4PdfWatermarkFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
  const { pdfWatermark } = await import("@/v4/core/pdf-watermark");
  const { v4DbOf } = await import("@/v4/core/db");
  return { on: await pdfWatermark(v4DbOf(ctx), ctx.tenant.id) };
});

export const v4SetPdfWatermarkFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ on: z.boolean() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminRole("manager", { v4: true });
    const { setPdfWatermark } = await import("@/v4/core/pdf-watermark");
    const { v4DbOf } = await import("@/v4/core/db");
    return { on: await setPdfWatermark(v4DbOf(ctx), { botId: ctx.tenant.id, on: data.on }) };
  });
