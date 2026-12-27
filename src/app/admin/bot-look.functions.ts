import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { SUPPORTED_LOCALES, type Locale } from "@/core/i18n/locale";
import { BOT_TEXT_MAX } from "@/core/bot-texts/registry";
import { LABEL_MAX, MENU_KEYS, OWN_MAX, type OwnKey } from "@/core/bot-look/look";

/**
 * «Внешний вид бота»: чтение открыто ролям магазина (кроме бухгалтера), запись —
 * владельцу и администраторам. В Telegram ничего не отправляется.
 */
const admin = async () => (await import("@/app/auth/guards.server")).requireAdmin();
const adminLevel = async () => (await import("@/app/auth/guards.server")).requireAdminRole("admin");

/** Внешний вид бота в Telegram: языки, приветствие, кнопки меню. */
export const botLookFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await admin();
  const { botLook } = await import("./bot-look.server");
  return botLook(ctx);
});

const words = (max: number) =>
  z.object(
    Object.fromEntries(SUPPORTED_LOCALES.map((l) => [l, z.string().max(max).optional()])) as Record<
      Locale,
      z.ZodOptional<z.ZodString>
    >,
  );
const own = z.custom<OwnKey>((v) => typeof v === "string" && /^own:[a-z0-9]{1,16}$/.test(v));
const menu = z.object({
  rows: z
    .array(z.array(z.union([z.enum(MENU_KEYS), own])).max(20))
    .max(40)
    .optional(),
  hidden: z.array(z.enum(MENU_KEYS)).optional(),
  labels: z.record(z.enum(MENU_KEYS), words(LABEL_MAX * 2)).optional(),
  own: z
    .array(
      z.object({
        id: z.string().regex(/^[a-z0-9]{1,16}$/),
        label: words(LABEL_MAX * 2),
        text: words(BOT_TEXT_MAX * 2),
        url: z.string().max(500).optional(),
      }),
    )
    .max(OWN_MAX)
    .optional(),
});

/** Изменить внешний вид бота: языки, приветствие и кнопки меню (порядок, названия, скрытые, свои). */
export const saveBotLookFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        languages: z.array(z.enum(SUPPORTED_LOCALES)).max(4),
        menu,
        welcome: words(BOT_TEXT_MAX * 2),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await adminLevel();
    const { saveBotLook } = await import("./bot-look.server");
    await saveBotLook(ctx, data);
    return { ok: true };
  });
