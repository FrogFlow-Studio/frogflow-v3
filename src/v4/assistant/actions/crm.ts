import { str, type AssistantAction } from "./kit";

/** Вебхук событий заказов в CRM и Таблицы (128, модуль crm_integration): те же функции, что карточка в настройках. */
export const CRM_ACTIONS: AssistantAction[] = [
  {
    name: "get_crm_hook",
    description:
      "Вебхук в CRM или Google Таблицы: адрес (пусто — выключен), задан ли секрет подписи (сам секрет не показывается), какие события заказа уходят (placed — создан, proof — чек, delivered — выдан, rejected — отклонён, status — отменён или истёк, payment — оплата, refund — возврат), и журнал последних 50 отправок с итогом.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    module: "crm_integration",
    run: async (ctx) => {
      const { crmHookOf, crmLog } = await import("../../core/crm");
      return {
        ok: true,
        data: {
          hook: await crmHookOf(ctx.db, ctx.botId),
          log: (await crmLog(ctx.db, ctx.botId)).rows,
        },
      };
    },
  },
  {
    name: "set_crm_hook",
    description:
      "Задать вебхук: url — https-адрес на внешний сервер (пусто — выключить), events — какие события слать. Секрет подписи помощник не меняет: его вводят в настройках. Откат вернёт прежний адрес и события.",
    input: {
      type: "object",
      properties: {
        url: { type: "string", maxLength: 2000 },
        events: {
          type: "array",
          items: {
            type: "string",
            enum: ["placed", "proof", "delivered", "rejected", "status", "payment", "refund"],
          },
        },
      },
      required: ["url", "events"],
    },
    minRole: "admin",
    write: true,
    module: "crm_integration",
    run: async (ctx, input) => {
      const url = typeof input.url === "string" ? input.url.trim() : null;
      if (url === null || !Array.isArray(input.events)) return { ok: false, reason: "bad_input" };
      const { safeWebhookUrl } = await import("@/core/crm/webhook");
      if (url && !safeWebhookUrl(url)) return { ok: false, reason: "crm_url" };
      const { crmHookOf, setCrmHook } = await import("../../core/crm");
      const before = await crmHookOf(ctx.db, ctx.botId);
      const r = await setCrmHook(ctx.db, ctx.botId, {
        url,
        secret: null,
        events: input.events.map(String),
      });
      return r.ok
        ? { ok: true, data: r.hook, before: { url: before.url, events: before.events } }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const b = e.before as { url?: unknown; events?: unknown } | null;
      if (!b || typeof b.url !== "string" || !Array.isArray(b.events)) return false;
      const { setCrmHook } = await import("../../core/crm");
      return (
        await setCrmHook(ctx.db, ctx.botId, {
          url: b.url,
          secret: null,
          events: b.events.map(String),
        })
      ).ok;
    },
  },
  {
    name: "retry_crm_event",
    description:
      "Повторить событие из журнала вебхука, которое не доставлено или с неизвестным итогом (таймаут, 5xx): уйдёт с тем же event_id в ближайшую минуту, CRM может отбросить дубль. id — из журнала get_crm_hook (canRetry: true).",
    input: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
    },
    minRole: "admin",
    write: true,
    module: "crm_integration",
    run: async (ctx, input) => {
      const id = str(input.id);
      if (!id) return { ok: false, reason: "bad_input" };
      const { retryCrm } = await import("../../core/crm");
      return (await retryCrm(ctx.db, ctx.botId, id))
        ? { ok: true, data: { queued: true } }
        : { ok: false, reason: "not_retryable" };
    },
  },
];
