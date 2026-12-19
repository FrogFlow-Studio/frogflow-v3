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
};
