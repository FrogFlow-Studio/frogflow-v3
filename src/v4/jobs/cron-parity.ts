/**
 * Пары кронов v3 → v4 (этап 8 плана v4 от 12.12, пункты 25.2 и 25.3 разбора).
 * Крон v3 (`src/routes/api/cron.$job.ts`) берёт только магазины `served_by = "v2"`:
 * в день переезда магазин из него выпадает. Каждая работа крона v3 здесь —
 * с ответом, что с ней у магазина v4:
 *
 * - `v4` — у v4 своя работа (где — в `where`);
 * - `platform` — работа общая для платформы, магазин v4 в неё должен входить;
 * - `none` — магазину v4 не нужна (почему — в `why`);
 * - `todo` — пары ещё нет; сделать до выхода (этап — в `stage`).
 *
 * Тест `cron-parity.test.ts` читает крон v3 и падает, если у работы нет записи,
 * и держит список `todo` точным: сделали пару — запись меняется на `v4`.
 */
export type CronPair =
  | { status: "v4"; where: string }
  | { status: "platform"; where: string }
  | { status: "none"; why: string }
  | { status: "todo"; stage: string; what: string };

export const CRON_PARITY: Record<string, CronPair> = {
  // ensure-webhook
  "ensure-webhook:telegram": {
    status: "platform",
    where: "крон v3 ставит вебхук и магазинам v4 (servedHere)",
  },
  "ensure-webhook:vip": {
    status: "platform",
    where: "VIP-бот магазина v4 отвечает ссылкой на основной (07.12): вебхук ставит крон v3",
  },
  "ensure-webhook:avatar": { status: "platform", where: "аватар бота и магазинам v4" },
  "ensure-webhook:ice_breakers": {
    status: "platform",
    where: "ensureIceBreakers ставит и магазинам v4 (iceBreakersForV4), нажатие — legacyPayload v4",
  },
  "ensure-webhook:zernio": { status: "platform", where: "один вебхук Zernio на платформу" },

  // broadcast (минутная сетка)
  "broadcast:telegram": { status: "v4", where: "рассылка воронкой v4 (039, v4-funnels)" },
  "broadcast:whatsapp": {
    status: "none",
    why: "вне 24 часов Meta писать запрещает (15.5, решение); рассылка v4 — Telegram",
  },
  "broadcast:outbox": {
    status: "v4",
    where: "очередь v4.jobs (крон jobs); вебхук CRM — v4.crm_deliveries в tick (128)",
  },
  "broadcast:orderNotify": { status: "v4", where: "уведомления v4 (notify-now)" },
  "broadcast:unanswered": { status: "v4", where: "дело handoff unanswered (tick)" },
  "broadcast:overdueTickets": {
    status: "v4",
    where: "queue_ticket_overdue в tick (127): обращение без ответа дольше N часов",
  },
  "broadcast:print3dReady": {
    status: "none",
    why: "ниша print3d остаётся на v3 (3D simple на v3, решение 27.11)",
  },

  "cart-reminder": { status: "v4", where: "nudge_offers в tick (048)" },

  // fulfillment-reminder (раз в час)
  "fulfillment-reminder:fulfillment": {
    status: "v4",
    where: "remind_physical / fulfill_remind (tick)",
  },
  "fulfillment-reminder:birthdays": {
    status: "v4",
    where: "queue_birthdays в tick (143): поздравление раз в год, днём",
  },
  "fulfillment-reminder:winback": {
    status: "v4",
    where: "queue_winback в tick (125): до двух сообщений давно не заказывавшим",
  },
  "fulfillment-reminder:similar": {
    status: "v4",
    where:
      "queue_similar в tick (145): товары из «С этим берут» и тех же категорий (153) через N дней после выдачи",
  },
  "fulfillment-reminder:reviewAsk": {
    status: "v4",
    where: "queue_review_asks в tick (124): просьба оценить через N дней после выдачи",
  },
  "fulfillment-reminder:funnel": { status: "v4", where: "паузы воронки runDueWaits (tick)" },
  "fulfillment-reminder:saleEnding": {
    status: "v4",
    where: "queue_offer_reminders в tick (144): тем, кого звали кнопкой «Позвать покупателей»",
  },
  "fulfillment-reminder:waitlist": { status: "v4", where: "ping_waitlist (tick)" },
  "fulfillment-reminder:subscriptions": {
    status: "v4",
    where: "queue_renewals в tick (123): напоминание продлить товар-подписку",
  },
  "fulfillment-reminder:courses": { status: "v4", where: "notify_opened_lessons (tick, 066)" },
  "fulfillment-reminder:webOrders": { status: "v4", where: "expire_orders в tick (002)" },
  "fulfillment-reminder:webReminders": {
    status: "v4",
    where: "remindV4WebOrders в tick (web_unpaid_mails, claim_order_mail, 155)",
  },
  "fulfillment-reminder:chatPayReminders": { status: "v4", where: "pay_remind (notify)" },
  "fulfillment-reminder:marketplace": {
    status: "none",
    why: "площадка /market — после выхода v4 (22.11, решение Якова 12.12)",
  },

  giveaways: { status: "v4", where: "runDueGiveaways в tick (этап 8)" },
  vip: { status: "v4", where: "клуб v4: напоминание и исключение (club-chat)" },
  "course-lives": {
    status: "todo",
    stage: "9",
    what: "эфиры потока: в v4 их нет совсем, сначала модуль, потом напоминания",
  },
  observer: { status: "none", why: "ИИ-наблюдатель — после всех работ (решение 06.12)" },
  "comment-dm-fallback": {
    status: "none",
    why: "Direct по комментарию шлёт автоматизация Zernio (решение 06.12)",
  },
  "inbox-poll:inboxPoll": { status: "v4", where: "крон inbox (5.9)" },
  "inbox-poll:cacheWarm": { status: "none", why: "кеш консультанта по прайсу v3" },

  // health (стадии)
  "health:health": { status: "platform", where: "снимки здоровья по всем магазинам v3 и v4" },
  "health:zernio": { status: "platform", where: "сверка аккаунтов Zernio и у магазинов v4" },
  "health:channelGuard": {
    status: "platform",
    where: "страж каналов по магазинам v3 и v4; профили v4 — в записи вебхука",
  },
  "health:zernioRetry": { status: "none", why: "у v4 свой добор (zernio_in, inbox)" },
  "health:platformAlerts": { status: "platform", where: "оповещения платформы" },
  "health:consultantModel": { status: "none", why: "консультант v3; ИИ v4 после всех работ" },
  "health:pricelist": { status: "none", why: "консультант по прайсу v3" },
  "health:buyReminder": { status: "v4", where: "pay_remind / nudge_offers v4" },
  "health:digest": { status: "v4", where: "сводка продавцу notify-digest" },
  "health:weekly": { status: "v4", where: "итог недели в morning (073)" },
  "health:morning": { status: "platform", where: "утренняя сводка оператору с магазинами v4" },

  // subscriptions (тарифы платформы)
  "subscriptions:subscriptions": {
    status: "platform",
    where: "sweepSubscriptions по магазинам v3 и v4",
  },
  "subscriptions:trials": {
    status: "platform",
    where: "напоминание о пробном периоде и магазинам v4",
  },
  "subscriptions:renewals": { status: "platform", where: "напоминания о продлении и магазинам v4" },
  "subscriptions:sheet": {
    status: "platform",
    where: "та же таблица, у магазина v4 запись в каталог v4 (152, V4_SHEET_ENGINE)",
  },

  // retention
  "retention:retention": {
    status: "platform",
    where: "журналы v3 по магазинам v3 и v4 (servedHere)",
  },
  "retention:v4Queues": { status: "v4", where: "очереди входящих v4 старше 14 дней (120)" },
  "retention:deletion": {
    status: "platform",
    where: "архив и файлы по запросу и для магазинов v4 (денежные таблицы не трогаем)",
  },

  "leads:leads": { status: "none", why: "конвейер лидов оператора, не магазин" },
};
