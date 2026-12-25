import { VERTICAL_KEYS, type VerticalKey } from "@/core/verticals/registry";
import { isSignupGoods, type SignupGoods } from "@/core/signup/origin";

/**
 * Что регистрируем: нишу магазина, «Свой бот» или товар не из списка ниш. У своего бота ниши
 * нет, магазин заводится с цифровой нишей (без доставки и склада), а раздел конструктора
 * открывается сразу. Пока пункт закрыт (BUILDER_SIGNUP), просьба о своём боте молча становится
 * обычной регистрацией. Товар не из списка (одежда, «другое») — тоже цифровая ниша, без
 * примеров товаров: настройку под товар оператор делает вместе с продавцом.
 */
export function signupChoice(
  vertical: string,
  builder: boolean,
  builderOpen: boolean,
  goods?: string,
): { vertical: VerticalKey; builder: boolean; goods?: SignupGoods } {
  if (builder && builderOpen) return { vertical: "digital", builder: true };
  if (isSignupGoods(goods)) return { vertical: "digital", builder: false, goods };
  const known = VERTICAL_KEYS.includes(vertical as VerticalKey);
  return { vertical: known ? (vertical as VerticalKey) : "digital", builder: false };
}
