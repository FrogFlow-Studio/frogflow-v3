import { num, str, type AssistantAction } from "./kit";

/** Ограниченные предложения (132, модуль limited_offers): те же функции, что карточка «Акции». */
export const LIMITED_OFFER_ACTIONS: AssistantAction[] = [
  {
    name: "list_limited_offers",
    description:
      "Акции магазина (ограниченные предложения): товар, скидка в процентах или новая цена (в минимальных единицах базовой валюты), начало и конец, лимит штук и сколько продано, идёт ли сейчас. Закончившиеся — за 30 дней.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    module: "limited_offers",
    run: async (ctx) => {
      const { listLimitedOffers } = await import("../../core/limited-offers");
      return { ok: true, data: await listLimitedOffers(ctx.db, ctx.botId) };
    },
  },
  {
    name: "start_limited_offer",
    description:
      "Запустить акцию на товар: product_id, ends_at (ISO-время конца, в будущем), либо percent (1–99), либо new_price_minor (новая цена в минимальных единицах базовой валюты, ниже цены товара); limit — сколько штук (необязательно), starts_at — начало (необязательно, иначе сейчас). Цена со скидкой сразу в боте, Direct и заказе. Откат останавливает акцию.",
    input: {
      type: "object",
      properties: {
        product_id: { type: "string" },
        percent: { type: "integer", minimum: 1, maximum: 99 },
        new_price_minor: { type: "integer", minimum: 0 },
        starts_at: { type: "string" },
        ends_at: { type: "string" },
        limit: { type: "integer", minimum: 1 },
        title: { type: "string", maxLength: 120 },
      },
      required: ["product_id", "ends_at"],
    },
    minRole: "manager",
    write: true,
    module: "limited_offers",
    run: async (ctx, input) => {
      const productId = str(input.product_id);
      const endsAt = str(input.ends_at);
      const percent = input.percent == null ? null : num(input.percent);
      const newPrice = input.new_price_minor == null ? null : num(input.new_price_minor);
      const limit = input.limit == null ? null : num(input.limit);
      if (!productId || !endsAt || Number.isNaN(Date.parse(endsAt))) {
        return { ok: false, reason: "bad_input" };
      }
      if ((percent == null) === (newPrice == null)) return { ok: false, reason: "bad_input" };
      const { saveLimitedOffer } = await import("../../core/limited-offers");
      const r = await saveLimitedOffer(ctx.db, {
        botId: ctx.botId,
        productId,
        percent,
        newPriceMinor: newPrice,
        startsAt: str(input.starts_at),
        endsAt: new Date(endsAt).toISOString(),
        limit,
        title: str(input.title),
        by: `assistant:${ctx.actor}`,
      });
      return r.ok ? { ok: true, data: { id: r.value } } : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const id = str((e.output as { id?: unknown } | null)?.id);
      if (!id) return false;
      const { stopLimitedOffer } = await import("../../core/limited-offers");
      const r = await stopLimitedOffer(ctx.db, ctx.botId, id);
      return r.ok;
    },
  },
  {
    name: "stop_limited_offer",
    description:
      "Остановить акцию по id из list_limited_offers: дальше — обычная цена. Остановленную снова не запустить — заведите новую.",
    input: {
      type: "object",
      properties: { offer_id: { type: "string" } },
      required: ["offer_id"],
    },
    minRole: "manager",
    write: true,
    module: "limited_offers",
    run: async (ctx, input) => {
      const id = str(input.offer_id);
      if (!id) return { ok: false, reason: "bad_input" };
      const { stopLimitedOffer } = await import("../../core/limited-offers");
      const r = await stopLimitedOffer(ctx.db, ctx.botId, id);
      return r.ok ? { ok: true, data: { stopped: r.value } } : { ok: false, reason: r.code };
    },
  },
  {
    name: "announce_limited_offer",
    description:
      "«Позвать покупателей»: одно сообщение о действующей акции (id из list_limited_offers) всем покупателям магазина; за 36 ч до конца им уйдёт одно напоминание. Один раз на акцию. Нужен ответ «Да» собеседника: сначала скажи, какую акцию и что сообщение получат все. Отменить нельзя: сообщение уже у покупателя.",
    input: {
      type: "object",
      properties: { offer_id: { type: "string" } },
      required: ["offer_id"],
    },
    minRole: "manager",
    write: true,
    confirm: true,
    sendsToBuyer: true,
    module: "limited_offers",
    run: async (ctx, input) => {
      const id = str(input.offer_id);
      if (!id) return { ok: false, reason: "bad_input" };
      if (!ctx.confirmId) return { ok: false, reason: "needs_confirmation" };
      const { announceLimitedOffer } = await import("../../core/limited-offers");
      const r = await announceLimitedOffer(ctx.db, ctx.botId, id);
      return r.ok ? { ok: true, data: { queued: r.value } } : { ok: false, reason: r.code };
    },
  },
];
