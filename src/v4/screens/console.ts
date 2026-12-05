import type { V4Db } from "../core/db";

/**
 * Строка пульта. Зелёная читается как «всё хорошо». Красная — «что горит»
 * и имя магазина. Флаг обслуживания отсюда не пишется.
 */
export type ConsoleShop = {
  botId: string;
  name: string;
  /** Бот отвечает. */
  botOk: boolean;
  errors24h: number;
  aiMicroUsd: number;
  subscriptionOk: boolean;
  orders: number;
};

export type ConsoleLine = { light: "green" | "red"; name: string; text: string };

export function consoleRow(shop: ConsoleShop): ConsoleLine {
  const red = !shop.botOk || shop.errors24h > 0 || !shop.subscriptionOk;
  if (!red) return { light: "green", name: shop.name, text: `${shop.name}: всё хорошо` };
  return { light: "red", name: shop.name, text: `Что горит: ${shop.name}` };
}

/** Ответ «что горит». Оплату не ставит. Пустые магазины — «всё хорошо». */
export function burningAnswer(rows: ConsoleLine[]): { text: string; wrotePaid: false } {
  const red = rows.filter((r) => r.light === "red");
  if (!red.length) return { text: "Всё хорошо. Оплату не ставил.", wrotePaid: false };
  return {
    text: `Что горит: ${red.map((r) => r.name).join(", ")}. Оплату не ставил.`,
    wrotePaid: false,
  };
}

export function isBurningQuestion(text: string): boolean {
  return text.trim().toLowerCase().replace(/[?!.]/g, "") === "что горит";
}

/** Магазин не на v4 в схему этим экраном не попадает. */
export function admitV4Shop(servedBy: string | null | undefined): boolean {
  return servedBy === "v4";
}

export const MOVE_OFF = "Перевод выключен. Флаг обслуживания отсюда не пишется.";

/**
 * Утренняя сводка оператору, по-русски, одно сообщение. Покупателю не уходит.
 * Пустые строки никому не пишем. Повтор того же дня молчит.
 */
export async function claimOperatorDigest(
  db: V4Db,
  input: { day: string; rows: ConsoleLine[] },
): Promise<{ audience: "operator"; text: string | null }> {
  const red = input.rows.filter((r) => r.light === "red");
  if (!red.length) return { audience: "operator", text: null };
  const won = (await db.call("claim_operator_digest", { p_day: input.day }))[0]
    ?.claim_operator_digest;
  if (won !== true) return { audience: "operator", text: null };
  return {
    audience: "operator",
    text: `Что горит: ${red.map((r) => r.name).join(", ")}.`,
  };
}

/** Чтение глазами продавца: строка в журнале, заказа и настройки нет, флаг тот же. */
export async function lookAsSeller(
  db: V4Db,
  input: { botId: string; by: string; servedBy: string },
): Promise<{ href: string; servedBy: string; wroteOrder: false }> {
  await db.call("assistant_note", {
    p_bot_id: input.botId,
    p_actor: input.by,
    p_channel: "operator",
    p_request: "посмотреть глазами продавца",
    p_action: "look_as_seller",
    p_input: {},
    p_result: "ok",
    p_output: { read: true },
    p_before: null,
  });
  return {
    href: `/operator/clients/${input.botId}`,
    servedBy: input.servedBy,
    wroteOrder: false,
  };
}
