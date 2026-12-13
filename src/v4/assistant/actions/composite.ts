import { num, str, type AssistantAction } from "./kit";

/** Товары-наборы (состав), товары-подписки (срок напоминания) и оценки покупателей. */
export const COMPOSITE_ACTIONS: AssistantAction[] = [
  {
    name: "product_bundle",
    description:
      "Состав товара-набора: составляющие (id, название, штук на набор, остаток) и сколько наборов собирается из остатков. Пустой список — товар не набор.",
    input: {
      type: "object",
      properties: { product_id: { type: "string" } },
      required: ["product_id"],
    },
    minRole: "viewer",
    write: false,
    module: "bundles",
    run: async (ctx, input) => {
      const productId = str(input.product_id);
      if (!productId) return { ok: false, reason: "bad_input" };
      const { productBundle } = await import("../../core/bundle-product");
      return { ok: true, data: await productBundle(ctx.db, ctx.botId, productId) };
    },
  },
  {
    name: "set_product_bundle",
    description:
      "Сделать товар набором: parts — составляющие [{product_id, qty}] (до 20, штук 1–99). Продажа набора списывает составляющие со склада, отмена возвращает. Пустой список — товар снова обычный. Набор в наборе нельзя. Откат вернёт прежний состав.",
    input: {
      type: "object",
      properties: {
        product_id: { type: "string" },
        parts: {
          type: "array",
          maxItems: 20,
          items: {
            type: "object",
            properties: { product_id: { type: "string" }, qty: { type: "integer", minimum: 1 } },
            required: ["product_id", "qty"],
          },
        },
      },
      required: ["product_id", "parts"],
    },
    minRole: "manager",
    write: true,
    module: "bundles",
    run: async (ctx, input) => {
      const productId = str(input.product_id);
      const raw = Array.isArray(input.parts) ? (input.parts as Record<string, unknown>[]) : null;
      const parts = raw?.map((x) => ({ productId: str(x?.product_id), qty: num(x?.qty) }));
      if (!productId || !parts || parts.some((x) => !x.productId || x.qty == null))
        return { ok: false, reason: "bad_input" };
      const { productBundle, setProductBundle } = await import("../../core/bundle-product");
      const before = (await productBundle(ctx.db, ctx.botId, productId)).items.map((i) => ({
        productId: i.productId,
        qty: i.qty,
      }));
      const r = await setProductBundle(ctx.db, {
        botId: ctx.botId,
        productId,
        parts: parts as { productId: string; qty: number }[],
        by: `assistant:${ctx.actor}`,
      });
      return r.ok
        ? {
            ok: true,
            data: { items: r.items, active: r.active },
            before: { productId, parts: before },
          }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const b = e.before as { productId?: unknown; parts?: unknown } | null;
      const productId = str(b?.productId);
      if (!productId || !Array.isArray(b?.parts)) return false;
      const { setProductBundle } = await import("../../core/bundle-product");
      const r = await setProductBundle(ctx.db, {
        botId: ctx.botId,
        productId,
        parts: (b.parts as { productId: string; qty: number }[]).map((x) => ({
          productId: String(x.productId),
          qty: Number(x.qty),
        })),
        by: `assistant:${ctx.actor}:undo`,
      });
      return r.ok;
    },
  },
  {
    name: "product_renew_days",
    description:
      "Срок подписки товара: через сколько дней после оплаченного заказа покупателю напомнят продлить; null — товар не подписка.",
    input: {
      type: "object",
      properties: { product_id: { type: "string" } },
      required: ["product_id"],
    },
    minRole: "viewer",
    write: false,
    module: "subscriptions",
    run: async (ctx, input) => {
      const productId = str(input.product_id);
      if (!productId) return { ok: false, reason: "bad_input" };
      const { productRenewDays } = await import("../../core/renewals");
      return { ok: true, data: { days: await productRenewDays(ctx.db, ctx.botId, productId) } };
    },
  },
  {
    name: "set_renew_days",
    description:
      "Сделать товар подпиской: days — через сколько дней после оплаченного заказа напомнить покупателю продлить (7–365), null — не подписка. Автосписания нет: покупатель жмёт «Продлить» и оформляет заново. Откат вернёт прежний срок.",
    input: {
      type: "object",
      properties: {
        product_id: { type: "string" },
        days: { type: ["integer", "null"], minimum: 7, maximum: 365 },
      },
      required: ["product_id", "days"],
    },
    minRole: "manager",
    write: true,
    module: "subscriptions",
    run: async (ctx, input) => {
      const productId = str(input.product_id);
      const days = input.days === null ? null : num(input.days);
      if (!productId || (input.days !== null && days === null))
        return { ok: false, reason: "bad_input" };
      const { productRenewDays, setRenewDays } = await import("../../core/renewals");
      const before = await productRenewDays(ctx.db, ctx.botId, productId);
      const r = await setRenewDays(ctx.db, { botId: ctx.botId, productId, days });
      return r.ok
        ? { ok: true, data: { days: r.days }, before: { productId, days: before } }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const b = e.before as { productId?: unknown; days?: unknown } | null;
      const productId = str(b?.productId);
      if (!productId) return false;
      const { setRenewDays } = await import("../../core/renewals");
      const days = b?.days == null ? null : Number(b.days);
      return (await setRenewDays(ctx.db, { botId: ctx.botId, productId, days })).ok;
    },
  },
  {
    name: "list_reviews",
    description:
      "Оценки покупателей (1–5), новые сверху, по 50: товар, покупатель, оценка, текст (у перенесённых из v3), дата; page — номер страницы с 0. Плюс через сколько дней после выдачи бот просит оценить.",
    input: { type: "object", properties: { page: { type: "integer", minimum: 0 } } },
    minRole: "viewer",
    write: false,
    module: "review_request",
    run: async (ctx, input) => {
      const page = input.page == null ? 0 : num(input.page);
      if (page === null || page < 0) return { ok: false, reason: "bad_input" };
      const { listReviews, reviewAskDays } = await import("../../core/reviews");
      return {
        ok: true,
        data: {
          askDays: await reviewAskDays(ctx.db, ctx.botId),
          ...(await listReviews(ctx.db, ctx.botId, page)),
        },
      };
    },
  },
  {
    name: "set_review_ask_days",
    description:
      "Через сколько дней после выдачи заказа бот один раз попросит покупателя оценить товар (1–30). Откат вернёт прежний срок.",
    input: {
      type: "object",
      properties: { days: { type: "integer", minimum: 1, maximum: 30 } },
      required: ["days"],
    },
    minRole: "manager",
    write: true,
    module: "review_request",
    run: async (ctx, input) => {
      const days = num(input.days);
      if (days === null) return { ok: false, reason: "bad_input" };
      const { reviewAskDays, setReviewAskDays } = await import("../../core/reviews");
      const before = await reviewAskDays(ctx.db, ctx.botId);
      const r = await setReviewAskDays(ctx.db, { botId: ctx.botId, days });
      return r.ok
        ? { ok: true, data: { days: r.days }, before: { days: before } }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const days = Number((e.before as { days?: unknown } | null)?.days);
      if (!Number.isInteger(days)) return false;
      const { setReviewAskDays } = await import("../../core/reviews");
      return (await setReviewAskDays(ctx.db, { botId: ctx.botId, days })).ok;
    },
  },
];
