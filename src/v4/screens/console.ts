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

/** Пример в поле помощника. Пока модель на стоянке, он идёт тем же путём, что «что горит». */
export const BURNING_EXAMPLE = "что горит у магазинов?";

export function isBurningQuestion(text: string): boolean {
  const n = text.trim().toLowerCase().replace(/[?!.]/g, "").replace(/\s+/g, " ");
  return n === "что горит" || n === "что горит у магазинов";
}

export const MOVE_OFF =
  "Перевод выключен: подготовка копирует магазин в v4, флаг обслуживания отсюда не пишется.";

/**
 * Строка в журнале помощника и ссылка на карточку оператора.
 * Админку продавца не открывает: заказа и настройки нет, флаг тот же.
 */
export async function lookAsSeller(
  db: V4Db,
  input: { botId: string; by: string },
): Promise<{ href: string; wroteOrder: false }> {
  await db.call("assistant_note", {
    p_bot_id: input.botId,
    p_actor: input.by,
    p_channel: "operator",
    p_request: "записать в журнал и открыть карточку оператора",
    p_action: "look_as_seller",
    p_input: {},
    p_result: "ok",
    p_output: { read: true },
    p_before: null,
  });
  return {
    href: `/operator/clients/${input.botId}`,
    wroteOrder: false,
  };
}
