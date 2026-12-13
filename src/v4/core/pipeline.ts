import { attempt, type V4Db, type V4Result } from "./db";

/**
 * Воронка сделок (131, модуль crm_pipeline), как в v3 (core/pipeline): заказы и
 * заявки на доске по этапам. Заказ стоит по статусу и деньгам — руками не
 * двигается; заявку (покупатель без заказа) продавец ведёт сам. Передача
 * продавцу становится заявкой сама (триггер в базе).
 */
export const PIPELINE_STAGES = [
  "new",
  "in_progress",
  "awaiting_payment",
  "paid",
  "won",
  "lost",
] as const;
export type PipelineStage = (typeof PIPELINE_STAGES)[number];
export const LEAD_SOURCES = ["manual", "handoff", "ig_comment", "chat", "migration"] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];

export const isPipelineStage = (s: unknown): s is PipelineStage =>
  typeof s === "string" && (PIPELINE_STAGES as readonly string[]).includes(s);

export type BoardOrder = {
  kind: "order";
  orderId: string;
  no: number;
  stage: PipelineStage;
  buyerId: string | null;
  buyerName: string | null;
  totalMinor: number;
  currency: string;
  createdAt: string;
};

export type BoardLead = {
  kind: "lead";
  id: string;
  rev: number;
  stage: PipelineStage;
  name: string;
  contact: string;
  source: LeadSource;
  amountMinor: number | null;
  currency: string | null;
  note: string | null;
  owner: string | null;
  buyerId: string | null;
  buyerName: string | null;
  createdAt: string;
};

export type BoardCard = BoardOrder | BoardLead;
export type Board = {
  columns: { stage: PipelineStage; cards: BoardCard[] }[];
  /** Открытых заказов больше 500 — показаны свежие, остальные в «Заказах». */
  ordersMore: boolean;
};

const s = (v: unknown) => (typeof v === "string" ? v : null);
const n = (v: unknown) => (v == null ? null : Number(v));

function orderOf(r: Record<string, unknown>): BoardOrder | null {
  if (!isPipelineStage(r.stage)) return null;
  return {
    kind: "order",
    orderId: String(r.order_id),
    no: Number(r.no),
    stage: r.stage,
    buyerId: s(r.buyer_id),
    buyerName: s(r.buyer_name),
    totalMinor: Number(r.total_minor ?? 0),
    currency: String(r.currency ?? ""),
    createdAt: String(r.created_at),
  };
}

function leadOf(r: Record<string, unknown>): BoardLead | null {
  if (!isPipelineStage(r.stage)) return null;
  const source = LEAD_SOURCES.find((x) => x === r.source) ?? "manual";
  return {
    kind: "lead",
    id: String(r.id),
    rev: Number(r.rev ?? 0),
    stage: r.stage,
    name: s(r.name) ?? "",
    contact: s(r.contact) ?? "",
    source,
    amountMinor: n(r.amount_minor),
    currency: s(r.currency),
    note: s(r.note),
    owner: s(r.owner),
    buyerId: s(r.buyer_id),
    buyerName: s(r.buyer_name),
    createdAt: String(r.created_at),
  };
}

/** Доска: свежие сверху в каждой колонке; закрытые — за 30 дней (в базе). */
export async function pipelineBoard(db: V4Db, botId: string, now?: Date): Promise<Board> {
  const rows = await db.call("pipeline_board", {
    p_bot_id: botId,
    ...(now ? { p_now: now.toISOString() } : {}),
  });
  const raw = (rows[0]?.pipeline_board ?? {}) as {
    orders?: Record<string, unknown>[];
    leads?: Record<string, unknown>[];
    orders_more?: boolean;
  };
  const cards: BoardCard[] = [
    ...(raw.orders ?? []).map(orderOf),
    ...(raw.leads ?? []).map(leadOf),
  ].filter((c): c is BoardCard => c !== null);
  cards.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    columns: PIPELINE_STAGES.map((stage) => ({
      stage,
      cards: cards.filter((c) => c.stage === stage),
    })),
    ordersMore: raw.orders_more === true,
  };
}

export type LeadInput = {
  botId: string;
  id?: string | null;
  rev?: number | null;
  name?: string | null;
  contact?: string | null;
  amountMinor?: number | null;
  currency?: string | null;
  note?: string | null;
  owner?: string | null;
  by: string;
};

/** Завести (без id) или поправить заявку; stale — заявку уже изменили, перечитать. */
export async function saveLead(
  db: V4Db,
  input: LeadInput,
): Promise<V4Result<{ id: string; rev: number } | "stale">> {
  return attempt(async () => {
    const rows = await db.call("save_lead", {
      p_bot_id: input.botId,
      p_id: input.id ?? null,
      p_rev: input.rev ?? null,
      p_name: input.name ?? "",
      p_contact: input.contact ?? "",
      p_amount_minor:
        input.amountMinor != null && input.amountMinor > 0 ? Math.round(input.amountMinor) : null,
      p_currency: input.currency ?? null,
      p_note: input.note ?? null,
      p_owner: input.owner ?? null,
      p_by: input.by,
    });
    const r = rows[0]?.save_lead as { id?: string; rev?: number } | null | undefined;
    return r?.id ? { id: r.id, rev: Number(r.rev ?? 0) } : "stale";
  });
}

/** Сменить этап заявки: новое rev или stale. Заказ так не двигается — его этап от статуса. */
export async function moveLead(
  db: V4Db,
  input: { botId: string; id: string; rev: number; stage: PipelineStage; by: string },
): Promise<V4Result<number | "stale">> {
  return attempt(async () => {
    const rows = await db.call("move_lead", {
      p_bot_id: input.botId,
      p_id: input.id,
      p_rev: input.rev,
      p_stage: input.stage,
      p_by: input.by,
    });
    const rev = rows[0]?.move_lead;
    return rev == null ? "stale" : Number(rev);
  });
}
