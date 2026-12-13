/** Счёт и акт на «Заказах (v4)» (136): строки панели на 4 языках. */
export const DOCS = {
  dcTitle: {
    ru: "Счёт и акт для организации",
    kk: "Ұйымға шот пен акт",
    en: "Invoice and act for a company",
    uz: "Tashkilot uchun hisob va dalolatnoma",
  },
  dcCompany: { ru: "Организация", kk: "Ұйым", en: "Company", uz: "Tashkilot" },
  dcTaxId: { ru: "БИН/ИНН", kk: "БСН/ЖСН", en: "Tax ID", uz: "STIR" },
  dcAddress: { ru: "Адрес", kk: "Мекенжай", en: "Address", uz: "Manzil" },
  dcSave: {
    ru: "Сохранить реквизиты",
    kk: "Деректемелерді сақтау",
    en: "Save details",
    uz: "Rekvizitlarni saqlash",
  },
  dcSaved: { ru: "Сохранено", kk: "Сақталды", en: "Saved", uz: "Saqlandi" },
  dcStale: {
    ru: "Реквизиты уже изменили — откройте заново",
    kk: "Деректемелер өзгертілді — қайта ашыңыз",
    en: "The details were changed — reopen",
    uz: "Rekvizitlar o'zgartirildi — qayta oching",
  },
  dcInvoice: {
    ru: "Скачать счёт",
    kk: "Шотты жүктеу",
    en: "Download invoice",
    uz: "Hisobni yuklab olish",
  },
  dcAct: {
    ru: "Скачать акт",
    kk: "Актіні жүктеу",
    en: "Download act",
    uz: "Dalolatnomani yuklab olish",
  },
  dcActLater: {
    ru: "Акт — после полной оплаты заказа",
    kk: "Акт — тапсырыс толық төленгеннен кейін",
    en: "The act is available once the order is fully paid",
    uz: "Dalolatnoma — buyurtma to'liq to'langandan keyin",
  },
  dcNoLegal: {
    ru: "Сначала сохраните реквизиты покупателя",
    kk: "Алдымен сатып алушының деректемелерін сақтаңыз",
    en: "Save the buyer's details first",
    uz: "Avval xaridor rekvizitlarini saqlang",
  },
  dcHint: {
    ru: "Реквизиты продавца берутся из «Настройки → Юридические документы → Реквизиты». Номер документа — номер заказа.",
    kk: "Сатушы деректемелері «Баптаулар → Заңдық құжаттар → Деректемелер» бөлімінен алынады. Құжат нөмірі — тапсырыс нөмірі.",
    en: "Seller details come from “Settings → Legal documents → Requisites”. The document number is the order number.",
    uz: "Sotuvchi rekvizitlari «Sozlamalar → Huquqiy hujjatlar → Rekvizitlar»dan olinadi. Hujjat raqami — buyurtma raqami.",
  },
} as const;
