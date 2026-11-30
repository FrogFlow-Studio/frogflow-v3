import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const AUDIT_PAGE = 200;

/**
 * Журнал действий команды магазина — владельцу и администратору; `who` — действия
 * одного человека. Страницами по 200 («Показать ещё» — курсор at, id). Открыт и
 * магазину на v4: журнал — данные платформы (bot_events), не схемы магазина.
 */
export const shopAuditFn = createServerFn({ method: "GET" })
  .validator((d: unknown) =>
    z
      .object({
        who: z.string().max(40).optional(),
        before: z
          .object({
            at: z.string().datetime({ offset: true }),
            id: z.string().regex(/^[\w-]{1,64}$/),
          })
          .optional(),
      })
      .parse(d ?? {}),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminRole("admin", { v4: true });
    const { listShopActions } = await import("./audit.server");
    const { normalizeLogin } = await import("@/core/auth/roles");
    const got = await listShopActions(
      ctx.tenant.id,
      AUDIT_PAGE + 1,
      data.who ? normalizeLogin(data.who) : undefined,
      data.before,
    );
    const rows = got.slice(0, AUDIT_PAGE);
    const last = rows[rows.length - 1];
    const users = (ctx.tenant.settings.admin?.users ?? []).map((u) => u.username);
    return {
      rows,
      next: got.length > AUDIT_PAGE && last ? { at: last.at, id: String(last.id) } : null,
      people: [ctx.tenant.settings.admin?.username, ...users].filter(Boolean) as string[],
    };
  });
