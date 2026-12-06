import { createHash, randomBytes } from "node:crypto";
import { serverFailure } from "@/lib/server-failure";
import { attempt, type V4Db, type V4Result } from "./db";

/**
 * Розыгрыши v4 (migrations/v4/092), перенос системы v3 (src/core/giveaways).
 * Логика в SQL: участие, честный выбор (место = sha256(зерно:id покупателя)),
 * итог один раз под замком строки, приз победителю (промокод и уведомление).
 * Здесь — только вызовы и проверка итога.
 */

export type GiveawayStatus = "open" | "closed" | "drawn";
export type GiveawayReroll = {
  at: string;
  replaced: string;
  by: string | null;
  reason: string;
  actor: string;
};
export type GiveawayResult = {
  seed: string;
  listHash: string;
  entered: number;
  eligible: number;
  drawnAt: string;
  winners: string[];
  rerolls: GiveawayReroll[];
};
export type V4Giveaway = {
  id: string;
  rev: number;
  title: string;
  prize: string;
  conditions: string;
  endsAt: string;
  winners: number;
  requirePaid: boolean;
  excludeBlocked: boolean;
  excludeStaff: boolean;
  prizePromoPercent: number;
  promoDays: number;
  status: GiveawayStatus;
  result: GiveawayResult | null;
  createdAt: string;
  entries: number;
  winnerNames: { id: string; name: string | null }[];
};
export type GiveawayInput = {
  id?: string | null;
  rev?: number | null;
  title: string;
  prize: string;
  conditions?: string;
  endsAt: string;
  winners: number;
  requirePaid?: boolean;
  excludeBlocked?: boolean;
  excludeStaff?: boolean;
  prizePromoPercent?: number;
  promoDays?: number;
};
export type EnterOutcome = "entered" | "already" | "closed" | "blocked" | "not_found";

export const GIVEAWAY_START_PREFIX = "gw_";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** id розыгрыша из /start gw_<uuid>; null — не ссылка розыгрыша. */
export function giveawayFromStart(payload: string): string | null {
  if (!payload.startsWith(GIVEAWAY_START_PREFIX)) return null;
  const id = payload.slice(GIVEAWAY_START_PREFIX.length).toLowerCase();
  return UUID.test(id) ? id : null;
}

/** Ссылка участия для продавца. */
export function giveawayLink(botUsername: string, id: string): string {
  return `https://t.me/${botUsername.replace(/^@/, "")}?start=${GIVEAWAY_START_PREFIX}${id}`;
}

type Row = Record<string, unknown>;
const str = (v: unknown) => (v == null ? "" : String(v));
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : str(v));

function toResult(r: unknown): GiveawayResult | null {
  if (!r || typeof r !== "object") return null;
  const o = r as Row;
  const rerolls = Array.isArray(o.rerolls) ? (o.rerolls as Row[]) : [];
  return {
    seed: str(o.seed),
    listHash: str(o.list_hash),
    entered: Number(o.entered ?? 0),
    eligible: Number(o.eligible ?? 0),
    drawnAt: iso(o.drawn_at),
    winners: Array.isArray(o.winners) ? o.winners.map(String) : [],
    rerolls: rerolls.map((x) => ({
      at: iso(x.at),
      replaced: str(x.replaced),
      by: x.by == null ? null : str(x.by),
      reason: str(x.reason),
      actor: str(x.actor),
    })),
  };
}

function toGiveaway(o: Row): V4Giveaway {
  const names = Array.isArray(o.winner_names) ? (o.winner_names as Row[]) : [];
  return {
    id: str(o.id),
    rev: Number(o.rev),
    title: str(o.title),
    prize: str(o.prize),
    conditions: str(o.conditions),
    endsAt: iso(o.ends_at),
    winners: Number(o.winners),
    requirePaid: o.require_paid === true,
    excludeBlocked: o.exclude_blocked === true,
    excludeStaff: o.exclude_staff === true,
    prizePromoPercent: Number(o.prize_promo_percent ?? 0),
    promoDays: Number(o.promo_days ?? 30),
    status: str(o.status) as GiveawayStatus,
    result: toResult(o.result),
    createdAt: iso(o.created_at),
    entries: Number(o.entries ?? 0),
    winnerNames: names.map((n) => ({ id: str(n.id), name: n.name == null ? null : str(n.name) })),
  };
}

const jsonCell = (rows: Row[], fn: string): unknown => {
  const r = rows[0];
  if (!r) throw serverFailure(`v4.${fn}: пустой ответ`);
  return r[fn];
};

export async function listGiveaways(db: V4Db, botId: string): Promise<V4Giveaway[]> {
  const v = jsonCell(await db.call("giveaway_list", { p_bot_id: botId }), "giveaway_list");
  return Array.isArray(v) ? (v as Row[]).map(toGiveaway) : [];
}

/** Создать или поправить открытый розыгрыш. `stale` — его поправили в другом окне. */
export async function saveGiveaway(
  db: V4Db,
  botId: string,
  input: GiveawayInput,
  by: string,
  now: Date = new Date(),
): Promise<{ ok: true; id: string; rev: number } | { ok: false; reason: "bad" | "stale" }> {
  const v = jsonCell(
    await db.call("giveaway_save", {
      p_bot_id: botId,
      p_id: input.id ?? null,
      p_rev: input.rev ?? null,
      p_title: input.title,
      p_prize: input.prize,
      p_conditions: input.conditions ?? "",
      p_ends_at: input.endsAt,
      p_winners: input.winners,
      p_require_paid: input.requirePaid ?? false,
      p_exclude_blocked: input.excludeBlocked ?? true,
      p_exclude_staff: input.excludeStaff ?? true,
      p_prize_percent: input.prizePromoPercent ?? 0,
      p_promo_days: input.promoDays ?? 30,
      p_by: by,
      p_now: now.toISOString(),
    }),
    "giveaway_save",
  ) as Row | null;
  if (v?.ok === true) return { ok: true, id: str(v.id), rev: Number(v.rev) };
  return { ok: false, reason: v?.reason === "stale" ? "stale" : "bad" };
}

export async function closeGiveaway(
  db: V4Db,
  botId: string,
  id: string,
  now: Date = new Date(),
): Promise<boolean> {
  const rows = await db.call("giveaway_close", {
    p_bot_id: botId,
    p_id: id,
    p_now: now.toISOString(),
  });
  return rows[0]?.giveaway_close === true;
}

export async function enterGiveaway(
  db: V4Db,
  input: { botId: string; giveawayId: string; buyerId: string; channel?: string },
  now: Date = new Date(),
): Promise<EnterOutcome> {
  const rows = await db.call("giveaway_enter", {
    p_bot_id: input.botId,
    p_id: input.giveawayId,
    p_buyer_id: input.buyerId,
    p_channel: input.channel ?? "telegram",
    p_now: now.toISOString(),
  });
  const v = str(rows[0]?.giveaway_enter);
  if (["entered", "already", "closed", "blocked", "not_found"].includes(v))
    return v as EnterOutcome;
  throw serverFailure(`v4.giveaway_enter: неожиданный ответ ${v}`);
}

/** Новое зерно выбора: 16 случайных байт. */
export const newSeed = (): string => randomBytes(16).toString("hex");

/**
 * Выбрать победителей. Повтор возвращает тот же итог с fresh = false. Отказ
 * `giveaway_open` — приём ещё идёт (закройте или дождитесь срока).
 */
export function drawGiveaway(
  db: V4Db,
  input: { botId: string; id: string; staff: readonly string[]; seed?: string },
  now: Date = new Date(),
): Promise<V4Result<{ result: GiveawayResult; fresh: boolean }>> {
  return attempt(async () => {
    const v = jsonCell(
      await db.call("giveaway_draw", {
        p_bot_id: input.botId,
        p_id: input.id,
        p_seed: input.seed ?? newSeed(),
        p_staff: [...input.staff],
        p_now: now.toISOString(),
      }),
      "giveaway_draw",
    ) as Row;
    const result = toResult(v);
    if (!result) throw serverFailure("v4.giveaway_draw: пустой итог");
    return { result, fresh: v.fresh === true };
  });
}

/** Заменить победителя следующим по месту. null — замены нет, место пустеет. */
export function rerollGiveaway(
  db: V4Db,
  input: {
    botId: string;
    id: string;
    buyerId: string;
    reason: string;
    staff: readonly string[];
    by: string;
  },
  now: Date = new Date(),
): Promise<V4Result<string | null>> {
  return attempt(async () => {
    const rows = await db.call("giveaway_reroll", {
      p_bot_id: input.botId,
      p_id: input.id,
      p_buyer_id: input.buyerId,
      p_reason: input.reason,
      p_staff: [...input.staff],
      p_by: input.by,
      p_now: now.toISOString(),
    });
    const v = rows[0]?.giveaway_reroll;
    return v == null ? null : str(v);
  });
}

const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

/**
 * Проверка итога любым человеком: по зерну и списку допущенных победители те
 * же (тот же порядок, что giveaway_rank в SQL и rankKeys в v3).
 */
export function rankBuyers(seed: string, keys: readonly string[]): string[] {
  return keys
    .map((k) => ({ k, h: sha(`${seed}:${k}`) }))
    .sort((a, b) => (a.h < b.h ? -1 : a.h > b.h ? 1 : a.k < b.k ? -1 : a.k > b.k ? 1 : 0))
    .map((x) => x.k);
}

export function listHashOf(keys: readonly string[]): string {
  return sha([...keys].sort().join("\n"));
}

export type PublicGiveaway = {
  id: string;
  title: string;
  prize: string;
  conditions: string;
  endsAt: string;
  winners: number;
  status: GiveawayStatus;
  entries: number;
  result: Omit<GiveawayResult, "winners" | "rerolls"> | null;
  /** Имена победителей по порядку мест (как записаны у покупателя; маскирует страница). */
  winnerNames: (string | null)[];
};

/** Розыгрыш глазами покупателя; null — у магазина такого нет. */
export async function publicGiveaway(
  db: V4Db,
  botId: string,
  id: string,
): Promise<PublicGiveaway | null> {
  const v = jsonCell(
    await db.call("giveaway_public", { p_bot_id: botId, p_id: id }),
    "giveaway_public",
  ) as Row | null;
  if (!v) return null;
  const r = v.result as Row | null;
  return {
    id: str(v.id),
    title: str(v.title),
    prize: str(v.prize),
    conditions: str(v.conditions),
    endsAt: iso(v.ends_at),
    winners: Number(v.winners),
    status: str(v.status) as GiveawayStatus,
    entries: Number(v.entries ?? 0),
    result: r
      ? {
          seed: str(r.seed),
          listHash: str(r.list_hash),
          entered: Number(r.entered ?? 0),
          eligible: Number(r.eligible ?? 0),
          drawnAt: iso(r.drawn_at),
        }
      : null,
    winnerNames: Array.isArray(v.winner_names)
      ? v.winner_names.map((n) => (n == null ? null : String(n)))
      : [],
  };
}
