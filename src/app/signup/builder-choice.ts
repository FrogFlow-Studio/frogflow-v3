import { VERTICAL_KEYS, type VerticalKey } from "@/core/verticals/registry";

/**
 * Что регистрируем: нишу магазина или «Свой бот». У своего бота ниши нет, магазин заводится
 * с цифровой нишей (без доставки и склада), а раздел конструктора открывается сразу. Пока пункт
 * закрыт (BUILDER_SIGNUP), просьба о своём боте молча становится обычной регистрацией.
 */
export function signupChoice(
  vertical: string,
  builder: boolean,
  builderOpen: boolean,
): { vertical: VerticalKey; builder: boolean } {
  if (builder && builderOpen) return { vertical: "digital", builder: true };
  const known = VERTICAL_KEYS.includes(vertical as VerticalKey);
  return { vertical: known ? (vertical as VerticalKey) : "digital", builder: false };
}
