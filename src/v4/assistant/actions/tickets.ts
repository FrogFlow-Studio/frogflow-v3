import { num, str, type ActionCtx, type AssistantAction } from "./kit";

/** Обращения покупателей (127, модуль helpdesk): те же функции, что страница «Обращения (v4)». */

const STATUSES = ["open", "waiting", "closed"] as const;
type Status = (typeof STATUSES)[number];
const statusOf = (v: unknown): Status | null =>
  typeof v === "string" && (STATUSES as readonly string[]).includes(v) ? (v as Status) : null;

/** Обращение по id: страницы до конца, без молчаливой обрезки. */
async function findTicket(ctx: ActionCtx, ticketId: string) {
  const { listTickets } = await import("../../core/tickets");
  for (let page = 0; ; page++) {
    const r = await listTickets(ctx.db, ctx.botId, { status: null, page });
    const hit = r.rows.find((t) => t.id === ticketId);
    if (hit) return hit;
    if (!r.more) return null;
  }
}

export const TICKET_ACTIONS: AssistantAction[] = [
  {
    name: "list_tickets",
    description:
      "Обращения покупателей, по 50, новые сверху: id, номер, покупатель, тема, статус (open — открыто, waiting — ждём покупателя, closed — закрыто), ответственный, оценка 1–5, rev (версия для правки), последнее сообщение покупателя и ответ. status — фильтр (необязательно), page — страница с 0. Плюс через сколько часов без ответа бот напоминает продавцу.",
    input: {
      type: "object",
      properties: {
        status: { type: "string", enum: [...STATUSES] },
        page: { type: "integer", minimum: 0 },
      },
    },
    minRole: "viewer",
    write: false,
    module: "helpdesk",
    run: async (ctx, input) => {
      const page = input.page == null ? 0 : num(input.page);
      if (page === null || page < 0) return { ok: false, reason: "bad_input" };
      const status = input.status == null ? null : statusOf(input.status);
      if (input.status != null && !status) return { ok: false, reason: "bad_input" };
      const { listTickets, overdueHours } = await import("../../core/tickets");
      return {
        ok: true,
        data: {
          overdueHours: await overdueHours(ctx.db, ctx.botId),
          ...(await listTickets(ctx.db, ctx.botId, { status, page })),
        },
      };
    },
  },
  {
    name: "ticket_history",
    description:
      "История обращения: открыто, повтор, статус, ответственный, заметка, оценка, напоминание — кто и когда.",
    input: {
      type: "object",
      properties: { ticket_id: { type: "string" } },
      required: ["ticket_id"],
    },
    minRole: "viewer",
    write: false,
    module: "helpdesk",
    run: async (ctx, input) => {
      const id = str(input.ticket_id);
      if (!id) return { ok: false, reason: "bad_input" };
      const { ticketHistory } = await import("../../core/tickets");
      return { ok: true, data: await ticketHistory(ctx.db, ctx.botId, id) };
    },
  },
  {
    name: "update_ticket",
    description:
      "Изменить обращение: status (open, waiting, closed), assignee (имя ответственного или null), note — заметка в историю. rev — версия из list_tickets: если обращение успели изменить, ответ stale — перечитать. Закрытие отправляет покупателю просьбу оценить 1–5: такое изменение не откатывается. Остальное откат вернёт как было.",
    input: {
      type: "object",
      properties: {
        ticket_id: { type: "string" },
        rev: { type: "integer", minimum: 0 },
        status: { type: "string", enum: [...STATUSES] },
        assignee: { type: ["string", "null"], maxLength: 80 },
        note: { type: "string", maxLength: 1000 },
      },
      required: ["ticket_id", "rev", "status"],
    },
    minRole: "manager",
    write: true,
    module: "helpdesk",
    run: async (ctx, input) => {
      const ticketId = str(input.ticket_id);
      const rev = num(input.rev);
      const status = statusOf(input.status);
      const assignee =
        input.assignee == null ? null : typeof input.assignee === "string" ? input.assignee : "";
      if (!ticketId || rev === null || !status || assignee === "") {
        return { ok: false, reason: "bad_input" };
      }
      const note = typeof input.note === "string" && input.note.trim() ? input.note : undefined;
      const was = await findTicket(ctx, ticketId);
      if (!was) return { ok: false, reason: "ticket_not_found" };
      const { updateTicket } = await import("../../core/tickets");
      const r = await updateTicket(ctx.db, {
        botId: ctx.botId,
        ticketId,
        rev,
        status,
        assignee: assignee?.trim() || null,
        note,
        by: `assistant:${ctx.actor}`,
      });
      if (!r.ok) return { ok: false, reason: r.code };
      return {
        ok: true,
        data: { rev: r.rev },
        before: { status: was.status, assignee: was.assignee },
      };
    },
    undo: async (ctx, e) => {
      const input = e.input as { ticket_id?: unknown; status?: unknown } | null;
      const out = e.output as { rev?: unknown } | null;
      const b = e.before as { status?: unknown; assignee?: unknown } | null;
      const ticketId = str(input?.ticket_id);
      const status = statusOf(b?.status);
      const rev = Number(out?.rev);
      // Закрытие уже попросило покупателя оценить — сообщение не вернуть.
      if (!ticketId || !status || !Number.isInteger(rev) || input?.status === "closed") {
        return false;
      }
      const { updateTicket } = await import("../../core/tickets");
      const r = await updateTicket(ctx.db, {
        botId: ctx.botId,
        ticketId,
        rev,
        status,
        assignee: typeof b?.assignee === "string" ? b.assignee : null,
        by: `assistant:${ctx.actor}:undo`,
      });
      return r.ok;
    },
  },
  {
    name: "set_ticket_overdue_hours",
    description:
      "Через сколько часов без ответа продавца бот напомнит об открытом обращении: 0 (не напоминать), 1, 2, 4, 8 или 24. Откат вернёт прежнее.",
    input: {
      type: "object",
      properties: { hours: { type: "integer", enum: [0, 1, 2, 4, 8, 24] } },
      required: ["hours"],
    },
    minRole: "manager",
    write: true,
    module: "helpdesk",
    run: async (ctx, input) => {
      const hours = num(input.hours);
      const { OVERDUE_HOURS, overdueHours, setOverdueHours } = await import("../../core/tickets");
      if (hours === null || !(OVERDUE_HOURS as readonly number[]).includes(hours)) {
        return { ok: false, reason: "bad_input" };
      }
      const before = { hours: await overdueHours(ctx.db, ctx.botId) };
      const saved = await setOverdueHours(ctx.db, ctx.botId, hours);
      return saved.ok ? { ok: true, data: saved, before } : { ok: false, reason: saved.code };
    },
    undo: async (ctx, e) => {
      const hours = Number((e.before as { hours?: unknown } | null)?.hours);
      if (!Number.isInteger(hours)) return false;
      const { setOverdueHours } = await import("../../core/tickets");
      return (await setOverdueHours(ctx.db, ctx.botId, hours)).ok;
    },
  },
];
