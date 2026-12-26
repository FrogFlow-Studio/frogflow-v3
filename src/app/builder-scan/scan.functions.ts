import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * Сканер билетов «Своего бота» в приложении внутри чата. Публичная функция: входит не продавец
 * панели, а контролёр в Telegram, и его подпись (initData) проверяет scan.server.
 * Без qr — только проверка, пустят ли этого человека к сканеру.
 */
export const scanTicketFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        bot: z.string().uuid(),
        initData: z.string().min(1).max(8000),
        qr: z.string().max(200).optional(),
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
      // Нет такого магазина — как выключенный сканер; сбой базы — честная ошибка.
      if (e instanceof TenantNotFound) return { access: "off" as const };
      throw e;
    }
    const { scanAccess, scanTicket } = await import("./scan.server");
    const access = await scanAccess(ctx, data.initData);
    if (!access.ok) return { access: access.reason };
    const { takeMiniApp } = await import("@/core/storefront/rate-limit");
    if (!(await takeMiniApp(ctx, Number(access.by), "scan"))) return { access: "busy" as const };
    if (!data.qr) return { access: "ok" as const, lang: access.lang ?? null };
    return {
      access: "ok" as const,
      lang: access.lang ?? null,
      scan: await scanTicket(ctx, data.qr, `tg:${access.by}`),
    };
  });
