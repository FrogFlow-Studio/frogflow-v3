import type { VerticalKey } from "@/core/verticals/registry";

/**
 * Ниши, доступные для самостоятельной регистрации на `/signup`:
 * консультанты и индивидуальная 3D-студия подключаются через оператора.
 */
export const SIGNUP_VERTICALS = [
  "digital",
  "confectionery",
  "flowers",
  "courses",
] as const satisfies readonly VerticalKey[];
export type SignupVertical = (typeof SIGNUP_VERTICALS)[number];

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
  const allowed = (SIGNUP_VERTICALS as readonly string[]).includes(vertical);
  return { vertical: allowed ? (vertical as VerticalKey) : "digital", builder: false };
}
