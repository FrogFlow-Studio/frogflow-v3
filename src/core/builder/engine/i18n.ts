import type { Lang } from "@/core/builder/spec";

/** Системные фразы движка на всех языках ботов. */
export const SYSTEM = {
  pressButton: {
    ru: "Пожалуйста, выберите вариант кнопкой ниже.",
    kk: "Төмендегі батырма арқылы таңдаңыз.",
    uz: "Iltimos, quyidagi tugma orqali tanlang.",
    en: "Please choose an option using the buttons below.",
    ky: "Төмөнкү баскыч аркылуу тандаңыз.",
  },
  badNumber: {
    ru: "Нужно число. Попробуйте ещё раз.",
    kk: "Сан керек. Қайта көріңіз.",
    uz: "Raqam kerak. Qayta urinib ko'ring.",
    en: "Please enter a number.",
    ky: "Сан керек. Кайра аракет кылыңыз.",
  },
  badPhone: {
    ru: "Не похоже на номер телефона. Напишите, например, +7 701 123 45 67.",
    kk: "Телефон нөміріне ұқсамайды. Мысалы: +7 701 123 45 67.",
    uz: "Telefon raqamiga o'xshamaydi. Masalan: +998 90 123 45 67.",
    en: "That doesn't look like a phone number. Example: +7 701 123 45 67.",
    ky: "Телефон номерине окшобойт. Мисалы: +996 555 123 456.",
  },
  badDate: {
    ru: "Напишите дату в виде 25.12.2026.",
    kk: "Күнді 25.12.2026 түрінде жазыңыз.",
    uz: "Sanani 25.12.2026 ko'rinishida yozing.",
    en: "Please write the date as 25.12.2026.",
    ky: "Күндү 25.12.2026 түрүндө жазыңыз.",
  },
  emptyList: {
    ru: "Пока здесь пусто.",
    kk: "Әзірге бос.",
    uz: "Hozircha bo'sh.",
    en: "Nothing here yet.",
    ky: "Азырынча бош.",
  },
  operatorMode: {
    ru: "Ваше сообщение передано администратору.",
    kk: "Хабарламаңыз әкімшіге жіберілді.",
    uz: "Xabaringiz administratorga yuborildi.",
    en: "Your message has been passed to the administrator.",
    ky: "Билдирүүңүз администраторго жөнөтүлдү.",
  },
} satisfies Record<string, Record<Lang, string>>;
