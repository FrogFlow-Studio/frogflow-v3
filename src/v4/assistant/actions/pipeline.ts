import { num, str, type AssistantAction } from "./kit";

/** Воронка сделок (131, модуль crm_pipeline): те же функции, что страница «Воронка (v4)». */

const STAGES = ["new", "in_progress", "awaiting_payment", "paid", "won", "lost"] as const;
type Stage = (typeof STAGES)[number];
const stageOf = (v: unknown): Stage | null =>
  typeof v === "string" && (STAGES as readonly string[]).includes(v) ? (v as Stage) : null;

export const PIPELINE_ACTIONS: AssistantAction[] = [
  {
    name: "pipeline_board",
    description:
      "Воронка сделок: колонки new (новая), in_progress (в работе), awaiting_payment (ждём оплату), paid (оплачено), won (выполнено), lost (потеряна). Карточки — заказы (этап по статусу и деньгам, двигать нельзя) и заявки (id, rev — версия для правки, имя, контакт, сумма в минимальных единицах, заметка, ответственный, источник). Закрытые — за 30 дней.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    module: "crm_pipeline",
    run: async (ctx) => {
      const { pipelineBoard } = await import("../../core/pipeline");
      return { ok: true, data: await pipelineBoard(ctx.db, ctx.botId) };
    },
  },
  {
    name: "save_lead",
    description:
      "Завести заявку (без lead_id) или поправить её (lead_id и rev из pipeline_board): name и/или contact обязательны для новой, amount_minor — сумма в минимальных единицах, currency — код валюты (KZT, RUB…), note, owner — ответственный. Правка переписывает все поля разом. Если заявку успели изменить — ответ stale, перечитать. Новая заявка не удаляется: закрыть её — move_lead в lost.",
    input: {
      type: "object",
      properties: {
        lead_id: { type: "string" },
        rev: { type: "integer", minimum: 0 },
        name: { type: "string", maxLength: 120 },
        contact: { type: "string", maxLength: 120 },
        amount_minor: { type: ["integer", "null"], minimum: 1 },
        currency: { type: ["string", "null"], maxLength: 3 },
        note: { type: ["string", "null"], maxLength: 1000 },
        owner: { type: ["string", "null"], maxLength: 80 },
      },
    },
    minRole: "manager",
    write: true,
    module: "crm_pipeline",
    run: async (ctx, input) => {
      const id = input.lead_id == null ? null : str(input.lead_id);
      const rev = input.rev == null ? null : num(input.rev);
      if (input.lead_id != null && (!id || rev === null)) return { ok: false, reason: "bad_input" };
      const amount = input.amount_minor == null ? null : num(input.amount_minor);
      const { saveLead } = await import("../../core/pipeline");
      const r = await saveLead(ctx.db, {
        botId: ctx.botId,
        id,
        rev,
        name: str(input.name),
        contact: str(input.contact),
        amountMinor: amount,
        currency: str(input.currency),
        note: str(input.note),
        owner: str(input.owner),
        by: `assistant:${ctx.actor}`,
      });
      if (!r.ok) return { ok: false, reason: r.code };
      return { ok: true, data: r.value === "stale" ? { stale: true } : r.value };
    },
  },
  {
    name: "move_lead",
    description:
      "Перевести заявку на этап (new, in_progress, awaiting_payment, paid, won, lost). lead_id и rev — из pipeline_board; stale — заявку успели изменить, перечитать. Заказ так не двигается: его этап следует за оплатой и выдачей. Откат вернёт прежний этап.",
    input: {
      type: "object",
      properties: {
        lead_id: { type: "string" },
        rev: { type: "integer", minimum: 0 },
        stage: { type: "string", enum: [...STAGES] },
      },
      required: ["lead_id", "rev", "stage"],
    },
    minRole: "manager",
    write: true,
    module: "crm_pipeline",
    run: async (ctx, input) => {
      const id = str(input.lead_id);
      const rev = num(input.rev);
      const stage = stageOf(input.stage);
      if (!id || rev === null || !stage) return { ok: false, reason: "bad_input" };
      const { moveLead, pipelineBoard } = await import("../../core/pipeline");
      const board = await pipelineBoard(ctx.db, ctx.botId);
      const was = board.columns
        .flatMap((c) => c.cards)
        .find((c) => c.kind === "lead" && c.id === id);
      const r = await moveLead(ctx.db, {
        botId: ctx.botId,
        id,
        rev,
        stage,
        by: `assistant:${ctx.actor}`,
      });
      if (!r.ok) return { ok: false, reason: r.code };
      if (r.value === "stale") return { ok: true, data: { stale: true } };
      return { ok: true, data: { rev: r.value }, before: { stage: was?.stage ?? null } };
    },
    undo: async (ctx, e) => {
      const input = e.input as { lead_id?: unknown } | null;
      const out = e.output as { rev?: unknown } | null;
      const b = e.before as { stage?: unknown } | null;
      const id = str(input?.lead_id);
      const stage = stageOf(b?.stage);
      const rev = Number(out?.rev);
      if (!id || !stage || !Number.isInteger(rev)) return false;
      const { moveLead } = await import("../../core/pipeline");
      const r = await moveLead(ctx.db, {
        botId: ctx.botId,
        id,
        rev,
        stage,
        by: `assistant:${ctx.actor}:undo`,
      });
      return r.ok && r.value !== "stale";
    },
  },
];
