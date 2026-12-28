import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const id = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);

/**
 * Схема мест «Своего бота» для гостя в приложении внутри чата. Публичная: входит гость Telegram,
 * его подпись (initData) и то, что таблицу называет шаг бота, проверяет seats.server.
 */
export const seatsLayoutFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        bot: z.string().uuid(),
        initData: z.string().min(1).max(8000),
        table: id,
        label: id,
        price: id.optional(),
        group: id.optional(),
        ns: z.string().min(1).max(60),
      })
      .parse(d),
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
      if (!(await takeMiniApp(ctx, v.user.id, "seats")))
        return { ok: false as const, reason: "busy" as const };
    }
    const { seatsLayout } = await import("./seats.server");
    const { bot: _, initData, ...q } = data;
    return seatsLayout(ctx, initData, q);
  });
