import { attempt } from "../../core/db";
import { listFunnels } from "../../channels/funnel";
import { createPromo, listPromos, setPromoActive } from "../../core/promo";
import { issueGift, redeemGift } from "../../seller/gifts";
import {
  closeGiveaway,
  drawGiveaway,
  listGiveaways,
  rerollGiveaway,
  saveGiveaway,
} from "../../core/giveaways";
import { str, num, uuid, type AssistantAction } from "./kit";

/** Продвижение: промокоды, воронки и рассылка, подарочные сертификаты, розыгрыши. */
export const MARKETING_ACTIONS: AssistantAction[] = [
  {
    name: "list_promos",
    description: "Промокоды магазина: код, скидка, лимит, сколько раз использован, включён ли.",
    input: { type: "object", properties: {} },
    module: "coupons",
    minRole: "viewer",
    write: false,
    run: async (ctx) => ({ ok: true, data: await listPromos(ctx.db, ctx.botId) }),
  },
  {
    name: "create_promo",
    description:
      "Создать промокод. kind: percent (value 1–100) или fixed (value в целых деньгах валюты магазина). max_uses — сколько раз всего, once_per_buyer — один раз на покупателя, expires_at — ISO-дата окончания.",
    input: {
      type: "object",
      properties: {
        code: { type: "string" },
        kind: { type: "string", enum: ["percent", "fixed"] },
        value: { type: "number" },
        max_uses: { type: "integer", minimum: 1 },
        once_per_buyer: { type: "boolean" },
        expires_at: { type: "string" },
      },
      required: ["code", "kind", "value"],
    },
    module: "coupons",
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const code = str(input.code);
      const kind = input.kind === "fixed" ? "fixed" : input.kind === "percent" ? "percent" : null;
      const value = num(input.value);
      if (!code || !kind || !value || value <= 0) return { ok: false, reason: "bad_input" };
      const expires = str(input.expires_at);
      const r = await createPromo(ctx.db, {
        botId: ctx.botId,
        code,
        kind,
        value: kind === "fixed" ? Math.round(value * 100) : Math.round(value),
        currency: null,
        maxUses: num(input.max_uses),
        oncePerBuyer: input.once_per_buyer === true,
        expiresAt:
          expires && !Number.isNaN(Date.parse(expires)) ? new Date(expires).toISOString() : null,
        by: ctx.actor,
      });
      return r.ok
        ? { ok: true, data: { id: r.id, code: code.toUpperCase() } }
        : { ok: false, reason: r.reason };
    },
    // Созданный код не удаляется (по нему могли быть заказы) — выключается.
    undo: async (ctx, e) => {
      const id = num((e.output as { id?: unknown } | null)?.id);
      return id ? setPromoActive(ctx.db, { botId: ctx.botId, id, active: false }) : false;
    },
  },
  {
    name: "set_promo_active",
    description: "Включить или выключить промокод по коду.",
    input: {
      type: "object",
      properties: { code: { type: "string" }, active: { type: "boolean" } },
      required: ["code", "active"],
    },
    module: "coupons",
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const code = str(input.code)?.toUpperCase();
      const promo = code
        ? (await listPromos(ctx.db, ctx.botId)).find((p) => p.code === code)
        : null;
      if (!promo) return { ok: false, reason: "not_found" };
      const active = input.active === true;
      const done = await setPromoActive(ctx.db, { botId: ctx.botId, id: promo.id, active });
      return done
        ? {
            ok: true,
            data: { code: promo.code, active },
            before: { code: promo.code, active: promo.active },
          }
        : { ok: false, reason: "not_found" };
    },
    undo: async (ctx, e) => {
      const before = e.before as { code?: unknown; active?: unknown } | null;
      const code = str(before?.code);
      const promo = code
        ? (await listPromos(ctx.db, ctx.botId)).find((p) => p.code === code)
        : null;
      if (!promo || typeof before?.active !== "boolean") return false;
      return setPromoActive(ctx.db, { botId: ctx.botId, id: promo.id, active: before.active });
    },
  },
  {
    name: "list_funnels",
    description:
      "Воронки и рассылки магазина: номер, имя, запуск (broadcast — рассылка всем покупателям Telegram), шаги.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => ({
      ok: true,
      data: (await listFunnels(ctx.db, ctx.botId)).map((f) => ({
        funnel_id: f.id,
        name: f.name,
        trigger: f.triggerValue ? `${f.triggerKind}:${f.triggerValue}` : f.triggerKind,
        steps: f.steps.map((x) => x.kind),
      })),
    }),
  },
  {
    name: "broadcast",
    description:
      "Разослать рассылку (воронку с запуском broadcast) всем покупателям Telegram. Нужен ответ «Да» собеседника: сначала скажи, какую рассылку и кому. Отменить нельзя: сообщение уже у покупателя.",
    input: {
      type: "object",
      properties: { funnel_id: { type: "string" } },
      required: ["funnel_id"],
    },
    module: "broadcasts",
    minRole: "manager",
    write: true,
    confirm: true,
    sendsToBuyer: true,
    run: async (ctx, input) => {
      const funnelId = str(input.funnel_id);
      if (!funnelId) return { ok: false, reason: "bad_input" };
      if (!ctx.confirmId) return { ok: false, reason: "needs_confirmation" };
      if (!ctx.services?.broadcast) return { ok: false, reason: "unavailable" };
      const report = (await ctx.services.broadcast({
        funnelId,
        runId: `assistant-${ctx.botId.slice(0, 8)}-${ctx.confirmId}`,
      })) as { ok?: boolean; code?: string } | null;
      return report?.ok
        ? { ok: true, data: report }
        : { ok: false, reason: report?.code ?? "failed" };
    },
  },
  {
    name: "issue_gift",
    description:
      "Выпустить один подарочный сертификат: код, номинал в рублях/тенге (не в тиынах) и валюта. Рассылку не запускает: код продавец передаёт сам.",
    input: {
      type: "object",
      properties: {
        code: { type: "string", minLength: 3, maxLength: 32 },
        amount: { type: "number", exclusiveMinimum: 0 },
        currency: { type: "string" },
        buyer_id: { type: "string" },
      },
      required: ["code", "amount", "currency"],
    },
    minRole: "manager",
    write: true,
    module: "gift_certificates",
    // Та же функция, что у кнопки «Выпустить» в панели (v4IssueGiftFn): помощник
    // работает только в магазине v4 (чат уведомлений v4 и панель v4).
    run: async (ctx, input) => {
      const code = str(input.code);
      const amount = num(input.amount);
      const currency = str(input.currency)?.toUpperCase() ?? null;
      const buyer = input.buyer_id === undefined ? null : uuid(input.buyer_id);
      if (
        !code ||
        code.length < 3 ||
        code.length > 32 ||
        amount == null ||
        !(amount > 0) ||
        !currency ||
        !/^[A-Z]{3}$/.test(currency) ||
        (input.buyer_id !== undefined && !buyer)
      )
        return { ok: false, reason: "bad_input" };
      const r = await attempt(() =>
        issueGift(ctx.db, {
          botId: ctx.botId,
          code,
          faceMinor: Math.round(amount * 100),
          currency,
          buyerId: buyer,
          servedBy: "v4",
        }),
      );
      if (!r.ok) return { ok: false, reason: r.code };
      if (!r.value.ok) return { ok: false, reason: r.value.code };
      return r.value.id
        ? {
            ok: true,
            data: { gift_id: r.value.id, code, face_minor: Math.round(amount * 100), currency },
          }
        : { ok: false, reason: "duplicate" };
    },
  },
  {
    name: "redeem_gift",
    description:
      "Погасить сертификат на открытый неоплаченный заказ его покупателя: сумма заказа уменьшается, в истории заказа — событие. Один раз.",
    input: {
      type: "object",
      properties: {
        code: { type: "string" },
        order_id: { type: "string" },
        buyer_id: { type: "string" },
      },
      required: ["code", "order_id", "buyer_id"],
    },
    minRole: "manager",
    write: true,
    confirm: true,
    module: "gift_certificates",
    run: async (ctx, input) => {
      const code = str(input.code);
      const order = uuid(input.order_id);
      const buyer = uuid(input.buyer_id);
      if (!code || !order || !buyer) return { ok: false, reason: "bad_input" };
      const r = await attempt(() =>
        redeemGift(ctx.db, {
          botId: ctx.botId,
          code,
          orderId: order,
          buyerId: buyer,
          servedBy: "v4",
        }),
      );
      if (!r.ok) return { ok: false, reason: r.code };
      if (!r.value.ok) return { ok: false, reason: r.value.code };
      return r.value.amountMinor > 0
        ? { ok: true, data: { amount_minor: r.value.amountMinor } }
        : { ok: false, reason: "not_redeemed" };
    },
  },
  {
    name: "list_giveaways",
    description:
      "Розыгрыши магазина: название, приз, срок, сколько участников, статус (open — идёт приём, closed — приём закрыт, drawn — победители выбраны) и победители. Ссылка участия: t.me/<бот>?start=gw_<id>.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    module: "giveaways",
    run: async (ctx) => ({ ok: true, data: await listGiveaways(ctx.db, ctx.botId) }),
  },
  {
    name: "create_giveaway",
    description:
      "Завести розыгрыш: название, приз, условия текстом, дата окончания приёма (ISO), число победителей 1–50. require_paid — участвует только покупатель с оплаченным заказом после старта. prize_promo_percent — победителю одноразовый промокод на столько процентов (0 — продавец свяжется сам).",
    input: {
      type: "object",
      properties: {
        title: { type: "string" },
        prize: { type: "string" },
        conditions: { type: "string" },
        ends_at: { type: "string" },
        winners: { type: "integer" },
        require_paid: { type: "boolean" },
        prize_promo_percent: { type: "integer" },
      },
      required: ["title", "prize", "ends_at", "winners"],
    },
    minRole: "manager",
    write: true,
    module: "giveaways",
    run: async (ctx, input) => {
      const title = str(input.title);
      const prize = str(input.prize);
      const endsAt = str(input.ends_at);
      const winners = num(input.winners);
      if (!title || !prize || !endsAt || winners == null || Number.isNaN(Date.parse(endsAt)))
        return { ok: false, reason: "bad_input" };
      const r = await saveGiveaway(
        ctx.db,
        ctx.botId,
        {
          title,
          prize,
          conditions: str(input.conditions) ?? "",
          endsAt: new Date(endsAt).toISOString(),
          winners,
          requirePaid: input.require_paid === true,
          prizePromoPercent: num(input.prize_promo_percent) ?? 0,
        },
        ctx.actor,
      );
      return r.ok ? { ok: true, data: { id: r.id } } : { ok: false, reason: r.reason };
    },
  },
  {
    name: "close_giveaway",
    description: "Закрыть приём участников досрочно. Участие уже записанных остаётся.",
    input: {
      type: "object",
      properties: { giveaway_id: { type: "string" } },
      required: ["giveaway_id"],
    },
    minRole: "manager",
    write: true,
    module: "giveaways",
    run: async (ctx, input) => {
      const id = uuid(input.giveaway_id);
      if (!id) return { ok: false, reason: "bad_input" };
      return (await closeGiveaway(ctx.db, ctx.botId, id))
        ? { ok: true, data: { closed: true } }
        : { ok: false, reason: "not_open" };
    },
  },
  {
    name: "draw_giveaway",
    description:
      "Выбрать победителей, когда приём закрыт. Выбор честный и проверяемый (зерно и хеш списка в итоге), повтор итог не меняет. Победителям уходит сообщение и промокод, если он задан. Сотрудники и заблокированные не побеждают.",
    input: {
      type: "object",
      properties: { giveaway_id: { type: "string" } },
      required: ["giveaway_id"],
    },
    minRole: "manager",
    write: true,
    module: "giveaways",
    run: async (ctx, input) => {
      const id = uuid(input.giveaway_id);
      if (!id) return { ok: false, reason: "bad_input" };
      const staff = (await ctx.services?.giveawayStaff?.()) ?? [];
      const r = await drawGiveaway(ctx.db, { botId: ctx.botId, id, staff });
      return r.ok ? { ok: true, data: r.value } : { ok: false, reason: r.code };
    },
  },
  {
    name: "reroll_giveaway",
    description:
      "Заменить победителя следующим по месту того же выбора (например, не вышел на связь). Причина обязательна и видна в итоге. Новому победителю уходит сообщение.",
    input: {
      type: "object",
      properties: {
        giveaway_id: { type: "string" },
        buyer_id: { type: "string" },
        reason: { type: "string" },
      },
      required: ["giveaway_id", "buyer_id", "reason"],
    },
    minRole: "manager",
    write: true,
    module: "giveaways",
    run: async (ctx, input) => {
      const id = uuid(input.giveaway_id);
      const buyer = uuid(input.buyer_id);
      const reason = str(input.reason);
      if (!id || !buyer || !reason) return { ok: false, reason: "bad_input" };
      const staff = (await ctx.services?.giveawayStaff?.()) ?? [];
      const r = await rerollGiveaway(ctx.db, {
        botId: ctx.botId,
        id,
        buyerId: buyer,
        reason,
        staff,
        by: ctx.actor,
      });
      return r.ok ? { ok: true, data: { replacement: r.value } } : { ok: false, reason: r.code };
    },
  },
  {
    name: "get_points_settings",
    description:
      "Программа лояльности: earn_pct — сколько процентов от оплаченного заказа покупатель получает баллами, redeem_pct — какую долю суммы товаров можно оплатить баллами, outstanding — сколько баллов сейчас у всех покупателей. 1 балл = 1 единица основной валюты.",
    input: { type: "object", properties: {} },
    module: "loyalty",
    minRole: "viewer",
    write: false,
    run: async (ctx) => {
      const { pointsSettings } = await import("../../core/points");
      const s = await pointsSettings(ctx.db, ctx.botId);
      return s ? { ok: true, data: s } : { ok: false, reason: "no_shop" };
    },
  },
  {
    name: "get_winback",
    description:
      "Возвратные продажи: включено ли, через сколько дней после последнего заказа первое (days1) и второе (days2, может не быть) сообщение, их тексты ({name}, {promo}) и промокод.",
    input: { type: "object", properties: {} },
    module: "winback",
    minRole: "viewer",
    write: false,
    run: async (ctx) => {
      const { winbackSettings } = await import("../../core/winback");
      return { ok: true, data: await winbackSettings(ctx.db, ctx.botId) };
    },
  },
  {
    name: "set_winback",
    description:
      "Настроить возвратные продажи: enabled, days1 (3–365), text1, days2 (больше days1, до 365, или null — без второго), text2, promo (до 40 знаков, можно пусто). В тексте {name} — имя, {promo} — промокод; строка с {promo} без промокода не уходит. Пишем днём, не чаще одного сообщения в сутки, не старше 180 дней. Откат вернёт прежнее.",
    input: {
      type: "object",
      properties: {
        enabled: { type: "boolean" },
        days1: { type: "integer", minimum: 3, maximum: 365 },
        text1: { type: "string", maxLength: 1000 },
        days2: { type: ["integer", "null"], minimum: 4, maximum: 365 },
        text2: { type: "string", maxLength: 1000 },
        promo: { type: "string", maxLength: 40 },
      },
      required: ["enabled", "days1", "text1", "days2", "text2", "promo"],
    },
    module: "winback",
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const days1 = num(input.days1);
      const days2 = input.days2 === null ? null : num(input.days2);
      if (days1 === null || (input.days2 !== null && days2 === null))
        return { ok: false, reason: "bad_input" };
      const { setWinback, winbackSettings } = await import("../../core/winback");
      const before = await winbackSettings(ctx.db, ctx.botId);
      const r = await setWinback(ctx.db, ctx.botId, {
        enabled: input.enabled === true,
        days1,
        text1: str(input.text1) ?? "",
        days2,
        text2: str(input.text2) ?? "",
        promo: typeof input.promo === "string" ? input.promo : "",
      });
      return r.ok ? { ok: true, data: r.value, before } : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const b = e.before as Record<string, unknown> | null;
      if (!b) return false;
      const { setWinback } = await import("../../core/winback");
      const r = await setWinback(ctx.db, ctx.botId, {
        enabled: b.enabled === true,
        days1: Number(b.days1),
        text1: String(b.text1 ?? ""),
        days2: b.days2 == null ? null : Number(b.days2),
        text2: String(b.text2 ?? ""),
        promo: String(b.promo ?? ""),
      });
      return r.ok;
    },
  },
  {
    name: "get_birthday",
    description:
      "Поздравление с днём рождения: включено ли, текст ({name}, {promo}) и промокод. Уходит покупателю в его день, днём, раз в год.",
    input: { type: "object", properties: {} },
    module: "funnel",
    minRole: "viewer",
    write: false,
    run: async (ctx) => {
      const { birthdayGreeting } = await import("../../core/birthday");
      return { ok: true, data: await birthdayGreeting(ctx.db, ctx.botId) };
    },
  },
  {
    name: "set_birthday",
    description:
      "Настроить поздравление с днём рождения: enabled, text (1–2000 знаков; {name} — имя, {promo} — промокод), promo (до 40 знаков, можно пусто). Откат вернёт прежнее.",
    input: {
      type: "object",
      properties: {
        enabled: { type: "boolean" },
        text: { type: "string", maxLength: 2000 },
        promo: { type: "string", maxLength: 40 },
      },
      required: ["enabled", "text", "promo"],
    },
    module: "funnel",
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const { setBirthdayGreeting, birthdayGreeting } = await import("../../core/birthday");
      const before = await birthdayGreeting(ctx.db, ctx.botId);
      const r = await setBirthdayGreeting(ctx.db, ctx.botId, {
        enabled: input.enabled === true,
        text: str(input.text) ?? "",
        promo: typeof input.promo === "string" ? input.promo : "",
      });
      return r.ok ? { ok: true, data: r.value, before } : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const b = e.before as Record<string, unknown> | null;
      if (!b) return false;
      const { setBirthdayGreeting } = await import("../../core/birthday");
      const r = await setBirthdayGreeting(ctx.db, ctx.botId, {
        enabled: b.enabled === true,
        text: String(b.text ?? ""),
        promo: String(b.promo ?? ""),
      });
      return r.ok;
    },
  },
  {
    name: "get_similar",
    description:
      "«Похожие материалы»: включено ли, через сколько дней после выдачи заказа и текст ({name}). Товары — из «С этим берут» купленных, в наличии и ещё не купленные, до трёх.",
    input: { type: "object", properties: {} },
    module: "winback",
    minRole: "viewer",
    write: false,
    run: async (ctx) => {
      const { similarMaterials } = await import("../../core/similar");
      return { ok: true, data: await similarMaterials(ctx.db, ctx.botId) };
    },
  },
  {
    name: "set_similar",
    description:
      "Настроить «Похожие материалы»: enabled, days (1–60 дней после выдачи), text (1–1000 знаков; {name} — имя). Откат вернёт прежнее.",
    input: {
      type: "object",
      properties: {
        enabled: { type: "boolean" },
        days: { type: "integer", minimum: 1, maximum: 60 },
        text: { type: "string", maxLength: 1000 },
      },
      required: ["enabled", "days", "text"],
    },
    module: "winback",
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const { setSimilarMaterials, similarMaterials } = await import("../../core/similar");
      const before = await similarMaterials(ctx.db, ctx.botId);
      const r = await setSimilarMaterials(ctx.db, ctx.botId, {
        enabled: input.enabled === true,
        days: Number(input.days),
        text: str(input.text) ?? "",
      });
      return r.ok ? { ok: true, data: r.value, before } : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const b = e.before as Record<string, unknown> | null;
      if (!b) return false;
      const { setSimilarMaterials } = await import("../../core/similar");
      const r = await setSimilarMaterials(ctx.db, ctx.botId, {
        enabled: b.enabled === true,
        days: Number(b.days ?? 7),
        text: String(b.text ?? ""),
      });
      return r.ok;
    },
  },
  {
    name: "set_points_rates",
    description:
      "Поставить проценты баллов: earn_pct (0–100) — начисление от оплаченного заказа, redeem_pct (0–100) — сколько процентов суммы товаров можно списать баллами. 0 выключает. Откат вернёт прежние проценты.",
    input: {
      type: "object",
      properties: {
        earn_pct: { type: "number", minimum: 0, maximum: 100 },
        redeem_pct: { type: "number", minimum: 0, maximum: 100 },
      },
      required: ["earn_pct", "redeem_pct"],
    },
    module: "loyalty",
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const earn = num(input.earn_pct);
      const redeem = num(input.redeem_pct);
      if (earn == null || redeem == null || earn < 0 || earn > 100 || redeem < 0 || redeem > 100)
        return { ok: false, reason: "bad_input" };
      const { pointsSettings, setPointsRates } = await import("../../core/points");
      const before = await pointsSettings(ctx.db, ctx.botId);
      if (!before) return { ok: false, reason: "no_shop" };
      const after = await setPointsRates(ctx.db, {
        botId: ctx.botId,
        earnPct: earn,
        redeemPct: redeem,
      });
      return {
        ok: true,
        data: { earn_pct: after.earnPct, redeem_pct: after.redeemPct },
        before: { earn_pct: before.earnPct, redeem_pct: before.redeemPct },
      };
    },
    undo: async (ctx, e) => {
      const before = e.before as { earn_pct?: unknown; redeem_pct?: unknown } | null;
      const earn = num(before?.earn_pct);
      const redeem = num(before?.redeem_pct);
      if (earn == null || redeem == null) return false;
      const { setPointsRates } = await import("../../core/points");
      await setPointsRates(ctx.db, { botId: ctx.botId, earnPct: earn, redeemPct: redeem });
      return true;
    },
  },
];
