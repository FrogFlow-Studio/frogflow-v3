import type { SellerLang } from "../screens";

/** Страница «Оценки» (124): строки панели v4 на 4 языках. */
export const REVIEWS = {
  rvTitle: { ru: "Оценки (v4)", kk: "Бағалар (v4)", en: "Ratings (v4)", uz: "Baholar (v4)" },
  rvSubtitle: {
    ru: "Через несколько дней после выдачи заказа бот один раз просит покупателя оценить товар от 1 до 5. Средняя оценка видна в карточке товара в чате.",
    kk: "Тапсырыс берілгеннен кейін бірнеше күннен соң бот сатып алушыдан тауарды 1-ден 5-ке дейін бір рет бағалауды сұрайды. Орташа баға чаттағы тауар карточкасында көрінеді.",
    en: "A few days after an order is delivered, the bot asks the buyer once to rate the product from 1 to 5. The average rating shows on the product card in the chat.",
    uz: "Buyurtma topshirilgandan bir necha kun o'tib, bot xaridordan mahsulotni 1 dan 5 gacha bir marta baholashni so'raydi. O'rtacha baho chatdagi mahsulot kartasida ko'rinadi.",
  },
  rvDays: {
    ru: "Через сколько дней после выдачи просить (1–30)",
    kk: "Берілгеннен кейін неше күнде сұрау (1–30)",
    en: "Days after delivery to ask (1–30)",
    uz: "Topshirilgandan necha kun keyin so'rash (1–30)",
  },
  rvSave: { ru: "Сохранить", kk: "Сақтау", en: "Save", uz: "Saqlash" },
  rvSaved: { ru: "Сохранено", kk: "Сақталды", en: "Saved", uz: "Saqlandi" },
  rvBad: {
    ru: "Нужно целое число от 1 до 30",
    kk: "1-ден 30-ға дейінгі бүтін сан керек",
    en: "Enter a whole number from 1 to 30",
    uz: "1 dan 30 gacha butun son kiriting",
  },
  rvNone: {
    ru: "Оценок пока нет",
    kk: "Әзірге бағалар жоқ",
    en: "No ratings yet",
    uz: "Hozircha baholar yo'q",
  },
  rvProduct: { ru: "Товар", kk: "Тауар", en: "Product", uz: "Mahsulot" },
  rvBuyer: { ru: "Покупатель", kk: "Сатып алушы", en: "Buyer", uz: "Xaridor" },
  rvRating: { ru: "Оценка", kk: "Баға", en: "Rating", uz: "Baho" },
  rvDate: { ru: "Когда", kk: "Қашан", en: "When", uz: "Qachon" },
  rvMigrated: {
    ru: "перенесено из v3",
    kk: "v3-тен көшірілді",
    en: "moved from v3",
    uz: "v3 dan ko'chirildi",
  },
  rvMore: { ru: "Дальше", kk: "Әрі қарай", en: "Next", uz: "Keyingi" },
  rvBack: { ru: "Назад", kk: "Артқа", en: "Back", uz: "Orqaga" },
} satisfies Record<string, Record<SellerLang, string>>;
