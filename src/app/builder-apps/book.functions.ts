import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * Календарь записи «Своего бота» для гостя в приложении внутри чата. Публичная: входит гость
 * Telegram, его подпись (initData) и то, что разговор стоит на шаге календаря, проверяет
 * book.server.
 */
export const bookLayoutFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ bot: z.string().uuid(), initData: z.string().min(1).max(8000) }).parse(d),
  )
  .handler(async ({ data }) => {
    const { requireTenant, tenantContext, TenantNotFound } =
      await import("@/core/tenant/resolve.server");
    let ctx;
    try {
      ctx = tenantContext(await requireTenant({ by: "id", value: data.bot }));
    } catch (e) {
      if (e instanceof TenantNotFound) return { ok: false as const, reason: "off" as const };
      throw e;
    }
    const { servedByV2 } = await import("@/core/tenant/directory");
    if (!servedByV2(ctx.tenant) || ctx.tenant.archived || !ctx.tenant.telegramTokenEnc)
      return { ok: false as const, reason: "off" as const };
    const { validateInitData } = await import("@/core/storefront/init-data");
    const v = validateInitData(data.initData, ctx.secrets.telegramToken());
    if (v.ok) {
      const { takeMiniApp } = await import("@/core/storefront/rate-limit");
      if (!(await takeMiniApp(ctx, v.user.id, "book")))
        return { ok: false as const, reason: "busy" as const };
    }
    const { bookLayout } = await import("./book.server");
    return bookLayout(ctx, data.initData);
  });
