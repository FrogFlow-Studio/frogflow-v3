import type { AdminT } from "@/app/i18n/admin";
import type { builderStateFn } from "@/app/admin/builder.functions";
import type { Locale } from "@/core/i18n/locale";
import { formatMoneyUi } from "@/core/money/money";

/** Что страница «Свой бот» получает с сервера. */
export type BuilderView = Awaited<ReturnType<typeof builderStateFn>>;
export type DraftView = NonNullable<BuilderView["draft"]>;

/** Общее для всех частей экрана. */
export interface Screen {
  t: AdminT;
  locale: Locale;
  /** Открыт ли ИИ этому магазину. */
  ai: BuilderView["ai"];
  /** Умеет ли платформа слушать голосовые. */
  hear: boolean;
  /** Перечитать состояние с сервера. */
  refresh: () => Promise<void>;
}

/** Ответы сервера о работе ИИ, которые надо показать владельцу словами. */
export type Outcome = string;

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Сумма для экрана: у Звёзд Telegram знак вместо кода валюты. */
export const sumUi = (n: number, currency: string) =>
  currency === "XTR" ? `${n.toLocaleString("ru-RU")}\u00a0⭐` : formatMoneyUi(n, currency);
