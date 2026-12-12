import { attempt } from "../../core/db";
import { sellerReply } from "../../core/depth";
import { caseAction, PANEL_ACTIONS, type PanelAction } from "../../screens/actions";
import { today } from "../../screens/screens";
import { noteCase } from "../../screens/seller-day";
import { str, num, uuid, type AssistantAction } from "./kit";

/** Покупатели и обращения: дела, ответы, быстрые ответы, карточка, блокировка, сделки. */
export const BUYERS_ACTIONS: AssistantAction[] = [
  {
    name: "list_cases",
    description:
      "Открытые дела магазина (то, что ждёт продавца): номер дела, вид, заголовок, о ком, когда открыто, срок, чек на проверке.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => {
      const screen = await today(ctx.db, ctx.botId);
      return {
        ok: true,
        data: screen.cards.map((c) => ({
          case_id: c.id,
          kind: c.kind,
          title: c.title,
          subject: c.subject,
          opened_at: c.openedAt,
          due_at: c.dueAt,
          receipt: Boolean(c.receiptId),
        })),
      };
    },
  },
  {
    name: "case_action",
    description:
      "Решить дело по номеру из list_cases: receipt_accept — принять чек (заказ оплачен), receipt_reject — отклонить чек (нужна причина, её увидит покупатель), return_to_bot — вернуть разговор боту, close_case — закрыть дело.",
    input: {
      type: "object",
      properties: {
        case_id: { type: "string" },
        action: { type: "string", enum: [...PANEL_ACTIONS] },
        reason: { type: "string" },
      },
      required: ["case_id", "action"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const caseId = str(input.case_id);
      const action = (PANEL_ACTIONS as readonly string[]).includes(String(input.action))
        ? (input.action as PanelAction)
        : null;
      if (!caseId || !action) return { ok: false, reason: "bad_input" };
      const reason = str(input.reason);
      const r = await caseAction(ctx.db, {
        botId: ctx.botId,
        caseId,
        action,
        by: ctx.actor,
        ...(reason ? { reason } : {}),
      });
      return r.ok
        ? { ok: true, data: { case_id: caseId, action, ...r } }
        : { ok: false, reason: r.code };
    },
  },
  {
    name: "reply_case",
    description:
      "Ответить покупателю по делу своим текстом (уйдёт ему в чат в течение минуты). Один ответ на дело. Отменить нельзя: сообщение уже у покупателя.",
    input: {
      type: "object",
      properties: { case_id: { type: "string" }, text: { type: "string" } },
      required: ["case_id", "text"],
    },
    minRole: "manager",
    write: true,
    sendsToBuyer: true,
    run: async (ctx, input) => {
      const caseId = str(input.case_id);
      const text = str(input.text);
      if (!caseId || !text || text.length > 4000) return { ok: false, reason: "bad_input" };
      const r = await sellerReply(ctx.db, { botId: ctx.botId, caseId, text, by: ctx.actor });
      if (!r.ok) return { ok: false, reason: r.code };
      return r.value
        ? { ok: true, data: { case_id: caseId, sent: true } }
        : { ok: false, reason: "already" };
    },
  },
  {
    name: "offer_to_case",
    description:
      "Отправить покупателю открытого разговора карточку товара с кнопкой «Купить» (дальше обычное оформление и оплата). Нужен id дела и id активного товара. Instagram/WhatsApp — только в открытое окно 24 часа. Отменить нельзя: сообщение уже у покупателя.",
    input: {
      type: "object",
      properties: { case_id: { type: "string" }, product_id: { type: "string" } },
      required: ["case_id", "product_id"],
    },
    minRole: "manager",
    write: true,
    sendsToBuyer: true,
    run: async (ctx, input) => {
      const caseId = str(input.case_id);
      const productId = str(input.product_id);
      if (!caseId || !productId) return { ok: false, reason: "bad_input" };
      const { offerToCase } = await import("../../channels/offer-card");
      const r = await offerToCase(ctx.db, {
        botId: ctx.botId,
        caseId,
        productId,
        ref: `assistant:${ctx.actor}:${caseId}:${productId}`.slice(0, 80),
      });
      return r === "queued" || r === "repeat"
        ? { ok: true, data: { queued: true, repeat: r === "repeat" } }
        : { ok: false, reason: r };
    },
  },
  {
    name: "list_quick_replies",
    description: "Быстрые ответы продавца (заготовки для ответа покупателю): id, заголовок, текст.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => {
      const { listQuickReplies } = await import("../../seller/quick-replies");
      return { ok: true, data: await listQuickReplies(ctx.db, ctx.botId) };
    },
  },
  {
    name: "add_quick_reply",
    description:
      "Добавить быстрый ответ: заголовок до 60 знаков и текст до 2000. До 50 на магазин; такой же второй раз не добавляется.",
    input: {
      type: "object",
      properties: { title: { type: "string" }, body: { type: "string" } },
      required: ["title", "body"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const title = str(input.title);
      const body = str(input.body);
      if (!title || !body) return { ok: false, reason: "bad_input" };
      const { addQuickReply } = await import("../../seller/quick-replies");
      const r = await addQuickReply(ctx.db, {
        botId: ctx.botId,
        title,
        body,
        by: `assistant:${ctx.actor}`,
      });
      return r.ok ? { ok: true, data: { id: r.id } } : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const id = str((e.output as { id?: unknown } | null)?.id);
      if (!id) return false;
      const { deleteQuickReply } = await import("../../seller/quick-replies");
      return deleteQuickReply(ctx.db, ctx.botId, id);
    },
  },
  {
    name: "delete_quick_reply",
    description: "Удалить быстрый ответ по id (откат вернёт его).",
    input: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const id = str(input.id);
      if (!id) return { ok: false, reason: "bad_input" };
      const { deleteQuickReply, listQuickReplies } = await import("../../seller/quick-replies");
      const before = (await listQuickReplies(ctx.db, ctx.botId)).find((q) => q.id === id);
      if (!before) return { ok: false, reason: "not_found" };
      const gone = await deleteQuickReply(ctx.db, ctx.botId, id);
      return gone
        ? { ok: true, data: { deleted: true }, before: { title: before.title, body: before.body } }
        : { ok: false, reason: "not_found" };
    },
    undo: async (ctx, e) => {
      const b = e.before as { title?: unknown; body?: unknown } | null;
      const title = str(b?.title);
      const body = str(b?.body);
      if (!title || !body) return false;
      const { addQuickReply } = await import("../../seller/quick-replies");
      const r = await addQuickReply(ctx.db, {
        botId: ctx.botId,
        title,
        body,
        by: `assistant:${ctx.actor}:undo`,
      });
      return r.ok;
    },
  },
  {
    name: "reply_speed",
    description:
      "Скорость ответа бота за последние days дней (1–90, по умолчанию 7): сколько ответов, медиана и 90-й процентиль в миллисекундах от входящего до готового ответа, сколько дольше 10 секунд, сколько ответов модели и простых.",
    input: {
      type: "object",
      properties: { days: { type: "integer", minimum: 1, maximum: 90 } },
    },
    minRole: "viewer",
    write: false,
    run: async (ctx, input) => {
      const days = num(input.days) ?? 7;
      if (!Number.isInteger(days) || days < 1 || days > 90)
        return { ok: false, reason: "bad_input" };
      const { replySpeed } = await import("../../seller/reply-speed");
      return { ok: true, data: await replySpeed(ctx.db, ctx.botId, days) };
    },
  },
  {
    name: "note_case",
    description: "Записать себе дело одной строкой («перезвонить Айгерим в пятницу»).",
    input: {
      type: "object",
      properties: { line: { type: "string" } },
      required: ["line"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const line = str(input.line);
      if (!line || line.length > 500) return { ok: false, reason: "bad_input" };
      const r = await noteCase(ctx.db, { botId: ctx.botId, line, by: `assistant:${ctx.actor}` });
      return r.ok ? { ok: true, data: { case_id: r.caseId } } : { ok: false, reason: r.code };
    },
  },
  {
    name: "list_buyers",
    description:
      "Покупатели магазина, новые сверху (до 20): имя, страна, язык, каналы связи, сколько заказов и сколько оплачено, когда последний заказ.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => {
      const rows = await ctx.db.call("buyers_export", { p_bot_id: ctx.botId, p_limit: 20 });
      return {
        ok: true,
        data: rows.map((r) => ({
          buyer_id: r.buyer_id,
          name: r.name,
          country: r.country,
          language: r.language,
          contacts: r.contacts,
          orders: Number(r.orders ?? 0),
          paid_orders: Number(r.paid_orders ?? 0),
          last_order_at: r.last_order_at,
        })),
      };
    },
  },
  {
    name: "buyer_card",
    description:
      "Карточка покупателя Telegram по его числовому id: сколько заказов, заблокирован ли, язык, канал.",
    input: {
      type: "object",
      properties: { telegram_id: { type: "string" } },
      required: ["telegram_id"],
    },
    minRole: "viewer",
    write: false,
    run: async (ctx, input) => {
      const id = str(input.telegram_id);
      if (!id || !/^\d{1,20}$/.test(id)) return { ok: false, reason: "bad_input" };
      const found = await ctx.db.call("find_buyer", {
        p_bot_id: ctx.botId,
        p_channel: "telegram",
        p_external_id: id,
      });
      const buyerId = found[0]?.find_buyer;
      if (typeof buyerId !== "string" || !buyerId) return { ok: false, reason: "not_found" };
      const card = (
        await ctx.db.call("buyer_card", { p_bot_id: ctx.botId, p_buyer_id: buyerId })
      )[0]?.buyer_card;
      return card
        ? { ok: true, data: { buyer_id: buyerId, ...(card as object) } }
        : { ok: false, reason: "not_found" };
    },
  },
  {
    name: "first_week",
    description:
      "Мастер «первые 7 дней»: какой день магазина, шаги до первой продажи (анкета, товар, способ оплаты, первый разговор, первый заказ, первая оплата) — сделан или нет, следующий шаг и подсказка к нему. Веди продавца по шагам по одному.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => {
      const { firstWeek, FIRST_STEP_TEXT } = await import("../../seller/first-week");
      const w = await firstWeek(ctx.db, ctx.botId);
      if (!w) return { ok: false, reason: "no_shop" };
      return {
        ok: true,
        data: {
          ...w,
          next_hint: w.next ? FIRST_STEP_TEXT[w.next].hint.ru : null,
        },
      };
    },
  },
  {
    name: "lost_report",
    description:
      "Последний отчёт «Почему не купили»: неделя, сколько разговоров без оплаты, до трёх причин с советом. null — отчёта ещё не было.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => {
      const { lostReportLast } = await import("../../seller/lost-sales");
      return { ok: true, data: await lostReportLast(ctx.db, ctx.botId) };
    },
  },
  {
    name: "lost_talks",
    description:
      "Разговоры без оплаты за последние days дней (1..30, по умолчанию 7): сколько всего и до 30 свежих, у каждого последние 12 сообщений (кто писал и текст, без имён). Прочитай и назови продавцу частые причины, почему не купили, и что поправить.",
    input: {
      type: "object",
      properties: { days: { type: "integer", minimum: 1, maximum: 30 } },
    },
    minRole: "admin",
    write: false,
    run: async (ctx, input) => {
      const days = num(input.days) ?? 7;
      if (!Number.isInteger(days) || days < 1 || days > 30)
        return { ok: false, reason: "bad_input" };
      const { lostTalks } = await import("../../seller/lost-sales");
      const until = new Date();
      return {
        ok: true,
        data: await lostTalks(ctx.db, {
          botId: ctx.botId,
          since: new Date(until.getTime() - days * 86_400_000),
          until,
        }),
      };
    },
  },
  {
    name: "block_buyer",
    description: "Закрыть покупателю каталог: причина и кто нажал пишутся в журнал команды.",
    input: {
      type: "object",
      properties: { buyer_id: { type: "string" }, reason: { type: "string" } },
      required: ["buyer_id", "reason"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const buyer = uuid(input.buyer_id);
      const reason = str(input.reason);
      if (!buyer || !reason) return { ok: false, reason: "bad_input" };
      await ctx.db.call("block_buyer", {
        p_bot_id: ctx.botId,
        p_buyer_id: buyer,
        p_reason: reason,
        p_by: ctx.actor,
      });
      return { ok: true, data: { blocked: true } };
    },
  },
  {
    name: "unblock_buyer",
    description: "Снять блокировку: каталог снова открывается.",
    input: {
      type: "object",
      properties: { buyer_id: { type: "string" } },
      required: ["buyer_id"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const buyer = uuid(input.buyer_id);
      if (!buyer) return { ok: false, reason: "bad_input" };
      await ctx.db.call("unblock_buyer", {
        p_bot_id: ctx.botId,
        p_buyer_id: buyer,
        p_by: ctx.actor,
      });
      return { ok: true, data: { blocked: false } };
    },
  },
  {
    name: "forget_buyer",
    description:
      "Обезличить покупателя по его просьбе: имя, почта, его тексты и адрес доставки стираются, суммы и номера заказов остаются. Не откатывается. Нужен ответ «Да»: сначала скажи, кого и что будет стёрто. При открытом заказе — отказ, сначала закрыть заказ.",
    input: {
      type: "object",
      properties: { buyer_id: { type: "string" } },
      required: ["buyer_id"],
    },
    minRole: "admin",
    write: true,
    confirm: true,
    run: async (ctx, input) => {
      const buyer = uuid(input.buyer_id);
      if (!buyer) return { ok: false, reason: "bad_input" };
      if (!ctx.confirmId) return { ok: false, reason: "needs_confirmation" };
      const r = await attempt(() =>
        ctx.db.call("forget_buyer", {
          p_bot_id: ctx.botId,
          p_buyer_id: buyer,
          p_by: ctx.actor,
        }),
      );
      if (!r.ok) return { ok: false, reason: r.code };
      return r.value[0]?.forget_buyer === true
        ? { ok: true, data: { forgotten: true } }
        : { ok: false, reason: "not_found" };
    },
  },
  {
    name: "list_deals",
    description: "Сделки из разговоров списком: покупатель, товар, шаг. Холста нет.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => ({
      ok: true,
      data: await ctx.db.call("list_deals", { p_bot_id: ctx.botId }),
    }),
  },
  {
    name: "open_deal",
    description:
      "Открыть сделку из разговора. Пока она открыта, повтор того же покупателя и товара вторую строку не пишет.",
    input: {
      type: "object",
      properties: { buyer_id: { type: "string" }, product_id: { type: "string" } },
      required: ["buyer_id", "product_id"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const buyer = uuid(input.buyer_id);
      const product = uuid(input.product_id);
      if (!buyer || !product) return { ok: false, reason: "bad_input" };
      const rows = await ctx.db.call("open_deal", {
        p_bot_id: ctx.botId,
        p_buyer_id: buyer,
        p_product_id: product,
      });
      return { ok: true, data: { id: rows[0]?.open_deal } };
    },
  },
  {
    name: "move_deal",
    description: "Передвинуть шаг сделки. Реквизиты оплаты эта команда не меняет.",
    input: {
      type: "object",
      properties: { deal_id: { type: "string" }, step: { type: "string" } },
      required: ["deal_id", "step"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const deal = uuid(input.deal_id);
      const step = str(input.step);
      if (!deal || !step) return { ok: false, reason: "bad_input" };
      const rows = await ctx.db.call("move_deal", {
        p_bot_id: ctx.botId,
        p_deal_id: deal,
        p_step: step,
      });
      return { ok: true, data: { step: rows[0]?.move_deal ?? null } };
    },
  },
];
