import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { UserError } from "@/core/i18n/user-error";

/**
 * Вебхук событий заказов магазина v4 (128, модуль crm_integration): адрес, секрет,
 * события, журнал, проверка и ручной повтор. Видят все роли модуля, правит
 * администратор и владелец — как в v3 (crm.functions.ts).
 */
export const v4CrmFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (
    await import("@/app/auth/guards.server")
  ).requireAdminModule("crm_integration", undefined, { v4: true });
  const { crmHookOf, crmLog, CRM_EVENTS_V4 } = await import("@/v4/core/crm");
  const { v4DbOf } = await import("@/v4/core/db");
  const db = v4DbOf(ctx);
  return {
    hook: await crmHookOf(db, ctx.tenant.id),
    all: [...CRM_EVENTS_V4],
    log: (await crmLog(db, ctx.tenant.id)).rows,
  };
});

export const v4SaveCrmFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        url: z.string().max(2000),
        /** null — оставить прежний секрет. */
        secret: z.string().max(200).nullable(),
        events: z.array(z.string().max(20)).max(10),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("crm_integration", "admin", { v4: true });
    const url = data.url.trim();
    const { safeWebhookUrl } = await import("@/core/crm/webhook");
    if (url && !safeWebhookUrl(url))
      throw new UserError(
        "err.admin.crmUrl",
        "Адрес должен начинаться с https:// и вести на внешний сервер.",
      );
    const { setCrmHook } = await import("@/v4/core/crm");
    const { v4DbOf } = await import("@/v4/core/db");
    const r = await setCrmHook(v4DbOf(ctx), ctx.tenant.id, { ...data, url });
    if (!r.ok)
      throw new UserError(
        "err.admin.crmUrl",
        "Адрес должен начинаться с https:// и вести на внешний сервер.",
      );
    return r.hook;
  });

/** «Проверить вебхук»: событие ping сразу, без очереди, не чаще раза в 10 секунд. */
export const v4TestCrmFn = createServerFn({ method: "POST" }).handler(async () => {
  const ctx = await (
    await import("@/app/auth/guards.server")
  ).requireAdminModule("crm_integration", "admin", { v4: true });
  const { pingV4Crm } = await import("./v4-crm.server");
  return pingV4Crm(ctx);
});

/** Повтор события «неизвестно»/«не доставлено» из журнала: то же тело и event_id. */
export const v4RetryCrmFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminModule("crm_integration", "admin", { v4: true });
    const { retryCrm } = await import("@/v4/core/crm");
    const { v4DbOf } = await import("@/v4/core/db");
    if (!(await retryCrm(v4DbOf(ctx), ctx.tenant.id, data.id)))
      throw new UserError(
        "err.admin.crmRetryGone",
        "Это событие уже нельзя повторить: оно доставлено или его нет в очереди.",
      );
    return { ok: true };
  });
