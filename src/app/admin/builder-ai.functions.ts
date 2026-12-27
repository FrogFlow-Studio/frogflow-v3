import { SUPPORTED_LOCALES } from "@/core/i18n/locale";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { BATCH_CHARS, BATCH_TEXTS, TONES } from "@/core/builder/ai/texts";
import { LANGUAGES } from "@/core/builder/spec";

/** ИИ в конструкторе «Свой бот»: переводы, правка текста, совет по отчёту. */
const manager = async () => (await import("@/app/auth/guards.server")).requireAdminRole("manager");

const lang = z.enum(LANGUAGES);

/** Служебная: перевести пачку текстов своего бота. Экран сам кладёт переводы в схему. */
export const translateTextsFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        from: lang,
        to: z.array(lang).min(1).max(4),
        texts: z
          .array(z.object({ id: z.string().max(300), text: z.string().min(1).max(4096) }))
          .min(1)
          .max(BATCH_TEXTS)
          .refine(
            (xs) => xs.length === 1 || xs.reduce((n, x) => n + x.text.length, 0) <= BATCH_CHARS,
          ),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await manager();
    const { translateTexts } = await import("./builder-ai.server");
    return translateTexts(ctx, data);
  });

/** Служебная: переписать один текст своего бота короче, теплее или строже. */
export const changeToneFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ text: z.string().trim().min(2).max(4096), tone: z.enum(TONES) }).parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await manager();
    const { changeTone } = await import("./builder-ai.server");
    return changeTone(ctx, data);
  });

/** Служебная: совет, что поправить в шагах, где клиенты уходят. */
export const adviseReportFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        days: z.number().int().min(1).max(366).nullable(),
        locale: z.enum(SUPPORTED_LOCALES),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await manager();
    const { adviseReport } = await import("./builder-ai.server");
    return adviseReport(ctx, data);
  });
