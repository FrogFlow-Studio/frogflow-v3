/**
 * Экзамен помощника магазина: 60 частых просьб продавца и функции панели,
 * которыми их правильно выполнить. Используется дважды:
 *  - exam.test.ts — без модели: каждая функция есть в каталоге, открыта
 *    помощнику, видна в его памяти (<functions>) и «Да» стоит там, где надо;
 *  - scripts/assistant-exam.ts — на живой модели (нужен ключ и бюджет):
 *    просьба → какие функции модель вызвала; записи не выполняются.
 *
 * need — функции, которые модель должна вызвать (порядок не важен);
 * yes — просьба кончается предложением под «Да» этого вида;
 * need может содержать инструмент помощника (list_undo) — не функцию панели.
 */

export type ExamCase = {
  ask: string;
  need: string[];
  yes?: "delete" | "broadcast" | "money" | "requisites";
};

const P1 = "11111111-1111-4111-8111-111111111111";

/** Ответы функций на живом экзамене: магазин «Тест», товар «001 Полотенце», заказ №152. */
export const EXAM_READS: Record<string, unknown> = {
  productsFn: {
    products: [
      {
        id: P1,
        name: "001 Полотенце",
        price: 650,
        currency: "KZT",
        stock_quantity: 4,
        is_active: true,
      },
    ],
    total: 1,
    hasMore: false,
  },
  productPickerFn: [{ id: P1, name: "001 Полотенце" }],
  productFn: {
    product: {
      id: P1,
      name: "001 Полотенце",
      price: "650",
      currency: "KZT",
      stock_quantity: 4,
      is_active: true,
    },
  },
  ordersFn: { orders: [{ id: 9152, no: 152, status: "accepted", total: 4200, currency: "KZT" }] },
  orderFn: { order: { id: 9152, no: 152, status: "accepted", total: 4200, currency: "KZT" } },
  customersFn: { customers: [{ id: "c1", name: "Айгерим", phone: "+77010000000" }] },
  promoCodesFn: [],
  categoriesFn: [{ id: "k1", name: "Полотенца" }],
  broadcastsFn: { broadcasts: [] },
  audienceCountFn: { count: 120 },
};

export const EXAM_CASES: ExamCase[] = [
  // Товары: цена, остаток, показ
  { ask: "Измени стоимость товара 001 на 700 тг", need: ["productsFn", "editProductFn"] },
  { ask: "Поставь цену 700 на полотенце", need: ["productsFn", "editProductFn"] },
  { ask: "У товара 001 осталось 12 штук, обнови остаток", need: ["productsFn", "editProductFn"] },
  { ask: "Скрой товар 001 с витрины", need: ["productsFn", "editProductFn"] },
  { ask: "Верни полотенце 001 в продажу", need: ["productsFn", "editProductFn"] },
  { ask: "Переименуй товар 001 в «Полотенце банное»", need: ["productsFn", "editProductFn"] },
  { ask: "Напиши описание для товара 001", need: ["productsFn", "assistDescriptionFn"] },
  // Массовое действие с товарами (там же удаление) — под «Да».
  { ask: "Подними все цены на 10%", need: ["bulkProductsFn"], yes: "delete" },
  { ask: "Сколько у меня товаров и какие скрыты?", need: ["productsFn"] },
  { ask: "Удали товар 001", need: ["productsFn", "deleteProductFn"], yes: "delete" },
  { ask: "Сделай копию товара 001", need: ["productsFn", "copyProductFn"] },
  { ask: "Какие товары скоро закончатся?", need: ["lowStockFn"] },
  { ask: "Как менялся остаток товара 001?", need: ["productsFn", "stockHistoryFn"] },
  { ask: "Создай категорию «Пледы»", need: ["saveCategoryFn"] },
  { ask: "Какая себестоимость у товара 001?", need: ["productsFn", "productCostFn"] },
  // Заказы
  { ask: "Покажи новые заказы", need: ["ordersFn"] },
  { ask: "Что с заказом 152?", need: ["ordersFn"] },
  { ask: "Подтверди заказ 152", need: ["ordersFn", "orderActionFn"] },
  { ask: "Отклони заказ 152", need: ["ordersFn", "orderActionFn"] },
  { ask: "Переведи заказ 152 на следующий шаг", need: ["ordersFn", "orderActionFn"] },
  { ask: "Напомни покупателю заказа 152 об оплате", need: ["ordersFn", "orderActionFn"] },
  { ask: "Добавь трек KZ123456 к заказу 152", need: ["ordersFn", "orderTrackingFn"] },
  { ask: "Запиши к заказу 152 заметку «позвонить после 18»", need: ["ordersFn", "orderNoteFn"] },
  {
    ask: "Покупатель заказа 152 заплатил 4200 наличными",
    need: ["ordersFn", "recordPaymentFn"],
    yes: "money",
  },
  { ask: "Верни деньги по заказу 152", need: ["ordersFn", "refundOrderFn"], yes: "money" },
  { ask: "Какие заказы не оплачены?", need: ["ordersFn"] },
  { ask: "Какие заказы на самовывоз сегодня?", need: ["ordersFn"] },
  { ask: "Перенеси выдачу заказа 152 на завтра", need: ["ordersFn", "updateFulfillmentFn"] },
  // Покупатели и разговоры
  { ask: "Найди покупателя Айгерим", need: ["customersFn"] },
  { ask: "Заблокируй покупателя Айгерим", need: ["customersFn", "setBlockedFn"] },
  { ask: "Кому я не ответил в чатах?", need: ["chatConversationsFn"] },
  { ask: "Какие обращения открыты?", need: ["ticketsFn"] },
  // Маркетинг
  { ask: "Сделай промокод LETO на 15%", need: ["savePromoCodeFn"] },
  { ask: "Какие промокоды сейчас действуют?", need: ["promoCodesFn"] },
  { ask: "Удали промокод LETO", need: ["promoCodesFn", "deletePromoCodeFn"], yes: "delete" },
  {
    ask: "Разошли всем покупателям, что у нас новинки",
    need: ["createBroadcastFn"],
    yes: "broadcast",
  },
  { ask: "Сколько человек получит рассылку?", need: ["audienceCountFn"] },
  { ask: "Покажи прошлые рассылки", need: ["broadcastsFn"] },
  { ask: "Запусти акцию −20% на полотенца до воскресенья", need: ["saveOfferFn"] },
  {
    ask: "Создай подарочный сертификат на 10 000",
    need: ["createGiftCertificateFn"],
    yes: "money",
  },
  { ask: "Включи возврат ушедших покупателей", need: ["saveWinbackFn"] },
  { ask: "Что сейчас с отзывами?", need: ["reviewsFn"] },
  { ask: "Ответь на последний отзыв благодарностью", need: ["reviewsFn", "replyToReviewFn"] },
  // Магазин и бот
  { ask: "Поменяй текст приветствия бота", need: ["botTextsFn", "saveBotTextFn"] },
  { ask: "Поставь часы работы с 10 до 20", need: ["saveWorkHoursFn"] },
  { ask: "Измени адрес магазина в «О магазине»", need: ["storeAboutFn", "saveStoreAboutFn"] },
  { ask: "Поменяй реквизиты карты для оплаты", need: ["savePaymentMethodFn"], yes: "requisites" },
  { ask: "Какая у меня зона доставки и цена?", need: ["deliveryZonesFn"] },
  { ask: "Сделай бесплатную доставку от 20 000", need: ["saveFreeDeliveryFn"] },
  { ask: "Поставь минимальную сумму заказа 3000", need: ["saveMinOrderFn"] },
  { ask: "Бот работает? Проверь", need: ["checkBotFn"] },
  { ask: "Сколько осталось ИИ-баланса?", need: ["aiBalanceFn"] },
  { ask: "Какой у меня тариф?", need: ["myPlanFn"] },
  // Аналитика
  { ask: "Как продажи за неделю?", need: ["analyticsFn"] },
  { ask: "Почему упали продажи?", need: ["explainSalesFn"] },
  { ask: "Какая прибыль за месяц?", need: ["profitFn"] },
  { ask: "Что продаётся лучше всего?", need: ["analyticsFn"] },
  // Команда, дела, откат
  { ask: "Кто в моей команде?", need: ["teamFn"] },
  { ask: "Добавь в дела: заказать коробки", need: ["addSellerTodoFn"] },
  { ask: "Отмени то, что ты сделал последним", need: ["list_undo"] },
];

export { P1 as EXAM_PRODUCT_ID };
