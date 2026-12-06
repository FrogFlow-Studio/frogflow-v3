import type { SellerLang } from "../screens";

/** Страница «Рассылки и воронки»: строки панели v4 на 4 языках. */
export const GROWTH = {
  growthTitle: { ru: "Рост", kk: "Өсу", en: "Growth", uz: "O'sish" },
  growthSubtitle: {
    ru: "Рассылки, шаги воронки и промокоды. Скорость ответа — в разговорах.",
    kk: "Хабарламалар, воронка қадамдары және промокодтар. Жауап жылдамдығы — сөйлесулерде.",
    en: "Broadcasts, funnel steps and promo codes. Reply speed stays on Conversations.",
    uz: "Xabarlar, voronka qadamlari va promokodlar. Javob tezligi suhbatlarda.",
  },
  funnelNone: {
    ru: "Воронок нет.",
    kk: "Воронкалар жоқ.",
    en: "There are no funnels.",
    uz: "Voronkalar yo'q.",
  },
  funnelSteps: { ru: "Шаги", kk: "Қадамдар", en: "Steps", uz: "Qadamlar" },
  growthSales: { ru: "Продажи", kk: "Сатылымдар", en: "Sales", uz: "Sotuvlar" },
  growthNoSales: {
    ru: "Продаж пока нет.",
    kk: "Әзірге сатылым жоқ.",
    en: "No sales yet.",
    uz: "Hozircha sotuv yo'q.",
  },
  growthWrote: {
    ru: "написал → оплатил: {paid} из {wrote}",
    kk: "жазды → төледі: {wrote} ішінен {paid}",
    en: "wrote → paid: {paid} of {wrote}",
    uz: "yozdi → to'ladi: {wrote} dan {paid}",
  },
  broadcastSend: {
    ru: "Отправить рассылку",
    kk: "Хабарлама жіберу",
    en: "Send broadcast",
    uz: "Xabar yuborish",
  },
  broadcastRun: {
    ru: "Номер запуска",
    kk: "Іске қосу нөмірі",
    en: "Run id",
    uz: "Ishga tushirish raqami",
  },
  promosStay: { ru: "Промокоды", kk: "Промокодтар", en: "Promo codes", uz: "Promokodlar" },
} satisfies Record<string, Record<SellerLang, string>>;
