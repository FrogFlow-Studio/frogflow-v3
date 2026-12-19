import { normalizeCode } from "@/core/discounts/pure";
import type { UndoCall } from "./undo.server";

/**
 * «Как было» для отката действий помощника. Рецепт снимает состояние до
 * записи и после успеха отдаёт вызов, который его вернёт. Рецепт есть не у
 * каждой функции: где «как было» не собрать точно, отката нет — помощник так
 * и говорит. Неточный откат хуже никакого (затёр бы чужие поля).
 */

/** Чтение функцией панели под той же сессией. */
export type Read = (name: string, data?: unknown) => Promise<unknown>;

export type Recipe = (
  data: Record<string, unknown>,
  read: Read,
) => Promise<((result: unknown) => Promise<UndoCall | null>) | null>;

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" ? (v as Record<string, unknown>) : {};

export const RECIPES: Record<string, Recipe> = {
  // Показ товара на витрине: вернуть прежний флаг.
  setProductActiveFn: async (data, read) => {
    const product = obj(obj(await read("productFn", { id: data.id })).product);
    if (typeof product.is_active !== "boolean") return null;
    const was = product.is_active;
    return async () => ({ name: "setProductActiveFn", data: { id: data.id, active: was } });
  },

  // Правка товара по частям: прежние значения ровно тех полей, что менялись.
  editProductFn: async (data, read) => {
    const product = obj(obj(await read("productFn", { id: data.id })).product);
    if (typeof product.id !== "string") return null;
    const FIELD: Record<string, string> = {
      name: "name",
      description: "description",
      price: "price",
      currency: "currency",
      countryPrices: "country_prices",
      isActive: "is_active",
      stockQuantity: "stock_quantity",
      leadTimeDays: "lead_time_days",
    };
    const changes = obj(data.changes);
    const was: Record<string, unknown> = {};
    for (const k of Object.keys(changes)) {
      const col = FIELD[k];
      if (!col || !(col in product)) return null;
      const v = product[col];
      // Цена в базе numeric — PostgREST отдаёт строкой.
      was[k] =
        k === "price" && typeof v === "string"
          ? Number(v)
          : (v ?? (k === "description" ? "" : null));
    }
    if (!Object.keys(was).length) return null;
    return async () => ({ name: "editProductFn", data: { id: data.id, changes: was } });
  },

  // «О магазине»: вся страница — одним объектом.
  saveStoreAboutFn: async (_data, read) => {
    const before = obj(await read("storeAboutFn"));
    return async () => ({ name: "saveStoreAboutFn", data: before });
  },

  // Текст бота: прежние тексты канала по языкам; языка не было — null (удалить).
  saveBotTextFn: async (data, read) => {
    const rows = (obj(await read("botTextsFn")).rows ?? []) as {
      key: string;
      custom: Record<string, Record<string, string>>;
    }[];
    const row = rows.find((r) => r.key === data.key);
    if (!row) return null;
    const was = row.custom[String(data.channel)] ?? {};
    const texts: Record<string, string | null> = {};
    for (const l of Object.keys(obj(data.texts))) texts[l] = was[l] ?? null;
    return async () => ({
      name: "saveBotTextFn",
      data: { key: data.key, channel: data.channel, texts },
    });
  },

  // Промокод: изменённый — прежние поля, новый — удалить созданный.
  savePromoCodeFn: async (data, read) => {
    type Promo = {
      id: string;
      code: string;
      discount_type: "percent" | "fixed";
      discount_value: number;
      max_uses: number | null;
      valid_until: string | null;
      is_active: boolean;
      once_per_buyer: boolean;
    };
    const list = async () => ((await read("promoCodesFn")) ?? []) as Promo[];
    if (!data.id) {
      const code = normalizeCode(String(data.code ?? ""));
      return async () => {
        const made = (await list()).find((p) => p.code === code);
        return made ? { name: "deletePromoCodeFn", data: { id: made.id } } : null;
      };
    }
    const was = (await list()).find((p) => p.id === data.id);
    if (!was) return null;
    return async () => ({
      name: "savePromoCodeFn",
      data: {
        id: was.id,
        code: was.code,
        discountType: was.discount_type,
        discountValue: was.discount_value,
        maxUses: was.max_uses,
        validUntil: was.valid_until,
        isActive: was.is_active,
        oncePerBuyer: was.once_per_buyer,
      },
    });
  },

  // Заметка к заказу: прежний текст (или пусто).
  orderNoteFn: async (data, read) => {
    const order = obj(obj(await read("orderFn", { id: data.id })).order);
    if (order.id === undefined || !("admin_note" in order)) return null;
    const was = typeof order.admin_note === "string" ? order.admin_note : null;
    return async () => ({ name: "orderNoteFn", data: { id: data.id, note: was } });
  },

  // Новое дело в списке: id задаёт вызывающий — его и убрать.
  addSellerTodoFn: async (data) => {
    if (typeof data.id !== "string") return null;
    return async () => ({ name: "removeSellerTodoFn", data: { id: data.id } });
  },

  // Минимальная сумма заказа.
  saveMinOrderFn: async (_data, read) => {
    const amount = obj(await read("minOrderFn")).amount;
    if (typeof amount !== "number") return null;
    return async () => ({ name: "saveMinOrderFn", data: { amount } });
  },

  // Бесплатная доставка от суммы: общий порог и пороги зон.
  saveFreeDeliveryFn: async (_data, read) => {
    const r = obj(await read("freeDeliveryFn"));
    if (typeof r.general !== "number" || !Array.isArray(r.zones)) return null;
    const zones: Record<string, number> = {};
    for (const z of r.zones as { id: string; from: number }[]) if (z.from > 0) zones[z.id] = z.from;
    return async () => ({ name: "saveFreeDeliveryFn", data: { general: r.general, zones } });
  },

  // Серии сообщений (возврат ушедших, похожие материалы, воронка): настройка целиком.
  // Прежняя не прошла бы проверку (пустой текст у ни разу не настроенной) — отката нет.
  saveWinbackFn: async (_data, read) => {
    const was = obj(await read("winbackFn"));
    if (typeof was.text1 !== "string" || !was.text1.trim()) return null;
    const { enabled, days1, text1, days2, text2, promo } = was;
    return async () => ({
      name: "saveWinbackFn",
      data: { enabled, days1, text1, days2, text2, promo },
    });
  },
  saveSimilarFn: async (_data, read) => {
    const was = obj(await read("similarFn"));
    if (typeof was.text !== "string" || !was.text.trim()) return null;
    const { enabled, days, text } = was;
    return async () => ({ name: "saveSimilarFn", data: { enabled, days, text } });
  },
  saveFunnelFn: async (_data, read) => {
    const was = obj(await read("funnelFn"));
    if (typeof was.enabled !== "boolean" || !Array.isArray(was.steps)) return null;
    const steps = (was.steps as Record<string, unknown>[]).map((st) => ({
      afterHours: st.afterHours,
      text: st.text,
      catalogButton: st.catalogButton,
    }));
    return async () => ({
      name: "saveFunnelFn",
      data: { enabled: was.enabled, stopOnOrder: was.stopOnOrder, steps },
    });
  },
};
