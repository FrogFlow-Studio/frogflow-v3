import { REPLY_TEXTS } from "../channels/buyer-texts";

/** Строки покупателю, которые бот говорит без модели; сами строки — в channels/buyer-texts.ts. */
export const TEXTS = REPLY_TEXTS;

export const BUYER_LANGS = ["ru", "kk", "en", "uz"] as const;
export type BuyerLang = (typeof BUYER_LANGS)[number];

export const asLang = (v: unknown): BuyerLang =>
  BUYER_LANGS.includes(v as BuyerLang) ? (v as BuyerLang) : "ru";
