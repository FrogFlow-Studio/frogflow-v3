import { adminRecipients } from "@/core/notify/recipients";
import { storefrontBase } from "@/core/tenant/custom-domain";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { v4DbOf, type V4Db } from "@/v4/core/db";
import {
  closeGiveaway,
  drawGiveaway,
  giveawayLink,
  listGiveaways,
  rerollGiveaway,
  saveGiveaway,
  type GiveawayInput,
  type V4Giveaway,
} from "@/v4/core/giveaways";
import { shopReady } from "@/v4/screens/actions";

/**
 * «Розыгрыши (v4)» (092): список с участниками и итогом, новый розыгрыш и
 * правка открытого, закрыть приём, выбрать победителей, заменить победителя.
 * Ссылка участия — t.me/<бот>?start=gw_<id>.
 */
/** link — участие в боте; page — страница итогов на витрине (условия, победители под маской, проверка). */
export type V4GiveawayRow = V4Giveaway & { link: string | null; page: string };
export type V4GiveawaysView =
  { state: "not_connected" } | { state: "no_shop" } | { state: "ready"; rows: V4GiveawayRow[] };

const SCHEMA_NOT_EXPOSED = /schema must be one of|PGRST106/i;
type Ctx = Pick<TenantContext, "db" | "tenant">;

/** Telegram id сотрудников (продавцы и кураторы): в розыгрыше они не побеждают. */
export async function giveawayStaff(
  ctx: Pick<TenantContext, "db" | "tenant" | "secrets">,
): Promise<string[]> {
  // adminRecipients читает только настройку admin_chat_id (db, secrets) и владельца (tenant).
  const ids = new Set(await adminRecipients(ctx as TenantContext));
  for (const c of ctx.tenant.settings.curators?.items ?? [])
    if (c.telegram_id) ids.add(String(c.telegram_id));
  return [...ids];
}

export async function loadV4Giveaways(
  ctx: Pick<TenantContext, "db" | "tenant" | "appUrl">,
  db: V4Db = v4DbOf(ctx),
): Promise<V4GiveawaysView> {
  let ready: boolean;
  try {
    ready = await shopReady(db, ctx.tenant.id);
  } catch (e) {
    if (e instanceof Error && SCHEMA_NOT_EXPOSED.test(e.message)) return { state: "not_connected" };
    throw e;
  }
  if (!ready) return { state: "no_shop" };
  const bot = ctx.tenant.settings.telegram?.username ?? null;
  const base = storefrontBase(ctx.tenant, ctx.appUrl);
  const rows = await listGiveaways(db, ctx.tenant.id);
  return {
    state: "ready",
    rows: rows.map((g) => ({
      ...g,
      link: bot ? giveawayLink(bot, g.id) : null,
      page: `${base}/giveaway/${g.id}`,
    })),
  };
}

export function saveV4Giveaway(ctx: Ctx, input: GiveawayInput, by: string, db: V4Db = v4DbOf(ctx)) {
  return saveGiveaway(db, ctx.tenant.id, input, by);
}

export async function closeV4Giveaway(ctx: Ctx, id: string, db: V4Db = v4DbOf(ctx)) {
  return { ok: await closeGiveaway(db, ctx.tenant.id, id) };
}

export async function drawV4Giveaway(ctx: TenantContext, id: string, db: V4Db = v4DbOf(ctx)) {
  const r = await drawGiveaway(db, { botId: ctx.tenant.id, id, staff: await giveawayStaff(ctx) });
  return r.ok ? { ok: true as const, fresh: r.value.fresh } : { ok: false as const, code: r.code };
}

export async function rerollV4Giveaway(
  ctx: TenantContext,
  input: { id: string; buyerId: string; reason: string },
  by: string,
  db: V4Db = v4DbOf(ctx),
) {
  const r = await rerollGiveaway(db, {
    botId: ctx.tenant.id,
    id: input.id,
    buyerId: input.buyerId,
    reason: input.reason,
    staff: await giveawayStaff(ctx),
    by,
  });
  return r.ok ? { ok: true as const, replacement: r.value } : { ok: false as const, code: r.code };
}
