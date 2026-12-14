import { lastFulfillmentStep, nextFulfillmentStep } from "../../core/depth";
import {
  ORDER_FILTERS,
  advanceFulfillment,
  ordersPage,
  type OrderFilter,
} from "../../core/platform";
import { COURIER_PROVIDERS, setCourier, setTracking } from "../../core/tracking";
import { str, num, orderByNo, type AssistantAction } from "./kit";

/** Заказы: сводка, поиск, отправка, этапы, виды списка, напоминание об оплате. */
export const ORDERS_ACTIONS: AssistantAction[] = [
  {
    name: "shop_brief",
    description:
      "Сводка магазина: заказы и оплаты за сегодня и 7 дней, сколько ждут оплаты, чеков на проверке, открытых дел, товаров и покупателей. Суммы в минорных единицах (копейки/тиыны).",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => {
      const rows = await ctx.db.call("shop_brief", { p_bot_id: ctx.botId });
      const brief = rows[0]?.shop_brief;
      return brief ? { ok: true, data: brief } : { ok: false, reason: "no_shop" };
    },
  },
  {
    name: "list_orders",
    description:
      "Последние заказы (до 20) с фильтром: all — все, unpaid — ждут оплаты, ship — оплачены и надо отправить, done — выполнены, closed — отменены или просрочены; older_hours — только старше N часов.",
    input: {
      type: "object",
      properties: {
        filter: { type: "string", enum: [...ORDER_FILTERS] },
        older_hours: { type: "integer", minimum: 1, maximum: 720 },
      },
    },
    minRole: "viewer",
    write: false,
    run: async (ctx, input) => {
      const filter = (ORDER_FILTERS as readonly string[]).includes(String(input.filter))
        ? (input.filter as OrderFilter)
        : "all";
      const older = num(input.older_hours);
      const page = await ordersPage(ctx.db, ctx.botId, {
        filter,
        limit: 20,
        olderHours:
          older !== null && Number.isInteger(older) && older >= 1 && older <= 720 ? older : null,
      });
      return { ok: true, data: { total: page.total, orders: page.rows } };
    },
  },
  {
    name: "find_order",
    description: "Заказ по номеру: деньги, состояние, покупатель, товары, шаг выдачи, трек-номер.",
    input: {
      type: "object",
      properties: { no: { type: "integer", minimum: 1 } },
      required: ["no"],
    },
    minRole: "viewer",
    write: false,
    run: async (ctx, input) => {
      const no = num(input.no);
      if (!no || no < 1) return { ok: false, reason: "bad_input" };
      const order = await orderByNo(ctx, Math.trunc(no));
      return order ? { ok: true, data: order } : { ok: false, reason: "not_found" };
    },
  },
  {
    name: "send_tracking",
    description:
      "Отправить покупателю трек-номер или ссылку на отслеживание по номеру заказа (как кнопка на «Сегодня»). Тот же номер второй раз не уходит. Отменить нельзя: сообщение уже у покупателя.",
    input: {
      type: "object",
      properties: { order_no: { type: "integer", minimum: 1 }, text: { type: "string" } },
      required: ["order_no", "text"],
    },
    module: "order_status",
    minRole: "manager",
    write: true,
    sendsToBuyer: true,
    run: async (ctx, input) => {
      const no = num(input.order_no);
      const text = str(input.text);
      if (!no || !text) return { ok: false, reason: "bad_input" };
      const order = await orderByNo(ctx, Math.trunc(no));
      if (!order) return { ok: false, reason: "not_found" };
      const r = await setTracking(ctx.db, {
        botId: ctx.botId,
        orderId: order.orderId,
        text,
        by: ctx.actor,
      });
      return r.ok
        ? {
            ok: true,
            data: { order_no: order.no, outcome: r.value.outcome, tracking: r.value.tracking },
            before: { tracking: order.tracking },
          }
        : { ok: false, reason: r.code };
    },
  },
  {
    name: "hand_to_courier",
    description:
      "Передать заказ курьеру по номеру заказа (как форма «Курьер» на «Заказах»): служба yandex / indrive / own (свой курьер) / other, ссылка на отслеживание https и телефон курьера — по желанию. Покупатель получает сообщение; то же самое второй раз не уходит. Отменить нельзя: сообщение уже у покупателя.",
    input: {
      type: "object",
      properties: {
        order_no: { type: "integer", minimum: 1 },
        provider: { type: "string", enum: [...COURIER_PROVIDERS] },
        url: { type: "string" },
        phone: { type: "string" },
      },
      required: ["order_no", "provider"],
    },
    module: "courier",
    minRole: "manager",
    write: true,
    sendsToBuyer: true,
    run: async (ctx, input) => {
      const no = num(input.order_no);
      const provider = COURIER_PROVIDERS.find((p) => p === input.provider);
      if (!no || !provider) return { ok: false, reason: "bad_input" };
      const order = await orderByNo(ctx, Math.trunc(no));
      if (!order) return { ok: false, reason: "not_found" };
      const r = await setCourier(ctx.db, {
        botId: ctx.botId,
        orderId: order.orderId,
        provider,
        url: str(input.url),
        phone: str(input.phone),
        by: ctx.actor,
      });
      return r.ok
        ? {
            ok: true,
            data: { order_no: order.no, outcome: r.value.outcome, tracking: r.value.tracking },
            before: { tracking: order.tracking },
          }
        : { ok: false, reason: r.code };
    },
  },
  {
    name: "advance_order",
    description:
      "Перевести физический заказ на следующий шаг выдачи (принят → собирается → готов → передан), как кнопка на «Заказах».",
    input: {
      type: "object",
      properties: { order_no: { type: "integer", minimum: 1 } },
      required: ["order_no"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const no = num(input.order_no);
      if (!no) return { ok: false, reason: "bad_input" };
      const order = await orderByNo(ctx, Math.trunc(no));
      if (!order) return { ok: false, reason: "not_found" };
      if (!order.physical) return { ok: false, reason: "not_physical" };
      const last = await lastFulfillmentStep(ctx.db, { botId: ctx.botId, orderId: order.orderId });
      const next = nextFulfillmentStep(last);
      if (!next) return { ok: false, reason: "bad_step" };
      const r = await advanceFulfillment(ctx.db, {
        botId: ctx.botId,
        orderId: order.orderId,
        step: next,
        by: ctx.actor,
      });
      return r.ok
        ? { ok: true, data: { order_no: order.no, step: r.value }, before: { step: last } }
        : { ok: false, reason: r.code };
    },
  },
  {
    name: "day_check",
    description:
      "Сверка дня по поясу магазина: по каждой валюте пришло, сколько ждали по заказам, разница и возвраты; строки расхождений (short — недоплата, over — переплата, other_currency, cancelled — оплата по отменённому, no_order — оплата без заказа). day — YYYY-MM-DD, без него — сегодня.",
    input: { type: "object", properties: { day: { type: "string" } } },
    minRole: "viewer",
    write: false,
    run: async (ctx, input) => {
      const { dayCheck } = await import("../../seller/day-check");
      const day = str(input.day);
      if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return { ok: false, reason: "bad_input" };
      const r = await dayCheck(ctx.db, ctx.botId, day);
      return r ? { ok: true, data: r } : { ok: false, reason: "no_shop" };
    },
  },
  {
    name: "list_order_views",
    description:
      "Сохранённые виды заказов: id, имя, фильтр (all/unpaid/ship/done/closed) и «старше N часов».",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => {
      const { listOrderViews } = await import("../../seller/order-views");
      return { ok: true, data: await listOrderViews(ctx.db, ctx.botId) };
    },
  },
  {
    name: "save_order_view",
    description:
      "Сохранить вид заказов: имя до 40 знаков, фильтр и, если нужно, «старше N часов» (1–720). То же имя — вид заменяется. До 20 видов.",
    input: {
      type: "object",
      properties: {
        name: { type: "string" },
        filter: { type: "string", enum: [...ORDER_FILTERS] },
        older_hours: { type: "integer", minimum: 1, maximum: 720 },
      },
      required: ["name", "filter"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const name = str(input.name);
      const filter = str(input.filter);
      const older = input.older_hours == null ? null : num(input.older_hours);
      if (!name || !filter || !(ORDER_FILTERS as readonly string[]).includes(filter))
        return { ok: false, reason: "bad_input" };
      const { listOrderViews, saveOrderView } = await import("../../seller/order-views");
      const before = (await listOrderViews(ctx.db, ctx.botId)).find((v) => v.name === name) ?? null;
      const r = await saveOrderView(ctx.db, {
        botId: ctx.botId,
        name,
        filter: filter as OrderFilter,
        olderHours: older,
        by: `assistant:${ctx.actor}`,
      });
      return r.ok ? { ok: true, data: { id: r.id }, before } : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const { deleteOrderView, saveOrderView } = await import("../../seller/order-views");
      const b = e.before as { name?: unknown; filter?: unknown; olderHours?: unknown } | null;
      if (b && str(b.name)) {
        const filter = str(b.filter);
        if (!filter || !(ORDER_FILTERS as readonly string[]).includes(filter)) return false;
        const r = await saveOrderView(ctx.db, {
          botId: ctx.botId,
          name: str(b.name)!,
          filter: filter as OrderFilter,
          olderHours: typeof b.olderHours === "number" ? b.olderHours : null,
          by: `assistant:${ctx.actor}:undo`,
        });
        return r.ok;
      }
      const id = str((e.output as { id?: unknown } | null)?.id);
      return id ? deleteOrderView(ctx.db, ctx.botId, id) : false;
    },
  },
  {
    name: "delete_order_view",
    description: "Удалить сохранённый вид заказов по id (откат вернёт его).",
    input: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const id = str(input.id);
      if (!id) return { ok: false, reason: "bad_input" };
      const { deleteOrderView, listOrderViews } = await import("../../seller/order-views");
      const before = (await listOrderViews(ctx.db, ctx.botId)).find((v) => v.id === id);
      if (!before) return { ok: false, reason: "not_found" };
      const gone = await deleteOrderView(ctx.db, ctx.botId, id);
      return gone
        ? { ok: true, data: { deleted: true }, before }
        : { ok: false, reason: "not_found" };
    },
    undo: async (ctx, e) => {
      const b = e.before as { name?: unknown; filter?: unknown; olderHours?: unknown } | null;
      const name = str(b?.name);
      const filter = str(b?.filter);
      if (!name || !filter || !(ORDER_FILTERS as readonly string[]).includes(filter)) return false;
      const { saveOrderView } = await import("../../seller/order-views");
      const r = await saveOrderView(ctx.db, {
        botId: ctx.botId,
        name,
        filter: filter as OrderFilter,
        olderHours: typeof b?.olderHours === "number" ? b.olderHours : null,
        by: `assistant:${ctx.actor}:undo`,
      });
      return r.ok;
    },
  },
  {
    name: "remind_unpaid",
    description:
      "Напомнить об оплате всем покупателям, чьи заказы открыты и не оплачены дольше N часов (1–720). Каждому заказу — одно напоминание навсегда; повтор ничего не шлёт. Рассылка многим — только после «Да». Отменить нельзя: сообщение уже у покупателя.",
    input: {
      type: "object",
      properties: { older_hours: { type: "integer", minimum: 1, maximum: 720 } },
      required: ["older_hours"],
    },
    minRole: "manager",
    write: true,
    confirm: true,
    sendsToBuyer: true,
    run: async (ctx, input) => {
      const older = num(input.older_hours);
      if (older === null) return { ok: false, reason: "bad_input" };
      const { remindUnpaid } = await import("../../seller/order-views");
      const r = await remindUnpaid(ctx.db, {
        botId: ctx.botId,
        olderHours: older,
        by: `assistant:${ctx.actor}`,
      });
      return r.ok ? { ok: true, data: r.data } : { ok: false, reason: r.code };
    },
  },
  {
    name: "cancel_order",
    description:
      "Отменить открытый заказ по номеру с причиной. Оплаченный заказ не отменяется: сначала refund_order. Товар и подарочный сертификат возвращаются сами. Покупателю ничего не пишется. Только после «Да».",
    input: {
      type: "object",
      properties: {
        no: { type: "integer", minimum: 1 },
        reason: { type: "string", maxLength: 500 },
      },
      required: ["no", "reason"],
    },
    minRole: "manager",
    write: true,
    confirm: true,
    run: async (ctx, input) => {
      const no = num(input.no);
      const reason = str(input.reason);
      if (!no || !reason) return { ok: false, reason: "bad_input" };
      const order = await orderByNo(ctx, Math.trunc(no));
      if (!order) return { ok: false, reason: "not_found" };
      const { sellerCancelOrder } = await import("../../core/money/seller-actions");
      const r = await sellerCancelOrder(ctx.db, {
        botId: ctx.botId,
        orderId: order.orderId,
        reason,
        by: `assistant:${ctx.actor}`,
      });
      return r.ok ? { ok: true, data: { cancelled: true } } : { ok: false, reason: r.code };
    },
  },
  {
    name: "record_payment",
    description:
      "Записать оплату заказа вручную (наличные, перевод мимо бота) в валюте заказа, в минорных единицах. Не больше, чем осталось оплатить; отменённый заказ не принимает. Покупателю ничего не пишется. Только после «Да».",
    input: {
      type: "object",
      properties: {
        no: { type: "integer", minimum: 1 },
        amount_minor: { type: "integer", minimum: 1 },
        note: { type: "string", maxLength: 500 },
      },
      required: ["no", "amount_minor"],
    },
    minRole: "manager",
    write: true,
    confirm: true,
    run: async (ctx, input) => {
      const no = num(input.no);
      const amount = num(input.amount_minor);
      if (!no || amount === null || !Number.isSafeInteger(amount))
        return { ok: false, reason: "bad_input" };
      const order = await orderByNo(ctx, Math.trunc(no));
      if (!order) return { ok: false, reason: "not_found" };
      const { sellerRecordPayment } = await import("../../core/money/seller-actions");
      const note = str(input.note);
      const r = await sellerRecordPayment(ctx.db, {
        botId: ctx.botId,
        orderId: order.orderId,
        amountMinor: amount,
        key: crypto.randomUUID(),
        by: `assistant:${ctx.actor}`,
        ...(note ? { note } : {}),
      });
      return r.ok ? { ok: true, data: r.value } : { ok: false, reason: r.code };
    },
  },
  {
    name: "refund_order",
    description:
      "Записать возврат денег по заказу (в минорных единицах, не больше оплаченного) с причиной. Деньги покупателю продавец возвращает сам: это только запись. При полном возврате баллы, промокод и сертификат возвращаются; restock: true — товар заказа на склад (один раз). Покупателю ничего не пишется. Только после «Да».",
    input: {
      type: "object",
      properties: {
        no: { type: "integer", minimum: 1 },
        amount_minor: { type: "integer", minimum: 1 },
        reason: { type: "string", maxLength: 500 },
        restock: { type: "boolean" },
      },
      required: ["no", "amount_minor", "reason"],
    },
    minRole: "manager",
    write: true,
    confirm: true,
    run: async (ctx, input) => {
      const no = num(input.no);
      const amount = num(input.amount_minor);
      const reason = str(input.reason);
      if (!no || amount === null || !Number.isSafeInteger(amount) || !reason)
        return { ok: false, reason: "bad_input" };
      const order = await orderByNo(ctx, Math.trunc(no));
      if (!order) return { ok: false, reason: "not_found" };
      const { sellerRefund } = await import("../../core/money/seller-actions");
      const r = await sellerRefund(ctx.db, {
        botId: ctx.botId,
        orderId: order.orderId,
        amountMinor: amount,
        reason,
        key: crypto.randomUUID(),
        restock: input.restock === true,
        by: `assistant:${ctx.actor}`,
      });
      return r.ok ? { ok: true, data: r.value } : { ok: false, reason: r.code };
    },
  },
  {
    name: "search_shop",
    description:
      "Поиск по магазину одной строкой: заказ по номеру («123» или «#123»), заказы по имени покупателя, товары по названию, покупатели по имени или контакту (телефон, @ник). До 5 каждого вида и флаг «есть ещё».",
    input: {
      type: "object",
      properties: { q: { type: "string" } },
      required: ["q"],
    },
    minRole: "viewer",
    write: false,
    run: async (ctx, input) => {
      const q = str(input.q);
      if (!q || q.length > 100) return { ok: false, reason: "bad_input" };
      const rows = await ctx.db.call("panel_search", { p_bot_id: ctx.botId, p_q: q, p_limit: 5 });
      return { ok: true, data: rows[0]?.panel_search ?? {} };
    },
  },
];
