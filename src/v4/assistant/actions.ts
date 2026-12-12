import type Anthropic from "@anthropic-ai/sdk";
import { roleAllows, type AdminRole } from "@/core/auth/roles";
import type { ModuleKey } from "@/core/modules/registry";
import { attempt, type V4Db } from "../core/db";
import { lastFulfillmentStep, nextFulfillmentStep, sellerReply } from "../core/depth";
import { caseAction, PANEL_ACTIONS, type PanelAction } from "../screens/actions";
import { today } from "../screens/screens";
import { noteCase } from "../screens/seller-day";
import {
  ORDER_FILTERS,
  advanceFulfillment,
  listLessons,
  listPaymentMethods,
  listProducts,
  moveStock,
  ordersPage,
  savePaymentMethod,
  saveProduct,
  stocktake,
  type OrderFilter,
  setPreorder,
} from "../core/platform";
import { listFunnels } from "../channels/funnel";
import { createPromo, listPromos, setPromoActive } from "../core/promo";
import { saveSellerSettings, sellerSettings } from "../seller/settings";
import type { SellerProfile } from "../seller/prompt";
import { setTracking } from "../core/tracking";
import {
  closeGiveaway,
  drawGiveaway,
  listGiveaways,
  rerollGiveaway,
  saveGiveaway,
} from "../core/giveaways";

/**
 * Действия помощника продавца (план 2А.4). Каждое — та же функция домена, что
 * у кнопки в панели, с той же минимальной ролью: менеджер через помощника не
 * получит прав владельца. Чтение — с роли «наблюдатель», запись — с менеджера.
 * Подтверждение «Да» (2А.8: деньги наружу, рассылка многим, удаление навсегда,
 * реквизиты) — у таких действий confirm: true: модель их только предлагает,
 * выполняет ответ «Да» того же человека (run.ts, 050).
 */

/** То, что живёт за пределами базы (Telegram), подставляет вызывающий. */
export type AssistantServices = {
  broadcast?: (input: { funnelId: string; runId: string }) => Promise<unknown>;
  /** Telegram id сотрудников магазина: в розыгрыше они не побеждают. */
  giveawayStaff?: () => Promise<string[]>;
};

export type ActionCtx = {
  db: V4Db;
  botId: string;
  actor: string;
  services?: AssistantServices;
  /** Номер подтверждённого предложения: ключ «один раз» для рассылки. */
  confirmId?: number;
  /** Модули тарифа магазина: действие модуля без него закрыто, как в панели. */
  modules?: Partial<Record<ModuleKey, boolean>>;
  /** Роль собеседника: откат чужого действия — только если роль разрешает само действие. */
  role?: AdminRole;
};

export type ActionOutcome =
  { ok: true; data: unknown; before?: unknown } | { ok: false; reason: string };

export type AssistantAction = {
  name: string;
  description: string;
  input: Anthropic.Tool["input_schema"];
  minRole: AdminRole;
  write: boolean;
  confirm?: boolean;
  /** Модуль тарифа, без которого действие закрыто (module_off), как кнопка в панели. */
  module?: ModuleKey;
  run: (ctx: ActionCtx, input: Record<string, unknown>) => Promise<ActionOutcome>;
  /**
   * Откат из журнала (2А.8 п.2): вернуть «было». Нет — действие не откатывается
   * (сообщение покупателю уже ушло). true — вернули.
   */
  undo?: (
    ctx: ActionCtx,
    entry: { input: unknown; output: unknown; before: unknown },
  ) => Promise<boolean>;
};

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

async function productByTitle(ctx: ActionCtx, title: string) {
  const matches = (await listProducts(ctx.db, ctx.botId)).filter(
    (p) => p.title.toLowerCase() === title.toLowerCase(),
  );
  if (matches.length !== 1)
    return { ok: false as const, reason: matches.length ? "ambiguous" : "not_found" };
  return { ok: true as const, product: matches[0]! };
}

const PAY_KINDS = [
  "transfer",
  "prodamus",
  "apipay",
  "robokassa",
  "stripe",
  "kaspi",
  "nowpayments",
] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = (v: unknown): string | null => {
  const s = str(v);
  return s && UUID.test(s) ? s.toLowerCase() : null;
};
const schoolBy = (ctx: ActionCtx) => `seller:assistant:${ctx.actor}`;
const PROFILE_FIELDS = ["shop_name", "about", "payment_terms", "delivery_terms", "tone"] as const;

async function orderByNo(ctx: ActionCtx, no: number) {
  const page = await ordersPage(ctx.db, ctx.botId, { no, limit: 1 });
  return page.rows[0] ?? null;
}

export const ASSISTANT_ACTIONS: AssistantAction[] = [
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
    name: "list_products",
    description: "Товары магазина: название, вид, статус, цена (минорные единицы), остаток.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => ({ ok: true, data: await listProducts(ctx.db, ctx.botId) }),
  },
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
    name: "send_tracking",
    description:
      "Отправить покупателю трек-номер или ссылку на отслеживание по номеру заказа (как кнопка на «Сегодня»). Тот же номер второй раз не уходит.",
    input: {
      type: "object",
      properties: { order_no: { type: "integer", minimum: 1 }, text: { type: "string" } },
      required: ["order_no", "text"],
    },
    module: "order_status",
    minRole: "manager",
    write: true,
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
    name: "add_product",
    description:
      "Добавить товар: название, вид (file — файл или курс, club — доступ в клуб на срок), цена в целых деньгах валюты магазина, описание. physical: true — вещь (доставка или самовывоз: торт, букет, книга).",
    input: {
      type: "object",
      properties: {
        title: { type: "string" },
        kind: { type: "string", enum: ["file", "club"] },
        price: { type: "number", minimum: 0 },
        description: { type: "string" },
        physical: { type: "boolean" },
      },
      required: ["title", "kind", "price"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const title = str(input.title);
      const price = num(input.price);
      const kind = input.kind === "club" ? "club" : input.kind === "file" ? "file" : null;
      if (!title || price == null || price < 0 || !kind) return { ok: false, reason: "bad_input" };
      const r = await saveProduct(ctx.db, {
        botId: ctx.botId,
        title,
        kind,
        priceMinor: Math.round(price * 100),
        description: str(input.description),
        physical: input.physical === true,
      });
      return r.ok
        ? { ok: true, data: { product_id: r.value, title } }
        : { ok: false, reason: r.code };
    },
  },
  {
    name: "set_product_price",
    description:
      "Сменить цену товара (по точному названию из list_products), цена в целых деньгах.",
    input: {
      type: "object",
      properties: { title: { type: "string" }, price: { type: "number", minimum: 0 } },
      required: ["title", "price"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const title = str(input.title);
      const price = num(input.price);
      if (!title || price == null || price < 0) return { ok: false, reason: "bad_input" };
      const matches = (await listProducts(ctx.db, ctx.botId)).filter(
        (p) => p.title.toLowerCase() === title.toLowerCase(),
      );
      if (matches.length !== 1)
        return { ok: false, reason: matches.length ? "ambiguous" : "not_found" };
      const p = matches[0]!;
      const r = await saveProduct(ctx.db, {
        botId: ctx.botId,
        productId: p.id,
        title: p.title,
        kind: p.kind === "club" ? "club" : "file",
        priceMinor: Math.round(price * 100),
        description: p.description,
        trackStock: p.trackStock,
      });
      return r.ok
        ? {
            ok: true,
            data: { title: p.title, price_minor: Math.round(price * 100) },
            before: { product_id: p.id, price_minor: p.priceMinor },
          }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const before = e.before as { product_id?: unknown; price_minor?: unknown } | null;
      const p = (await listProducts(ctx.db, ctx.botId)).find((x) => x.id === before?.product_id);
      const price = num(before?.price_minor);
      if (!p || price == null) return false;
      const r = await saveProduct(ctx.db, {
        botId: ctx.botId,
        productId: p.id,
        title: p.title,
        kind: p.kind === "club" ? "club" : "file",
        priceMinor: price,
        description: p.description,
        trackStock: p.trackStock,
      });
      return r.ok;
    },
  },
  {
    name: "list_rates",
    description:
      "Курсы валют магазина: сколько единиц валюты за одну единицу основной валюты. По ним бот считает цену товара в другой валюте, если у товара нет своей цены.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => {
      const { listFxRates } = await import("../seller/media-rates");
      return { ok: true, data: await listFxRates(ctx.db, ctx.botId) };
    },
  },
  {
    name: "set_rate",
    description:
      "Поставить курс валюты (код из трёх латинских букв, например RUB): units_per_base — сколько единиц этой валюты за одну единицу основной валюты магазина. Откат вернёт прежний курс.",
    input: {
      type: "object",
      properties: {
        currency: { type: "string" },
        units_per_base: { type: "number", exclusiveMinimum: 0 },
      },
      required: ["currency", "units_per_base"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const currency = str(input.currency)?.toUpperCase() ?? null;
      const units = num(input.units_per_base);
      if (!currency || !/^[A-Z]{3}$/.test(currency) || units == null || !(units > 0))
        return { ok: false, reason: "bad_input" };
      const { listFxRates, setFxRate } = await import("../seller/media-rates");
      const before = (await listFxRates(ctx.db, ctx.botId)).find((r) => r.currency === currency);
      const r = await setFxRate(ctx.db, { botId: ctx.botId, currency, unitsPerBase: units });
      return r.ok
        ? {
            ok: true,
            data: { currency, units_per_base: units },
            before: { currency, units_per_base: before?.unitsPerBase ?? null },
          }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const before = e.before as { currency?: unknown; units_per_base?: unknown } | null;
      const currency = str(before?.currency);
      const units = num(before?.units_per_base);
      // Курса раньше не было: удалять нечем (решение 2), откат не делаем.
      if (!currency || units == null) return false;
      const { setFxRate } = await import("../seller/media-rates");
      return (await setFxRate(ctx.db, { botId: ctx.botId, currency, unitsPerBase: units })).ok;
    },
  },
  {
    name: "list_variants",
    description:
      "Варианты товара (размер, цвет): id, название, цена, продаётся или снят. product_id — из list_products.",
    input: {
      type: "object",
      properties: { product_id: { type: "string" } },
      required: ["product_id"],
    },
    minRole: "viewer",
    write: false,
    run: async (ctx, input) => {
      const productId = str(input.product_id);
      if (!productId) return { ok: false, reason: "bad_input" };
      const { listVariants } = await import("../seller/variants");
      return { ok: true, data: await listVariants(ctx.db, ctx.botId, productId) };
    },
  },
  {
    name: "save_variant",
    description:
      "Добавить вариант товара («M», «красный») с ценой в целых деньгах; variant_id — переименовать и сменить цену. С вариантами покупатель сначала выбирает вариант. product_id — из list_products.",
    input: {
      type: "object",
      properties: {
        product_id: { type: "string" },
        label: { type: "string" },
        price: { type: "number", minimum: 0 },
        variant_id: { type: "string" },
      },
      required: ["product_id", "label", "price"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const productId = str(input.product_id);
      const label = str(input.label);
      const price = num(input.price);
      if (!productId || !label || price == null || price < 0)
        return { ok: false, reason: "bad_input" };
      const { saveVariant } = await import("../seller/variants");
      const variantId = str(input.variant_id);
      const r = await saveVariant(ctx.db, {
        botId: ctx.botId,
        parentId: productId,
        label,
        priceMinor: Math.round(price * 100),
        ...(variantId ? { variantId } : {}),
      });
      return r.ok
        ? { ok: true, data: { variant_id: r.value, label } }
        : { ok: false, reason: r.code };
    },
  },
  {
    name: "set_variant_active",
    description:
      "Снять вариант товара с продажи (active: false) или вернуть (true). Откат вернёт как было.",
    input: {
      type: "object",
      properties: { variant_id: { type: "string" }, active: { type: "boolean" } },
      required: ["variant_id", "active"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const variantId = str(input.variant_id);
      if (!variantId || typeof input.active !== "boolean")
        return { ok: false, reason: "bad_input" };
      const { setVariantActive } = await import("../seller/variants");
      const done = await setVariantActive(ctx.db, {
        botId: ctx.botId,
        variantId,
        active: input.active,
      });
      return done
        ? {
            ok: true,
            data: { variant_id: variantId, active: input.active },
            before: { variant_id: variantId, active: !input.active },
          }
        : { ok: false, reason: "not_found" };
    },
    undo: async (ctx, e) => {
      const before = e.before as { variant_id?: unknown; active?: unknown } | null;
      const variantId = str(before?.variant_id);
      if (!variantId || typeof before?.active !== "boolean") return false;
      const { setVariantActive } = await import("../seller/variants");
      return setVariantActive(ctx.db, { botId: ctx.botId, variantId, active: before.active });
    },
  },
  {
    name: "currency_prices",
    description:
      "Цены товара в других валютах: своя цена (own) или по курсу. product_id — из list_products.",
    input: {
      type: "object",
      properties: { product_id: { type: "string" } },
      required: ["product_id"],
    },
    minRole: "viewer",
    write: false,
    run: async (ctx, input) => {
      const productId = str(input.product_id);
      if (!productId) return { ok: false, reason: "bad_input" };
      const { listCurrencyPrices } = await import("../seller/media-rates");
      return { ok: true, data: await listCurrencyPrices(ctx.db, ctx.botId, productId) };
    },
  },
  {
    name: "set_currency_price",
    description:
      "Своя цена товара в другой валюте (не основной), в целых деньгах этой валюты: «в рублях 990». price пропущен — снова по курсу. product_id — из list_products. Откат вернёт прежнюю цену.",
    input: {
      type: "object",
      properties: {
        product_id: { type: "string" },
        currency: { type: "string" },
        price: { type: "number", minimum: 0 },
      },
      required: ["product_id", "currency"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const productId = str(input.product_id);
      const currency = str(input.currency)?.toUpperCase() ?? null;
      const price = input.price == null ? null : num(input.price);
      if (!productId || !currency || !/^[A-Z]{3}$/.test(currency))
        return { ok: false, reason: "bad_input" };
      if (input.price != null && (price == null || price < 0))
        return { ok: false, reason: "bad_input" };
      const { listCurrencyPrices, setCurrencyPrice } = await import("../seller/media-rates");
      const was = (await listCurrencyPrices(ctx.db, ctx.botId, productId)).find(
        (p) => p.currency === currency,
      );
      const amountMinor = price == null ? null : Math.round(price * 100);
      const r = await setCurrencyPrice(ctx.db, {
        botId: ctx.botId,
        productId,
        currency,
        amountMinor,
      });
      return r.ok
        ? {
            ok: true,
            data: { product_id: productId, currency, amount_minor: amountMinor },
            before: {
              product_id: productId,
              currency,
              amount_minor: was?.own ? was.amountMinor : null,
            },
          }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const before = e.before as {
        product_id?: unknown;
        currency?: unknown;
        amount_minor?: unknown;
      } | null;
      const productId = str(before?.product_id);
      const currency = str(before?.currency);
      if (!productId || !currency) return false;
      const { setCurrencyPrice } = await import("../seller/media-rates");
      return (
        await setCurrencyPrice(ctx.db, {
          botId: ctx.botId,
          productId,
          currency,
          amountMinor: num(before?.amount_minor),
        })
      ).ok;
    },
  },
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
      "Ответить покупателю по делу своим текстом (уйдёт ему в чат в течение минуты). Один ответ на дело.",
    input: {
      type: "object",
      properties: { case_id: { type: "string" }, text: { type: "string" } },
      required: ["case_id", "text"],
    },
    minRole: "manager",
    write: true,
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
      "Отправить покупателю открытого разговора карточку товара с кнопкой «Купить» (дальше обычное оформление и оплата). Нужен id дела и id активного товара. Instagram/WhatsApp — только в открытое окно 24 часа.",
    input: {
      type: "object",
      properties: { case_id: { type: "string" }, product_id: { type: "string" } },
      required: ["case_id", "product_id"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const caseId = str(input.case_id);
      const productId = str(input.product_id);
      if (!caseId || !productId) return { ok: false, reason: "bad_input" };
      const { offerToCase } = await import("../channels/offer-card");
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
      const { listQuickReplies } = await import("../seller/quick-replies");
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
      const { addQuickReply } = await import("../seller/quick-replies");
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
      const { deleteQuickReply } = await import("../seller/quick-replies");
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
      const { deleteQuickReply, listQuickReplies } = await import("../seller/quick-replies");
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
      const { addQuickReply } = await import("../seller/quick-replies");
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
      const { replySpeed } = await import("../seller/reply-speed");
      return { ok: true, data: await replySpeed(ctx.db, ctx.botId, days) };
    },
  },
  {
    name: "product_links",
    description:
      "«С этим берут» у товара: до 3 связанных живых товаров (id, title) по порядку. Их покупатель видит в карточке товара с кнопками «+ товар».",
    input: {
      type: "object",
      properties: { product_id: { type: "string" } },
      required: ["product_id"],
    },
    minRole: "viewer",
    write: false,
    module: "upsell",
    run: async (ctx, input) => {
      const productId = str(input.product_id);
      if (!productId) return { ok: false, reason: "bad_input" };
      const { productLinks } = await import("../seller/product-links");
      return { ok: true, data: await productLinks(ctx.db, ctx.botId, productId) };
    },
  },
  {
    name: "set_product_links",
    description:
      "Задать «С этим берут» у товара: related — id до 3 других живых товаров магазина по порядку показа; пустой список убирает связи. Список заменяется целиком (откат вернёт прежний).",
    input: {
      type: "object",
      properties: {
        product_id: { type: "string" },
        related: { type: "array", items: { type: "string" }, maxItems: 3 },
      },
      required: ["product_id", "related"],
    },
    minRole: "manager",
    write: true,
    module: "upsell",
    run: async (ctx, input) => {
      const productId = str(input.product_id);
      const related = Array.isArray(input.related) ? input.related.map((x) => str(x)) : null;
      if (!productId || !related || related.some((x) => !x))
        return { ok: false, reason: "bad_input" };
      const { productLinks, setProductLinks } = await import("../seller/product-links");
      const before = (await productLinks(ctx.db, ctx.botId, productId)).map((r) => r.id);
      const r = await setProductLinks(ctx.db, {
        botId: ctx.botId,
        productId,
        related: related as string[],
        by: `assistant:${ctx.actor}`,
      });
      return r.ok
        ? { ok: true, data: { saved: related.length }, before: { productId, related: before } }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const b = e.before as { productId?: unknown; related?: unknown } | null;
      const productId = str(b?.productId);
      if (!productId || !Array.isArray(b?.related)) return false;
      const { setProductLinks } = await import("../seller/product-links");
      const r = await setProductLinks(ctx.db, {
        botId: ctx.botId,
        productId,
        related: b.related.map((x) => String(x)),
        by: `assistant:${ctx.actor}:undo`,
      });
      return r.ok;
    },
  },
  {
    name: "product_texts",
    description:
      "Переводы карточки товара: название и описание по языкам (ru, kk, en, uz). Языка нет в списке — покупатель на нём видит исходный текст товара.",
    input: {
      type: "object",
      properties: { product_id: { type: "string" } },
      required: ["product_id"],
    },
    minRole: "viewer",
    write: false,
    run: async (ctx, input) => {
      const productId = str(input.product_id);
      if (!productId) return { ok: false, reason: "bad_input" };
      const { productTexts } = await import("../seller/product-texts");
      return { ok: true, data: await productTexts(ctx.db, ctx.botId, productId) };
    },
  },
  {
    name: "set_product_text",
    description:
      "Сохранить перевод карточки товара на один язык (ru, kk, en, uz): title до 200 знаков, description до 4000 или пусто. Пустой title убирает перевод. Переводи сам, цены, размеры и названия брендов не меняй. Откат вернёт прежний перевод.",
    input: {
      type: "object",
      properties: {
        product_id: { type: "string" },
        lang: { type: "string", enum: ["ru", "kk", "en", "uz"] },
        title: { type: "string" },
        description: { type: "string" },
      },
      required: ["product_id", "lang", "title"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const productId = str(input.product_id);
      const lang = str(input.lang);
      const title = typeof input.title === "string" ? input.title : null;
      const { TEXT_LANGS, productTexts, setProductText } = await import("../seller/product-texts");
      if (
        !productId ||
        title === null ||
        !(TEXT_LANGS as readonly (string | null)[]).includes(lang)
      )
        return { ok: false, reason: "bad_input" };
      const l = lang as (typeof TEXT_LANGS)[number];
      const before = (await productTexts(ctx.db, ctx.botId, productId)).find((t) => t.lang === l);
      const r = await setProductText(ctx.db, {
        botId: ctx.botId,
        productId,
        lang: l,
        title,
        description: str(input.description),
        by: `assistant:${ctx.actor}`,
      });
      return r.ok
        ? {
            ok: true,
            data: { saved: true },
            before: {
              productId,
              lang: l,
              title: before?.title ?? "",
              description: before?.description ?? null,
            },
          }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const b = e.before as {
        productId?: unknown;
        lang?: unknown;
        title?: unknown;
        description?: unknown;
      } | null;
      const productId = str(b?.productId);
      const { TEXT_LANGS, setProductText } = await import("../seller/product-texts");
      if (!productId || !(TEXT_LANGS as readonly unknown[]).includes(b?.lang)) return false;
      const r = await setProductText(ctx.db, {
        botId: ctx.botId,
        productId,
        lang: b!.lang as (typeof TEXT_LANGS)[number],
        title: typeof b?.title === "string" ? b.title : "",
        description: str(b?.description),
        by: `assistant:${ctx.actor}:undo`,
      });
      return r.ok;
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
      const { dayCheck } = await import("../seller/day-check");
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
      const { listOrderViews } = await import("../seller/order-views");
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
      const { listOrderViews, saveOrderView } = await import("../seller/order-views");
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
      const { deleteOrderView, saveOrderView } = await import("../seller/order-views");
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
      const { deleteOrderView, listOrderViews } = await import("../seller/order-views");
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
      const { saveOrderView } = await import("../seller/order-views");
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
      "Напомнить об оплате всем покупателям, чьи заказы открыты и не оплачены дольше N часов (1–720). Каждому заказу — одно напоминание навсегда; повтор ничего не шлёт. Рассылка многим — только после «Да».",
    input: {
      type: "object",
      properties: { older_hours: { type: "integer", minimum: 1, maximum: 720 } },
      required: ["older_hours"],
    },
    minRole: "manager",
    write: true,
    confirm: true,
    run: async (ctx, input) => {
      const older = num(input.older_hours);
      if (older === null) return { ok: false, reason: "bad_input" };
      const { remindUnpaid } = await import("../seller/order-views");
      const r = await remindUnpaid(ctx.db, {
        botId: ctx.botId,
        olderHours: older,
        by: `assistant:${ctx.actor}`,
      });
      return r.ok ? { ok: true, data: r.data } : { ok: false, reason: r.code };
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
  {
    name: "set_quiet_hours",
    description:
      "Тихие часы и отпуск продавца: в тихие часы (час «с» и «до» по поясу магазина, 0–23, через полночь можно) и до даты отпуска включительно уведомления продавцу ждут в очереди, утренняя сводка тоже. null — выключить.",
    input: {
      type: "object",
      properties: {
        quiet_from: { type: ["integer", "null"] },
        quiet_to: { type: ["integer", "null"] },
        away_until: { type: ["string", "null"], description: "ГГГГ-ММ-ДД" },
      },
    },
    minRole: "admin",
    write: true,
    module: "notify_in_bot",
    run: async (ctx, input) => {
      const { readSellerQuiet, saveSellerQuiet } = await import("../seller/quiet");
      const before = await readSellerQuiet(ctx.db, ctx.botId);
      const int = (v: unknown) => (typeof v === "number" ? v : null);
      const r = await saveSellerQuiet(ctx.db, ctx.botId, {
        quietFrom: int(input.quiet_from),
        quietTo: int(input.quiet_to),
        awayUntil: typeof input.away_until === "string" ? input.away_until : null,
      });
      return r.ok
        ? {
            ok: true,
            data: { saved: true },
            before: before
              ? {
                  quiet_from: before.quietFrom,
                  quiet_to: before.quietTo,
                  away_until: before.awayUntil,
                }
              : null,
          }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const b = e.before as {
        quiet_from?: unknown;
        quiet_to?: unknown;
        away_until?: unknown;
      } | null;
      if (!b) return false;
      const { saveSellerQuiet } = await import("../seller/quiet");
      const int = (v: unknown) => (typeof v === "number" ? v : null);
      const r = await saveSellerQuiet(ctx.db, ctx.botId, {
        quietFrom: int(b.quiet_from),
        quietTo: int(b.quiet_to),
        awayUntil: typeof b.away_until === "string" ? b.away_until : null,
      });
      return r.ok;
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
    name: "move_stock",
    description:
      "Склад товара (по точному названию): receipt — приход, writeoff — списание, stocktake — пересчёт (qty = сколько есть на самом деле). Себестоимость не пишется.",
    input: {
      type: "object",
      properties: {
        title: { type: "string" },
        reason: { type: "string", enum: ["receipt", "writeoff", "stocktake"] },
        qty: { type: "integer", minimum: 0, maximum: 100000 },
      },
      required: ["title", "reason", "qty"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const title = str(input.title);
      const qty = num(input.qty);
      const reason = input.reason;
      if (
        !title ||
        qty == null ||
        !Number.isInteger(qty) ||
        qty < 0 ||
        qty > 100000 ||
        (reason !== "receipt" && reason !== "writeoff" && reason !== "stocktake") ||
        (reason !== "stocktake" && qty === 0)
      )
        return { ok: false, reason: "bad_input" };
      const found = await productByTitle(ctx, title);
      if (!found.ok) return found;
      const ref = `assistant:${crypto.randomUUID()}`;
      const by = `assistant:${ctx.actor}`;
      const r =
        reason === "stocktake"
          ? await stocktake(ctx.db, {
              botId: ctx.botId,
              productId: found.product.id,
              target: qty,
              externalRef: ref,
              by,
            })
          : await moveStock(ctx.db, {
              botId: ctx.botId,
              productId: found.product.id,
              delta: reason === "writeoff" ? -qty : qty,
              reason,
              externalRef: ref,
              by,
            });
      return r.ok
        ? { ok: true, data: { title: found.product.title, reason, qty, stock: r.value } }
        : { ok: false, reason: r.code };
    },
  },
  {
    name: "set_preorder",
    description:
      "Предзаказ товара со складом (по точному названию): on — принимать заказы, когда остатка нет; from — дата отправки ГГГГ-ММ-ДД (необязательно). Без предзаказа закончившийся товар не продаётся.",
    input: {
      type: "object",
      properties: {
        title: { type: "string" },
        on: { type: "boolean" },
        from: { type: "string" },
      },
      required: ["title", "on"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const title = str(input.title);
      const from = str(input.from) || null;
      if (!title || typeof input.on !== "boolean" || (from && !/^\d{4}-\d{2}-\d{2}$/.test(from)))
        return { ok: false, reason: "bad_input" };
      const found = await productByTitle(ctx, title);
      if (!found.ok) return found;
      const done = await setPreorder(ctx.db, {
        botId: ctx.botId,
        productId: found.product.id,
        on: input.on,
        from,
      });
      return done
        ? { ok: true, data: { title: found.product.title, on: input.on, from } }
        : { ok: false, reason: "stock_off" };
    },
  },
  {
    name: "add_lesson",
    description: "Добавить следующий урок в клуб или курс (по точному названию товара).",
    input: {
      type: "object",
      properties: { product_title: { type: "string" }, lesson_title: { type: "string" } },
      required: ["product_title", "lesson_title"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const title = str(input.product_title);
      const lesson = str(input.lesson_title);
      if (!title || !lesson || lesson.length > 200) return { ok: false, reason: "bad_input" };
      const found = await productByTitle(ctx, title);
      if (!found.ok) return found;
      const id = (
        await ctx.db.call("append_lesson", {
          p_bot_id: ctx.botId,
          p_product_id: found.product.id,
          p_title: lesson,
        })
      )[0]?.append_lesson;
      return typeof id === "string" && id
        ? { ok: true, data: { lesson_id: id, product: found.product.title, title: lesson } }
        : { ok: false, reason: "bad_status" };
    },
  },
  {
    name: "list_streams",
    description:
      "Потоки курса (по точному названию товара-клуба): id, название, старт, конец набора, сколько учеников; и уроки с днём открытия (day — день от старта потока или от покупки, null — сразу).",
    input: {
      type: "object",
      properties: { product_title: { type: "string" } },
      required: ["product_title"],
    },
    minRole: "viewer",
    write: false,
    run: async (ctx, input) => {
      const title = str(input.product_title);
      if (!title) return { ok: false, reason: "bad_input" };
      const found = await productByTitle(ctx, title);
      if (!found.ok) return found;
      const { listStreams } = await import("../seller/streams");
      const { listLessons } = await import("../core/platform");
      const lessons = (await listLessons(ctx.db, ctx.botId))
        .filter((l) => l.productId === found.product.id)
        .map((l) => ({ position: l.position, title: l.title, day: l.openDay }));
      return {
        ok: true,
        data: { streams: await listStreams(ctx.db, ctx.botId, found.product.id), lessons },
      };
    },
  },
  {
    name: "stock_forecast",
    description:
      "Прогноз «кончается»: по продажам за days дней (7..90, по умолчанию 28) — на сколько дней хватит остатка у каждого товара со складом (days_left, отсортировано: скоро кончится — первым). Товаров без продаж в окне нет.",
    input: {
      type: "object",
      properties: { days: { type: "integer", minimum: 7, maximum: 90 } },
    },
    minRole: "viewer",
    write: false,
    run: async (ctx, input) => {
      const days = num(input.days);
      if (days !== null && (!Number.isInteger(days) || days < 7 || days > 90))
        return { ok: false, reason: "bad_input" };
      const { stockForecast } = await import("../seller/stock-forecast");
      return {
        ok: true,
        data: await stockForecast(ctx.db, ctx.botId, days !== null ? { days } : {}),
      };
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
      const { firstWeek, FIRST_STEP_TEXT } = await import("../seller/first-week");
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
      const { lostReportLast } = await import("../seller/lost-sales");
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
      const { lostTalks } = await import("../seller/lost-sales");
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
    name: "add_stream",
    description:
      "Завести поток курса: product_title — точное название товара-клуба, title до 80 знаков, starts_at — старт (ISO с поясом), enroll_until — конец набора (ISO) или пусто (набор до старта). Купившие в набор начинают вместе со старта. До 20 потоков. Откат удалит поток.",
    input: {
      type: "object",
      properties: {
        product_title: { type: "string" },
        title: { type: "string" },
        starts_at: { type: "string" },
        enroll_until: { type: "string" },
      },
      required: ["product_title", "title", "starts_at"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const ptitle = str(input.product_title);
      const title = str(input.title);
      const startsAt = str(input.starts_at);
      const until = str(input.enroll_until);
      const ok = (v: string | null) => v !== null && !Number.isNaN(Date.parse(v));
      if (!ptitle || !title || !ok(startsAt) || (until !== null && !ok(until)))
        return { ok: false, reason: "bad_input" };
      const found = await productByTitle(ctx, ptitle);
      if (!found.ok) return found;
      const { addStream } = await import("../seller/streams");
      const r = await addStream(ctx.db, {
        botId: ctx.botId,
        productId: found.product.id,
        title,
        startsAt: new Date(startsAt!).toISOString(),
        enrollUntil: until ? new Date(until).toISOString() : null,
        by: `assistant:${ctx.actor}`,
      });
      return r.ok ? { ok: true, data: { id: r.id } } : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const id = str((e.output as { id?: unknown } | null)?.id);
      if (!id) return false;
      const { deleteStream } = await import("../seller/streams");
      return deleteStream(ctx.db, ctx.botId, id);
    },
  },
  {
    name: "delete_stream",
    description:
      "Удалить поток курса по id (из list_streams). Его ученики переходят в следующий набор или идут от покупки. Откат вернёт поток.",
    input: {
      type: "object",
      properties: { product_title: { type: "string" }, id: { type: "string" } },
      required: ["product_title", "id"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const ptitle = str(input.product_title);
      const id = str(input.id);
      if (!ptitle || !id) return { ok: false, reason: "bad_input" };
      const found = await productByTitle(ctx, ptitle);
      if (!found.ok) return found;
      const { deleteStream, listStreams } = await import("../seller/streams");
      const before = (await listStreams(ctx.db, ctx.botId, found.product.id)).find(
        (x) => x.id === id,
      );
      if (!before) return { ok: false, reason: "not_found" };
      const gone = await deleteStream(ctx.db, ctx.botId, id);
      return gone
        ? {
            ok: true,
            data: { deleted: true },
            before: {
              productId: found.product.id,
              title: before.title,
              startsAt: before.startsAt,
              enrollUntil: before.enrollUntil,
            },
          }
        : { ok: false, reason: "not_found" };
    },
    undo: async (ctx, e) => {
      const b = e.before as {
        productId?: unknown;
        title?: unknown;
        startsAt?: unknown;
        enrollUntil?: unknown;
      } | null;
      const productId = str(b?.productId);
      const title = str(b?.title);
      const startsAt = str(b?.startsAt);
      if (!productId || !title || !startsAt) return false;
      const { addStream } = await import("../seller/streams");
      const r = await addStream(ctx.db, {
        botId: ctx.botId,
        productId,
        title,
        startsAt,
        enrollUntil: str(b?.enrollUntil),
        by: `assistant:${ctx.actor}:undo`,
      });
      return r.ok;
    },
  },
  {
    name: "set_lesson_day",
    description:
      "День открытия урока курса: product_title — точное название товара-клуба, position — номер урока, day — день от старта потока (или от покупки без потока), 0..365; 0 — сразу. Откат вернёт прежний день.",
    input: {
      type: "object",
      properties: {
        product_title: { type: "string" },
        position: { type: "integer", minimum: 1 },
        day: { type: "integer", minimum: 0, maximum: 365 },
      },
      required: ["product_title", "position", "day"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const ptitle = str(input.product_title);
      const position = num(input.position);
      const day = num(input.day);
      if (!ptitle || position === null || day === null || !Number.isInteger(day))
        return { ok: false, reason: "bad_input" };
      const found = await productByTitle(ctx, ptitle);
      if (!found.ok) return found;
      const { listLessons } = await import("../core/platform");
      const lesson = (await listLessons(ctx.db, ctx.botId)).find(
        (l) => l.productId === found.product.id && l.position === position,
      );
      if (!lesson) return { ok: false, reason: "not_found" };
      const { setLessonDay } = await import("../seller/streams");
      const r = await setLessonDay(ctx.db, {
        botId: ctx.botId,
        lessonId: lesson.id,
        day,
        by: `assistant:${ctx.actor}`,
      });
      return r.ok
        ? {
            ok: true,
            data: { lesson: lesson.title, day },
            before: { lessonId: lesson.id, day: lesson.openDay },
          }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const b = e.before as { lessonId?: unknown; day?: unknown } | null;
      const lessonId = str(b?.lessonId);
      if (!lessonId) return false;
      const { setLessonDay } = await import("../seller/streams");
      const r = await setLessonDay(ctx.db, {
        botId: ctx.botId,
        lessonId,
        day: typeof b?.day === "number" ? b.day : null,
        by: `assistant:${ctx.actor}:undo`,
      });
      return r.ok;
    },
  },
  {
    name: "set_club_chat",
    description:
      "Закрытый чат клуба: product_title — точное название товара-клуба, chat_id — id группы «-100…» или @имя, пустая строка убирает чат. Бот магазина должен быть админом чата с правом приглашать и банить. Ученик с доступом получает одноразовую ссылку, после конца доступа бот убирает его из чата. Откат вернёт прежний чат.",
    input: {
      type: "object",
      properties: { product_title: { type: "string" }, chat_id: { type: "string" } },
      required: ["product_title", "chat_id"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const ptitle = str(input.product_title);
      if (!ptitle || typeof input.chat_id !== "string") return { ok: false, reason: "bad_input" };
      const found = await productByTitle(ctx, ptitle);
      if (!found.ok) return found;
      const { clubChatOf, setClubChat } = await import("../seller/streams");
      const before = await clubChatOf(ctx.db, ctx.botId, found.product.id);
      const r = await setClubChat(ctx.db, {
        botId: ctx.botId,
        productId: found.product.id,
        chatId: input.chat_id.trim() || null,
        by: `assistant:${ctx.actor}`,
      });
      return r.ok
        ? {
            ok: true,
            data: { chat_id: input.chat_id.trim() || null },
            before: { productId: found.product.id, chatId: before },
          }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const b = e.before as { productId?: unknown; chatId?: unknown } | null;
      const productId = str(b?.productId);
      if (!productId) return false;
      const { setClubChat } = await import("../seller/streams");
      const r = await setClubChat(ctx.db, {
        botId: ctx.botId,
        productId,
        chatId: str(b?.chatId),
        by: `assistant:${ctx.actor}:undo`,
      });
      return r.ok;
    },
  },
  {
    name: "set_stream_chat",
    description:
      "Свой закрытый чат потока (вместо чата клуба для учеников этого потока): product_title — точное название товара-клуба, id — поток из list_streams, chat_id — «-100…» или @имя, пустая строка убирает. Откат вернёт прежний чат.",
    input: {
      type: "object",
      properties: {
        product_title: { type: "string" },
        id: { type: "string" },
        chat_id: { type: "string" },
      },
      required: ["product_title", "id", "chat_id"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const ptitle = str(input.product_title);
      const id = str(input.id);
      if (!ptitle || !id || typeof input.chat_id !== "string")
        return { ok: false, reason: "bad_input" };
      const found = await productByTitle(ctx, ptitle);
      if (!found.ok) return found;
      const { listStreams, setStreamChat } = await import("../seller/streams");
      const stream = (await listStreams(ctx.db, ctx.botId, found.product.id)).find(
        (x) => x.id === id,
      );
      if (!stream) return { ok: false, reason: "not_found" };
      const r = await setStreamChat(ctx.db, {
        botId: ctx.botId,
        streamId: id,
        chatId: input.chat_id.trim() || null,
        by: `assistant:${ctx.actor}`,
      });
      return r.ok
        ? {
            ok: true,
            data: { stream: stream.title, chat_id: input.chat_id.trim() || null },
            before: { streamId: id, chatId: stream.chatId },
          }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const b = e.before as { streamId?: unknown; chatId?: unknown } | null;
      const streamId = str(b?.streamId);
      if (!streamId) return false;
      const { setStreamChat } = await import("../seller/streams");
      const r = await setStreamChat(ctx.db, {
        botId: ctx.botId,
        streamId,
        chatId: str(b?.chatId),
        by: `assistant:${ctx.actor}:undo`,
      });
      return r.ok;
    },
  },
  {
    name: "set_lesson_content",
    description:
      "Текст и ссылка урока курса: product_title — точное название товара-клуба, position — номер урока, body — текст до 4000 знаков, link — https-ссылка на видео или документ; пустая строка убирает. Ученик видит их в кабинете, когда урок открылся. Откат вернёт прежнее.",
    input: {
      type: "object",
      properties: {
        product_title: { type: "string" },
        position: { type: "integer", minimum: 1 },
        body: { type: "string" },
        link: { type: "string" },
      },
      required: ["product_title", "position"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const ptitle = str(input.product_title);
      const position = num(input.position);
      if (!ptitle || position === null) return { ok: false, reason: "bad_input" };
      const found = await productByTitle(ctx, ptitle);
      if (!found.ok) return found;
      const { listLessons } = await import("../core/platform");
      const lesson = (await listLessons(ctx.db, ctx.botId)).find(
        (l) => l.productId === found.product.id && l.position === position,
      );
      if (!lesson) return { ok: false, reason: "not_found" };
      const { setLessonContent } = await import("../seller/streams");
      const r = await setLessonContent(ctx.db, {
        botId: ctx.botId,
        lessonId: lesson.id,
        body: input.body === undefined ? lesson.body : str(input.body),
        link: input.link === undefined ? lesson.link : str(input.link),
        by: `assistant:${ctx.actor}`,
      });
      return r.ok
        ? {
            ok: true,
            data: { lesson: lesson.title },
            before: { lessonId: lesson.id, body: lesson.body, link: lesson.link },
          }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const b = e.before as { lessonId?: unknown; body?: unknown; link?: unknown } | null;
      const lessonId = str(b?.lessonId);
      if (!lessonId) return false;
      const { setLessonContent } = await import("../seller/streams");
      const r = await setLessonContent(ctx.db, {
        botId: ctx.botId,
        lessonId,
        body: str(b?.body),
        link: str(b?.link),
        by: `assistant:${ctx.actor}:undo`,
      });
      return r.ok;
    },
  },
  {
    name: "list_payment_methods",
    description: "Способы оплаты магазина: номер, вид, страна, валюта, реквизиты.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => ({ ok: true, data: await listPaymentMethods(ctx.db, ctx.botId) }),
  },
  {
    name: "save_payment_method",
    description:
      "Добавить способ оплаты или сменить реквизиты существующего (method_id из list_payment_methods). Нужен ответ «Да» собеседника: сначала скажи, что именно поменяешь.",
    input: {
      type: "object",
      properties: {
        kind: { type: "string", enum: [...PAY_KINDS] },
        country: {
          type: "string",
          description: "Код страны из 2 букв (для transfer обязателен) или пусто — для всех",
        },
        currency: { type: "string", description: "Код валюты из 3 букв" },
        details: { type: "string" },
        method_id: { type: "string" },
      },
      required: ["kind", "currency", "details"],
    },
    // Реквизиты решают, куда идут деньги покупателей: как в v3
    // (settings.functions savePaymentMethodFn) — только владелец.
    minRole: "owner",
    write: true,
    confirm: true,
    run: async (ctx, input) => {
      const kind = str(input.kind);
      const currency = str(input.currency)?.toUpperCase() ?? null;
      const country = str(input.country)?.toUpperCase() ?? null;
      const details = typeof input.details === "string" ? input.details.trim() : null;
      const methodId = str(input.method_id);
      if (
        !kind ||
        !(PAY_KINDS as readonly string[]).includes(kind) ||
        !currency ||
        !/^[A-Z]{3}$/.test(currency) ||
        (country !== null && !/^[A-Z]{2}$/.test(country)) ||
        details === null ||
        details.length > 2000
      )
        return { ok: false, reason: "bad_input" };
      const prev = methodId
        ? (await listPaymentMethods(ctx.db, ctx.botId)).find((m) => m.id === methodId)
        : undefined;
      if (methodId && !prev) return { ok: false, reason: "not_found" };
      const r = await savePaymentMethod(ctx.db, {
        botId: ctx.botId,
        kind,
        country,
        currency,
        details,
        methodId,
      });
      return r.ok
        ? { ok: true, data: { method_id: r.value, kind, currency }, before: prev ?? null }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const before = e.before as {
        id?: string;
        kind?: string;
        country?: string | null;
        currency?: string;
        details?: string;
      } | null;
      if (!before?.id || !before.kind || !before.currency) return false;
      const r = await savePaymentMethod(ctx.db, {
        botId: ctx.botId,
        kind: before.kind,
        country: before.country ?? null,
        currency: before.currency,
        details: before.details ?? "",
        methodId: before.id,
      });
      return r.ok;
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
      "Разослать рассылку (воронку с запуском broadcast) всем покупателям Telegram. Нужен ответ «Да» собеседника: сначала скажи, какую рассылку и кому.",
    input: {
      type: "object",
      properties: { funnel_id: { type: "string" } },
      required: ["funnel_id"],
    },
    module: "broadcasts",
    minRole: "manager",
    write: true,
    confirm: true,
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
    name: "list_lessons",
    description: "Уроки школы: номер урока, номер товара (курса или клуба), название, позиция.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) =>
      ctx.modules?.courses
        ? { ok: true, data: await listLessons(ctx.db, ctx.botId) }
        : { ok: false, reason: "module_off" },
  },
  {
    name: "student_card",
    description:
      "Карточка ученика по buyer_id (из buyer_card): имя, язык, сколько уроков пройдено, срок доступа, сертификат и все доступы с номерами (access_id для extend_access).",
    input: {
      type: "object",
      properties: { buyer_id: { type: "string" } },
      required: ["buyer_id"],
    },
    minRole: "viewer",
    write: false,
    run: async (ctx, input) => {
      if (!ctx.modules?.courses) return { ok: false, reason: "module_off" };
      const buyerId = uuid(input.buyer_id);
      if (!buyerId) return { ok: false, reason: "bad_input" };
      const card = (
        await ctx.db.call("student_card", { p_bot_id: ctx.botId, p_buyer_id: buyerId })
      )[0]?.student_card;
      if (!card) return { ok: false, reason: "not_found" };
      const access = await ctx.db.call("student_accesses", {
        p_bot_id: ctx.botId,
        p_buyer_id: buyerId,
      });
      return { ok: true, data: { ...(card as object), access } };
    },
  },
  {
    name: "school_action",
    description:
      "Ученик и урок (lesson_id из list_lessons): homework — сдать домашку за ученика (текст в body), reset_quiz — сбросить тест, pause_quiz — поставить тест на паузу.",
    input: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["homework", "reset_quiz", "pause_quiz"] },
        buyer_id: { type: "string" },
        lesson_id: { type: "string" },
        body: { type: "string" },
      },
      required: ["action", "buyer_id", "lesson_id"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      if (!ctx.modules?.courses) return { ok: false, reason: "module_off" };
      const buyerId = uuid(input.buyer_id);
      const lessonId = uuid(input.lesson_id);
      const action = input.action;
      const body = str(input.body);
      if (!buyerId || !lessonId) return { ok: false, reason: "bad_input" };
      const base = { p_bot_id: ctx.botId, p_buyer_id: buyerId, p_lesson_id: lessonId };
      if (action === "homework") {
        if (!body || body.length > 4000) return { ok: false, reason: "bad_input" };
        // Ответ — следующий урок; после последнего его нет, это тоже «сдано».
        const next = (
          await ctx.db.call("submit_homework", { ...base, p_body: body, p_by: schoolBy(ctx) })
        )[0]?.submit_homework;
        return { ok: true, data: { submitted: true, next_lesson_id: next ?? null } };
      }
      if (action === "reset_quiz" || action === "pause_quiz") {
        await ctx.db.call(action, { ...base, p_by: schoolBy(ctx) });
        return { ok: true, data: { action } };
      }
      return { ok: false, reason: "bad_input" };
    },
  },
  {
    name: "issue_certificate",
    description:
      "Выдать сертификат ученику (buyer_id) за курс (точное название товара) на имя holder. Только когда пройдены все уроки курса; один на ученика и курс.",
    input: {
      type: "object",
      properties: {
        buyer_id: { type: "string" },
        product_title: { type: "string" },
        holder: { type: "string" },
      },
      required: ["buyer_id", "product_title", "holder"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      if (!ctx.modules?.courses) return { ok: false, reason: "module_off" };
      const buyerId = uuid(input.buyer_id);
      const title = str(input.product_title);
      const holder = str(input.holder);
      if (!buyerId || !title || !holder || holder.length > 120)
        return { ok: false, reason: "bad_input" };
      const found = await productByTitle(ctx, title);
      if (!found.ok) return found;
      const issued = (
        await ctx.db.call("issue_certificate", {
          p_bot_id: ctx.botId,
          p_buyer_id: buyerId,
          p_product_id: found.product.id,
          p_holder: holder,
        })
      )[0]?.issue_certificate;
      return typeof issued === "string" && issued
        ? { ok: true, data: { holder: issued, product: found.product.title } }
        : { ok: false, reason: "bad_status" };
    },
  },
  {
    name: "extend_access",
    description:
      "Продлить доступ ученика (access_id из student_card) до даты ends_at (ISO, например 2026-12-31T23:59:00+05:00).",
    input: {
      type: "object",
      properties: { access_id: { type: "string" }, ends_at: { type: "string" } },
      required: ["access_id", "ends_at"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      if (!ctx.modules?.courses) return { ok: false, reason: "module_off" };
      const accessId = uuid(input.access_id);
      const raw = str(input.ends_at);
      const at = raw ? new Date(raw) : null;
      if (!accessId || !at || Number.isNaN(at.getTime())) return { ok: false, reason: "bad_input" };
      const id = (
        await ctx.db.call("extend_access", {
          p_bot_id: ctx.botId,
          p_access_id: accessId,
          p_ends_at: at.toISOString(),
          p_by: schoolBy(ctx),
        })
      )[0]?.extend_access;
      return typeof id === "string" && id
        ? { ok: true, data: { access_id: id, ends_at: at.toISOString() } }
        : { ok: false, reason: "bad_status" };
    },
  },
  {
    name: "get_seller_settings",
    description:
      "Анкета ИИ-продавца магазина (имя магазина, о магазине, условия оплаты и доставки, тон, преимущества, примеры ответов, часы ответа) и стоп-слова.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => {
      const s = await sellerSettings(ctx.db, ctx.botId);
      return s
        ? { ok: true, data: { profile: s.profile, spam_words: s.spamWords } }
        : { ok: false, reason: "no_shop" };
    },
  },
  {
    name: "profile_check",
    description:
      "Проверка анкеты ИИ-продавца правилами: нет условий возврата; срок доставки в анкете и в описании товара расходится. Возвращает список замечаний (kind и текст). Глубже проверь сам: прочитай анкету (get_seller_settings) и товары и найди противоречия.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => {
      const { shopProfileIssues, issueText } = await import("../seller/profile-check");
      const issues = await shopProfileIssues(ctx.db, ctx.botId);
      return issues
        ? { ok: true, data: issues.map((i) => ({ ...i, text: issueText(i, "ru") })) }
        : { ok: false, reason: "no_shop" };
    },
  },
  {
    name: "save_seller_settings",
    description:
      "Поменять анкету ИИ-продавца: передай только поля, которые меняешь (пустая строка — убрать поле); spam_words — новый полный список стоп-слов. Только администратор и владелец.",
    input: {
      type: "object",
      properties: {
        shop_name: { type: "string" },
        about: { type: "string" },
        payment_terms: { type: "string" },
        delivery_terms: { type: "string" },
        tone: { type: "string" },
        advantages: { type: "string" },
        voice_examples: { type: "string" },
        work_hours_note: { type: "string" },
        spam_words: { type: "array", items: { type: "string" } },
      },
    },
    minRole: "admin",
    write: true,
    run: async (ctx, input) => {
      const cur = await sellerSettings(ctx.db, ctx.botId);
      if (!cur) return { ok: false, reason: "no_shop" };
      const profile: Record<string, string> = { ...(cur.profile as Record<string, string>) };
      for (const f of PROFILE_FIELDS) {
        const v = input[f];
        if (v === undefined) continue;
        if (typeof v !== "string" || v.length > 2000) return { ok: false, reason: "bad_input" };
        if (v.trim()) profile[f] = v;
        else delete profile[f];
      }
      let spam = cur.spamWords;
      if (input.spam_words !== undefined) {
        if (
          !Array.isArray(input.spam_words) ||
          input.spam_words.length > 500 ||
          input.spam_words.some((w) => typeof w !== "string" || w.length > 200)
        )
          return { ok: false, reason: "bad_input" };
        spam = input.spam_words as string[];
      }
      const r = await saveSellerSettings(ctx.db, {
        botId: ctx.botId,
        profile: profile as SellerProfile,
        spamWords: spam,
        version: cur.version,
      });
      return r.ok
        ? {
            ok: true,
            data: { saved: true },
            before: { profile: cur.profile, spam_words: cur.spamWords },
          }
        : { ok: false, reason: r.code };
    },
    undo: async (ctx, e) => {
      const before = e.before as { profile?: SellerProfile; spam_words?: string[] } | null;
      const cur = await sellerSettings(ctx.db, ctx.botId);
      if (!before?.profile || !cur) return false;
      const r = await saveSellerSettings(ctx.db, {
        botId: ctx.botId,
        profile: before.profile,
        spamWords: before.spam_words ?? [],
        version: cur.version,
      });
      return r.ok;
    },
  },
  {
    name: "profit_by_currency",
    description:
      "Прибыль магазина отдельно от выручки, по каждой валюте. Тенге и доллары не складываются. Себестоимость покупателю не показывается.",
    input: { type: "object", properties: {} },
    module: "profit",
    minRole: "viewer",
    write: false,
    run: async (ctx) => ({
      ok: true,
      data: await ctx.db.call("profit_by_currency", { p_bot_id: ctx.botId }),
    }),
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
    name: "issue_gift",
    description: "Выпустить сертификат одному покупателю. Многим не рассылает.",
    input: { type: "object", properties: { code: { type: "string" } }, required: ["code"] },
    minRole: "manager",
    write: true,
    module: "gift_certificates",
    run: async () => ({ ok: false, reason: "use_panel" }),
  },
  {
    name: "redeem_gift",
    description: "Погасить сертификат один раз. Рассылку не запускает. Пишет панель, не помощник.",
    input: { type: "object", properties: { code: { type: "string" } }, required: ["code"] },
    minRole: "viewer",
    write: false,
    module: "gift_certificates",
    run: async () => ({ ok: false, reason: "use_panel" }),
  },
  {
    name: "issue_pay_request",
    description:
      "Выставить счёт в чат покупателя: сумма и кнопка «Оплатить». Товар этим не отправляется.",
    input: { type: "object", properties: { order_id: { type: "string" } }, required: ["order_id"] },
    minRole: "manager",
    write: true,
    run: async () => ({ ok: false, reason: "use_panel" }),
  },
  {
    name: "set_notify_prefs",
    description: "Галочки уведомлений продавца: чеки, вопросы, новые заказы, остатки.",
    input: { type: "object", properties: { receipts: { type: "boolean" } } },
    minRole: "manager",
    write: true,
    run: async () => ({ ok: false, reason: "use_panel" }),
  },
  {
    name: "save_bundle",
    description:
      "Набор в каталоге: состав, цена и скидка набора. Покупатель получает одну карточку.",
    input: { type: "object", properties: { title: { type: "string" } } },
    minRole: "manager",
    write: true,
    run: async () => ({ ok: false, reason: "use_panel" }),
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
    name: "recent_actions",
    description:
      "Что помощник делал в магазине за 7 дней: номер записи, кто попросил, действие, вход, итог, откатано ли. Номер нужен для undo_action.",
    input: { type: "object", properties: {} },
    minRole: "viewer",
    write: false,
    run: async (ctx) => ({
      ok: true,
      data: await ctx.db.call("assistant_recent", { p_bot_id: ctx.botId, p_limit: 10 }),
    }),
  },
  {
    name: "undo_action",
    description:
      "Откатить действие помощника по номеру записи из recent_actions (в течение 7 дней). Отправленное покупателю сообщение не откатывается.",
    input: {
      type: "object",
      properties: { log_id: { type: "integer", minimum: 1 } },
      required: ["log_id"],
    },
    minRole: "manager",
    write: true,
    run: async (ctx, input) => {
      const id = num(input.log_id);
      if (!id) return { ok: false, reason: "bad_input" };
      const r = await undoAssistantAction(ctx, Math.trunc(id));
      return r.ok ? { ok: true, data: { undone: r.action } } : { ok: false, reason: r.reason };
    },
  },
];

/**
 * Откат записи журнала. Отметку undone_at ставит условная запись до отката
 * (assistant_claim_undo): второе нажатие ничего не делает. Не вышло — отметку снимаем.
 */
export async function undoAssistantAction(
  ctx: ActionCtx,
  logId: number,
): Promise<
  | { ok: true; action: string }
  | { ok: false; reason: "not_found" | "not_undoable" | "failed" | "not_allowed" }
> {
  const rows = await ctx.db.call("assistant_claim_undo", { p_bot_id: ctx.botId, p_log_id: logId });
  const entry = rows[0]?.assistant_claim_undo as
    { action: string; input: unknown; output: unknown; before: unknown } | null | undefined;
  if (!entry) return { ok: false, reason: "not_found" };
  const action = ASSISTANT_ACTIONS.find((a) => a.name === entry.action);
  // Менеджер не откатит реквизиты владельца или настройки администратора: откат —
  // та же запись, что и само действие, с той же минимальной ролью.
  if (action && !roleAllows(ctx.role ?? "viewer", action.minRole)) {
    await ctx.db.call("assistant_unclaim_undo", { p_bot_id: ctx.botId, p_log_id: logId });
    return { ok: false, reason: "not_allowed" };
  }
  let undone = false;
  if (action?.undo) undone = await action.undo(ctx, entry).catch(() => false);
  if (!undone) {
    await ctx.db.call("assistant_unclaim_undo", { p_bot_id: ctx.botId, p_log_id: logId });
    return { ok: false, reason: action?.undo ? "failed" : "not_undoable" };
  }
  return { ok: true, action: entry.action };
}

/** Действия, доступные этой роли (бухгалтеру помощник магазина закрыт, как панель v4). */
/** Действие модуля без модуля закрыто: и в вызове, и при «Да» на предложение. */
export function moduleClosed(action: AssistantAction, ctx: ActionCtx): boolean {
  return action.module !== undefined && ctx.modules?.[action.module] !== true;
}

export function actionsFor(role: AdminRole): AssistantAction[] {
  if (role === "accountant") return [];
  return ASSISTANT_ACTIONS.filter((a) => roleAllows(role, a.minRole));
}

export function toolsOf(actions: AssistantAction[]): Anthropic.Tool[] {
  return actions.map((a) => ({ name: a.name, description: a.description, input_schema: a.input }));
}
