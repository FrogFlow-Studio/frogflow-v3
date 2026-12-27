import { adminActor, adminRole } from "@/app/auth/guards.server";
import { roleAllows } from "@/core/auth/roles";
import type { TenantContext } from "@/core/tenant/resolve.server";

/**
 * «Сотрудник видит только своё» (settings.builder_staff_own): логин того, кому видны только
 * закреплённые за ним клиенты и их строки. null — видно всё: владелец, администратор или запрет
 * выключен.
 */
export async function staffScope(ctx: TenantContext): Promise<string | null> {
  if (ctx.tenant.settings.builder_staff_own !== true) return null;
  if (roleAllows(await adminRole(), "admin")) return null;
  return (await adminActor()).replace(/^admin:/, "");
}
