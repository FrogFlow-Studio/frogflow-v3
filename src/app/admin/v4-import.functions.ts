import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { UserError } from "@/core/i18n/user-error";

/**
 * Каталог v4 файлом и из Google Таблицы (152, вопрос 18). Настройки таблицы —
 * те же ключи, что у v3 (catalog_sheet): после переезда ссылка остаётся.
 */
/** Файл CSV или Excel (.xlsx, base64): предпросмотр или применение. */
export const v4ImportCatalogFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        csv: z.string().min(1).max(4_000_000).optional(),
        xlsx: z.string().min(1).max(8_000_000).optional(),
        apply: z.boolean().default(false),
      })
      .refine((v) => Boolean(v.csv) !== Boolean(v.xlsx))
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const m = await import("./v4-import.server");
    const csv = data.xlsx
      ? (await import("@/core/catalog/xlsx.server")).xlsxToCsv(Buffer.from(data.xlsx, "base64"))
      : data.csv!;
    if (!data.apply) return { preview: await m.previewV4Import(ctx, csv), result: null };
    const by = await guards.adminActor({ v4: true });
    return { preview: null, result: await m.applyV4Import(ctx, csv, by) };
  });

export const v4CatalogSheetFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
  return (await import("@/core/catalog/sheet.server")).loadSheet(ctx);
});

export const v4PreviewCatalogSheetFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ url: z.string().min(1).max(500) }).parse(d))
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const { V4_SHEET_ENGINE } = await import("./v4-import.server");
    return (await import("@/core/catalog/sheet.server")).previewSheet(
      ctx,
      data.url,
      undefined,
      V4_SHEET_ENGINE,
    );
  });

export const v4SaveCatalogSheetFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        url: z.string().min(1).max(500),
        hideMissing: z.boolean(),
        overwriteManual: z.boolean(),
        run: z.boolean().default(true),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guards = await import("@/app/auth/guards.server");
    const ctx = await guards.requireAdminRole("manager", { v4: true });
    const { sheetCsvUrl, SHEET_CONFIG_KEY } = await import("@/core/catalog/sheet");
    if (!sheetCsvUrl(data.url))
      throw new UserError(
        "err.catalog.sheetBadLink",
        "Нужна ссылка на Google Таблицу (docs.google.com/spreadsheets/…)",
      );
    const { setSetting } = await import("@/core/settings/settings");
    await setSetting(
      ctx,
      SHEET_CONFIG_KEY,
      JSON.stringify({
        url: data.url.trim(),
        hideMissing: data.hideMissing,
        overwriteManual: data.overwriteManual,
      }),
    );
    if (!data.run) return null;
    const { V4_SHEET_ENGINE } = await import("./v4-import.server");
    return (
      await (
        await import("@/core/catalog/sheet.server")
      ).runSheetSync(ctx, "interactive", undefined, V4_SHEET_ENGINE)
    )?.run;
  });

export const v4DisconnectCatalogSheetFn = createServerFn({ method: "POST" }).handler(async () => {
  const guards = await import("@/app/auth/guards.server");
  const ctx = await guards.requireAdminRole("manager", { v4: true });
  const { SHEET_CONFIG_KEY, SHEET_STATUS_KEY } = await import("@/core/catalog/sheet");
  const { error } = await ctx.db
    .from("app_settings")
    .delete()
    .in("key", [SHEET_CONFIG_KEY, SHEET_STATUS_KEY]);
  if (error) {
    const { serverFailure } = await import("@/lib/server-failure");
    throw serverFailure(`Таблица каталога: не отключилась: ${error.message}`);
  }
  return { ok: true };
});
