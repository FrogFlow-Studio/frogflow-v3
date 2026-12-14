import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "./db";

/**
 * «Все языки» за ×N (165), как v3 multi_language «до оформления»: цифровой товар
 * с файлами на N языках стоит ×N, покупатель получает файлы на всех языках.
 */
export type OrderAllLangs = {
  on: boolean;
  langs: string[];
  /** Сколько прибавит (или уже прибавил) выбор «Все языки». */
  extraMinor: number;
  currency: string;
  /** Кнопку можно нажать сейчас: магазин предлагает, заказ открыт, не оплачен, без скидок. */
  can: boolean;
};

export const ALL_LANGS_REFUSALS = [
  "off",
  "nothing",
  "paid",
  "discounted",
  "closed",
  "not_found",
] as const;
export type AllLangsRefusal = (typeof ALL_LANGS_REFUSALS)[number];

export async function orderAllLangs(
  db: V4Db,
  botId: string,
  orderId: string,
): Promise<OrderAllLangs | null> {
  const raw = (await db.call("order_all_langs", { p_bot_id: botId, p_order_id: orderId }))[0]
    ?.order_all_langs as Record<string, unknown> | null | undefined;
  if (!raw) return null;
  return {
    on: raw.on === true,
    langs: Array.isArray(raw.langs) ? raw.langs.map(String) : [],
    extraMinor: Number(raw.extra_minor) || 0,
    currency: String(raw.currency ?? ""),
    can: raw.can === true,
  };
}

export async function setAllLangs(
  db: V4Db,
  input: { botId: string; orderId: string; on: boolean; by: string },
): Promise<{ ok: true } | { ok: false; code: AllLangsRefusal }> {
  const r = (
    await db.call("set_all_langs", {
      p_bot_id: input.botId,
      p_order_id: input.orderId,
      p_on: input.on,
      p_by: input.by,
    })
  )[0]?.set_all_langs;
  if (typeof r !== "string") throw serverFailure("v4.set_all_langs: пустой ответ");
  if (r === "ok") return { ok: true };
  const code = ALL_LANGS_REFUSALS.find((c) => c === r);
  if (!code) throw serverFailure("v4.set_all_langs: неизвестный ответ");
  return { ok: false, code };
}

export async function allLangsOffer(db: V4Db, botId: string): Promise<boolean> {
  return (await db.call("all_langs_offer", { p_bot_id: botId }))[0]?.all_langs_offer === true;
}

export async function setAllLangsOffer(
  db: V4Db,
  input: { botId: string; on: boolean },
): Promise<boolean> {
  const r = (await db.call("set_all_langs_offer", { p_bot_id: input.botId, p_on: input.on }))[0]
    ?.set_all_langs_offer;
  if (typeof r !== "boolean") throw serverFailure("v4.set_all_langs_offer: пустой ответ");
  return r;
}
