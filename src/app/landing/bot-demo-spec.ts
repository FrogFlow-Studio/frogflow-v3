import type { Locale } from "@/core/i18n/locale";
import { templateSpec } from "@/core/builder/build/templates";
import type { BotSpec } from "@/core/builder/spec";

/** Боты для пробы на странице конструктора: те же готовые боты, что в кабинете. */
export const DEMO_BOTS = ["booking", "tickets", "survey"] as const;
export type DemoBot = (typeof DEMO_BOTS)[number];

/** Чем заполнены места владельца в пробе. Данные вымышленные: номер из нулей ничей. */
const FILL: Record<Locale, Record<string, string>> = {
  ru: {
    "ваш адрес": "Алматы, ул. Примерная, 10",
    "Название события": "Концерт на крыше",
    "дата и время": "суббота, 20:00",
    "номер телефона, имя получателя": "+7 700 000 00 00, Имя Ф.",
    "место и адрес": "Крыша, ул. Примерная, 10",
  },
  kk: {
    мекенжайыңыз: "Алматы, Үлгі көшесі, 10",
    "Іс-шара атауы": "Шатырдағы концерт",
    "күні мен уақыты": "сенбі, 20:00",
    "телефон нөмірі, алушының аты": "+7 700 000 00 00, Аты Т.",
    "орны мен мекенжайы": "Шатыр, Үлгі көшесі, 10",
  },
  en: {
    "your address": "10 Sample Street, Almaty",
    "Event name": "Rooftop concert",
    "date and time": "Saturday, 8 pm",
    "phone number, recipient name": "+7 700 000 00 00, Name S.",
    "venue and address": "The Roof, 10 Sample Street",
  },
  uz: {
    manzilingiz: "Toshkent, Namuna ko‘chasi, 10",
    "Tadbir nomi": "Tomdagi konsert",
    "sana va vaqt": "shanba, 20:00",
    "telefon raqami, oluvchi ismi": "+7 700 000 00 00, Ism F.",
    "joy va manzil": "Tom, Namuna ko‘chasi, 10",
  },
};

/** Готовый бот с заполненными местами владельца. */
export function demoSpec(id: DemoBot, locale: Locale, name: string): BotSpec {
  const spec = templateSpec(id, { locale, name, utcOffset: "+05:00" });
  const fill = (v: unknown): unknown => {
    if (typeof v === "string")
      return v.replace(/‹([^›]*)›/g, (_, k: string) => FILL[locale][k] ?? k);
    if (Array.isArray(v)) return v.map(fill);
    if (v && typeof v === "object")
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)]));
    return v;
  };
  return fill(spec) as BotSpec;
}
