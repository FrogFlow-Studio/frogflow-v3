import { attempt, type V4Db } from "./db";

/**
 * Обращения покупателей (127, модуль helpdesk), как в v3 (core/helpdesk): номер,
 * статус, ответственный, история; обращением становится любая передача продавцу
 * (дело handoff — триггер в базе). Закрытие просит покупателя оценить 1–5.
 */
export const TICKET_STATUSES = ["open", "waiting", "closed"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export const OVERDUE_HOURS = [0, 1, 2, 4, 8, 24] as const;
export const TICKETS_PAGE = 50;

export type TicketRow = {
  id: string;
  no: number;
  buyerId: string;
  buyerName: string | null;
  subject: string;
  status: TicketStatus;
  assignee: string | null;
  rating: number | null;
  rev: number;
  createdAt: string;
  updatedAt: string;
  lastIn: string | null;
  lastOut: string | null;
};

/** Строка истории: что изменилось (статус, ответственный, заметка, оценка, часы ожидания). */
export type TicketEvent = {
  kind: string;
  value: string | null;
  by: string;
  at: string;
};

function eventValue(kind: string, d: Record<string, unknown>): string | null {
  const v =
    kind === "status"
      ? d.status
      : kind === "assignee"
        ? d.assignee
        : kind === "note"
          ? d.note
          : kind === "rated"
            ? d.rating
            : kind === "overdue"
              ? d.hours
              : null;
  return v == null ? null : String(v);
}

const str = (v: unknown) => (v == null ? null : String(v));

export async function listTickets(
  db: V4Db,
  botId: string,
  input: { status: TicketStatus | null; page?: number },
): Promise<{ rows: TicketRow[]; more: boolean }> {
  const page = Math.max(0, input.page ?? 0);
  const r = await db.call("tickets_page", {
    p_bot_id: botId,
    p_status: input.status,
    p_offset: page * TICKETS_PAGE,
    p_limit: TICKETS_PAGE + 1,
  });
  return {
    rows: r.slice(0, TICKETS_PAGE).map((x) => ({
      id: String(x.id),
      no: Number(x.no),
      buyerId: String(x.buyer_id),
      buyerName: str(x.buyer_name),
      subject: String(x.subject ?? ""),
      status: String(x.status) as TicketStatus,
      assignee: str(x.assignee),
      rating: x.rating == null ? null : Number(x.rating),
      rev: Number(x.rev),
      createdAt: String(x.created_at),
      updatedAt: String(x.updated_at),
      lastIn: str(x.last_in),
      lastOut: str(x.last_out),
    })),
    more: r.length > TICKETS_PAGE,
  };
}

export async function ticketHistory(
  db: V4Db,
  botId: string,
  ticketId: string,
): Promise<TicketEvent[]> {
  const r = await db.call("ticket_history", { p_bot_id: botId, p_ticket_id: ticketId });
  return r.map((x) => ({
    kind: String(x.kind),
    value: eventValue(String(x.kind), (x.detail ?? {}) as Record<string, unknown>),
    by: String(x.created_by),
    at: String(x.created_at),
  }));
}

export type UpdateTicketResult =
  | { ok: true; rev: number }
  | { ok: false; code: "stale" | "ticket_not_found" | "ticket_other_open" | "bad_status" };

/** Статус, ответственный и заметка; rev — версия, которую видел продавец (условная запись). */
export async function updateTicket(
  db: V4Db,
  input: {
    botId: string;
    ticketId: string;
    rev: number;
    status: TicketStatus;
    assignee: string | null;
    note?: string;
    by: string;
  },
): Promise<UpdateTicketResult> {
  const r = await attempt(() =>
    db.call("update_ticket", {
      p_bot_id: input.botId,
      p_ticket_id: input.ticketId,
      p_rev: input.rev,
      p_status: input.status,
      p_assignee: input.assignee,
      p_note: input.note ?? null,
      p_by: input.by,
    }),
  );
  if (!r.ok) {
    const code = r.code;
    return code === "ticket_not_found" || code === "ticket_other_open" || code === "bad_status"
      ? { ok: false, code }
      : { ok: false, code: "bad_status" };
  }
  const rev = r.value[0]?.update_ticket;
  return rev == null ? { ok: false, code: "stale" } : { ok: true, rev: Number(rev) };
}

/** Кнопка оценки «trate:<обращение>:<1–5>»; иначе null. */
export function parseTicketRate(data: string): { ticketId: string; rating: number } | null {
  const m = /^trate:([0-9a-f-]{36}):([1-5])$/i.exec(data);
  return m ? { ticketId: m[1]!, rating: Number(m[2]) } : null;
}

export async function rateTicket(
  db: V4Db,
  input: { botId: string; buyerId: string; ticketId: string; rating: number },
): Promise<boolean> {
  const r = await db.call("rate_ticket", {
    p_bot_id: input.botId,
    p_buyer_id: input.buyerId,
    p_ticket_id: input.ticketId,
    p_rating: input.rating,
  });
  return r[0]?.rate_ticket === true;
}

/** Открытое обращение покупателя: номер для ответа «Обращение №N»; нет — null. */
export async function openTicketNo(
  db: V4Db,
  botId: string,
  buyerId: string,
): Promise<number | null> {
  const r = await db.call("open_ticket_no", { p_bot_id: botId, p_buyer_id: buyerId });
  const v = r[0]?.open_ticket_no;
  return v == null ? null : Number(v);
}

export async function overdueHours(db: V4Db, botId: string): Promise<number> {
  const v = (await db.call("ticket_overdue_hours", { p_bot_id: botId }))[0]?.ticket_overdue_hours;
  return Number(v ?? 0);
}

export async function setOverdueHours(
  db: V4Db,
  botId: string,
  hours: number,
): Promise<{ ok: true; hours: number } | { ok: false; code: "bad_hours" }> {
  if (!(OVERDUE_HOURS as readonly number[]).includes(hours))
    return { ok: false, code: "bad_hours" };
  const v = (await db.call("set_ticket_overdue_hours", { p_bot_id: botId, p_hours: hours }))[0]
    ?.set_ticket_overdue_hours;
  return { ok: true, hours: Number(v) };
}
