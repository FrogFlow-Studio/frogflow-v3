import { clubAdminsOf } from "@/app/admin/v4-club-bots.server";
import { serviceDb } from "@/core/db/client.server";
import { laneOf } from "@/core/tenant/directory";
import {
  patchTenantSettings,
  resolveTenant,
  tenantContext,
  tenantDirectory,
} from "@/core/tenant/resolve.server";
import { postgrestV4Db } from "@/v4/core/db";
import {
  MOVE_SWITCH_ON,
  prepareMove,
  switchMove,
  type MoveRefusal,
  type MoveReport,
  type SwitchResult,
} from "@/v4/transfer/move.server";

/**
 * Переезд магазина на v4 из пульта (разбор 1.9, 1.10). Подготовка — копия и опись,
 * магазин остаётся на v3. Переключение флага выключено (`MOVE_SWITCH_ON`).
 */

export type MoveShop = { botId: string; name: string; lane: "v2" | "v4" };

export async function moveShops(): Promise<MoveShop[]> {
  const out: MoveShop[] = [];
  for (const t of await tenantDirectory(true)) {
    const lane = laneOf(t.settings.served_by);
    if (lane === "v2" || lane === "v4") out.push({ botId: t.id, name: t.name, lane });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, "ru") || a.botId.localeCompare(b.botId));
}

export async function prepareMoveFor(
  botId: string,
  by: string,
): Promise<{ ok: true; report: MoveReport } | MoveRefusal> {
  const tenant = await resolveTenant({ by: "id", value: botId });
  if (!tenant) return { ok: false, reason: "not_found" };
  const ctx = tenantContext(tenant);
  // Админ ли основной и VIP-бот группы клуба: только чтение (getChatMember).
  const clubAdmins = clubAdminsOf(ctx);
  return prepareMove({ ctx, v4: postgrestV4Db(serviceDb()), by, clubAdmins });
}

export async function switchMoveFor(
  botId: string,
  action: "switch" | "rollback",
  by: string,
): Promise<SwitchResult | MoveRefusal> {
  const tenant = await resolveTenant({ by: "id", value: botId });
  if (!tenant) return { ok: false, reason: "not_found" };
  return switchMove({
    ctx: tenantContext(tenant),
    v4: postgrestV4Db(serviceDb()),
    by,
    action,
    on: MOVE_SWITCH_ON,
    write: (patch) => patchTenantSettings(botId, patch),
  });
}
