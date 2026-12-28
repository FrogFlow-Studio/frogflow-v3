/** Русский словарь админки продавца (основной + откат по ключу). */
import { ru as settings } from "./admin/settings";
import { ru as broadcasts } from "./admin/broadcasts";
import { ru as instagram } from "./admin/instagram";
import { ru as vip } from "./admin/vip";
import { ru as shop4Bulk } from "./admin/shop4-bulk";
import { ru as topics } from "./admin/topics";
import { ru as aiBalance } from "./admin/ai-balance";
import { ru as aiWindow } from "./admin/assistant-window";
import { ru as product } from "./admin/product";
import { ru as discounts } from "./admin/discounts";
import { ru as consultant } from "./admin/consultant";
import { ru as schoolFunnel } from "./admin/school-funnel";
import { ru as giveaways } from "./admin/giveaways";
import { ru as pricelist } from "./admin/pricelist";
import { ru as workspace } from "./admin/workspace";
import { ru as homework } from "./admin/homework";
import { ru as school4 } from "./admin/school4";
import { ru as courseWizard } from "./admin/course-wizard";
import { ru as courseLanding } from "./admin/course-landing";
import { ru as analytics } from "./admin/analytics";
import { ru as chat } from "./admin/chat";
import { ru as outbox } from "./admin/outbox";
import { ru as crmLog } from "./admin/crm-log";
import { ru as apiUse } from "./admin/api-use";
import { ru as freeDelivery } from "./admin/free-delivery";
import { ru as productList } from "./admin/product-list";
import { ru as audit } from "./admin/audit";
import { ru as posts } from "./admin/posts";
import { ru as quiz } from "./admin/quiz";
import { ru as builder } from "./admin/builder";
import { ru as reviews } from "./admin/reviews";
import { ru as botLook } from "./admin/bot-look";
import { ru as gradeSubs } from "./admin/grade-subs";
import { ru as botPreview } from "./admin/bot-preview";
import { ru as botTexts } from "./admin/bot-texts";
import { ru as chatReason } from "./admin/chat-reason";
import { ru as tickets } from "./admin/tickets";
import { ru as customer } from "./admin/customer";
import { ru as pipeline } from "./admin/pipeline";
import { ru as warehouse } from "./admin/warehouse";
import { ru as shop18Requests } from "./admin/shop18-requests";
import { ru as shop18Stale } from "./admin/shop18-stale";
import { ru as shop19Today } from "./admin/shop19-today";
import { ru as shop19Launch } from "./admin/shop19-launch";
import { ru as shop19Collections } from "./admin/shop19-collections";
import { ru as shop19Bell } from "./admin/shop19-bell";
import { ru as shop19Settings } from "./admin/shop19-settings";
import { ru as shop19Reports } from "./admin/shop19-reports";
import { ru as shop21Home } from "./admin/shop21-home";
import { ru as shop22RWeek } from "./admin/shop22-r-week";
import { ru as shop22RShare } from "./admin/shop22-r-share";
import { ru as shop22RTrial } from "./admin/shop22-r-trial";
import { ru as shop22RKinds } from "./admin/shop22-r-kinds";
import { ru as shop22R } from "./admin/shop22-r";
import { ru as kaspiInvoice } from "./admin/kaspi-invoice";
import { ru as shop22Growth } from "./admin/shop22-growth";
import { ru as shop19Segments } from "./admin/shop19-segments";
import { ru as shop19Orders } from "./admin/shop19-orders";
import { ru as shop19Order } from "./admin/shop19-order";
import { ru as shop21ZOrders } from "./admin/shop21-z-orders";
import { ru as shop22XTracking } from "./admin/shop22-x-tracking";
import { ru as shop19States } from "./admin/shop19-states";
import { ru as shop19Search } from "./admin/shop19-search";
import { ru as shop18Forecast } from "./admin/shop18-forecast";
import { ru as help } from "./admin/help";
import { ru as news } from "./admin/news";
import { ru as support } from "./admin/support";
import { ru as takeout } from "./admin/takeout";
import { ru as invites } from "./admin/invites";
import { ru as wizard } from "./admin/wizard";
import { ru as commission } from "./admin/commission";
import { ru as shop4Stock } from "./admin/shop4-stock";
import { ru as shop18Bundles } from "./admin/shop18-bundles";
import { ru as community } from "./admin/community";
import { ru as shop19VAbout } from "./admin/shop19-v-about";
import { ru as shop19VDesign } from "./admin/shop19-v-design";
import { ru as shop19VMarket } from "./admin/shop19-v-market";
import { ru as communityDm } from "./admin/community-dm";
import { ru as communityPromos } from "./admin/community-promos";
import { ru as communityAuthor } from "./admin/community-author";
import { ru as marketAnalytics } from "./admin/market-analytics";
import { ru as physical } from "./admin/physical";
import { ru as refund } from "./admin/refund";
import { ru as igImport } from "./admin/ig-import";
import { ru as deletion } from "./admin/deletion";
import { ru as plan } from "./admin/plan";
import { ru as sheet } from "./admin/sheet";
import { ru as shop4MinOrder } from "./admin/shop4-minorder";
import { ru as similar } from "./admin/similar";
import { ru as schoolQuiz } from "./admin/school-quiz";
import { ru as schoolTutor } from "./admin/school-tutor";
import { ru as errorsCore } from "./admin/errors-core";
import { ru as errorsVip } from "./admin/errors-vip";
import { ru as shop4 } from "./admin/shop4";
import { ru as errorsAdmin } from "./admin/errors-admin";
import { ru as schoolCohort } from "./admin/school-cohort";
import { ru as schoolLive } from "./admin/school-live";
import { ru as catalog } from "./admin/catalog";
import { ru as schoolTasks } from "./admin/school-tasks";
import { ru as cost } from "./admin/cost";

const baseRu = {
  // навигация и оболочка
  "nav.assistant": "✨ ИИ-помощник",
  "nav.overview": "Обзор",
  "nav.orders": "Заказы",
  "nav.analytics": "Аналитика",
  "nav.courses": "Курсы",
  "nav.students": "Ученики",
  "nav.products": "Товары",
  "nav.categories": "Категории",
  "nav.customers": "Покупатели",
  "nav.chat": "Входящие",
  "nav.discounts": "Скидки",
  "nav.broadcasts": "Рассылки",
  "nav.consultant": "ИИ-консультант",
  "nav.instagram": "Instagram",
  "nav.vip": "VIP-подписки",
  "nav.aiBalance": "ИИ-баланс",
  "nav.settingsPhysical": "Оплата и доставка",
  "nav.settings": "Оплата и настройки",
  "nav.modules": "Модули",
  "nav.undelivered": "Не доставлено",
  "nav.quiz": "Квиз-подбор",
  "nav.botPreview": "Предпросмотр бота",
  "nav.reviews": "Отзывы",
  "nav.tickets": "Обращения",
  "nav.pipeline": "Воронка",
  "nav.logout": "Выйти",
  "nav.paused": "пауза",
  "nav.theme.dark": "☾ Тёмная",
  "nav.theme.light": "☀︎ Светлая",
  "nav.language": "Язык панели",
  "nav.shop": "Магазин",
  "nav.groupSales": "Продажи",
  "nav.groupCatalog": "Каталог",
  "nav.groupMarketing": "Маркетинг",
  "nav.groupAnalytics": "Аналитика",
  "nav.groupSettings": "Настройки",
  "nav.groupLearning": "Обучение",
  "nav.giveaways": "Розыгрыши",
  "nav.more": "Ещё",
  "nav.moreTitle": "Все разделы",
  "nav.close": "Закрыть",
  "nav.mainMenu": "Основное меню",
  "nav.bottomBar": "Главные разделы",
  "role.owner": "владелец",
  "role.admin": "администратор",
  "role.manager": "менеджер",
  "role.viewer": "просмотр",
  "role.accountant": "бухгалтер",
  // общее
  "common.search": "Найти",
  "common.save": "Сохранить",
  "common.cancel": "Отмена",
  "common.edit": "Изменить",
  "common.delete": "Удалить",
  "common.close": "Закрыть",
  "common.filters": "Фильтры",
  "common.hide": "Скрыть",
  "common.all": "Все",
  "common.yes": "да",
  "common.no": "нет",
  "common.total": "Итого",
  "common.exportExcel": "Выгрузить в Excel",
  "common.downloadCsv": "Скачать CSV",
  "common.none": "—",
  // вход
  "login.title": "Вход в панель магазина",
  "login.subtitle":
    "Заказы, товары, покупатели, рассылки и аналитика вашего магазина. Введите логин и пароль, которые задали при регистрации.",
  "login.username": "Логин",
  "login.usernamePlaceholder": "логин магазина",
  "login.password": "Пароль",
  "login.wrong":
    "Неверный логин или пароль. После нескольких неудачных попыток вход блокируется на 15 минут.",
  "login.busy": "Входим…",
  "login.submit": "Войти",
  "login.noShop": "Ещё нет магазина?",
  "login.signup": "Зарегистрировать за пять минут",
  "login.forgot": "Забыли пароль — напишите в поддержку FrogFlow, мы выдадим новый.",
  "palette.placeholder": "Заказ, покупатель, товар или раздел…",
  "palette.empty": "Ничего не нашлось",
  "palette.product": "товар",
  "palette.hint": "↑↓ — выбрать, Enter — открыть, Esc — закрыть · ⌘K / Ctrl+K",
  "login.tg.button": "Войти через Telegram",
  "login.tg.hint": "Введите логин магазина — бот магазина пришлёт владельцу ссылку для входа.",
  "login.tg.send": "Прислать ссылку",
  "login.tg.limited":
    "Ссылку уже отправляли: проверьте бота магазина. Новую можно запросить позже, в течение часа.",
  "login.tg.sent":
    "Если логин верный и Telegram владельца привязан к магазину, ссылка уже в боте. Она действует 10 минут.",
  "login.tg.title": "Вход в панель магазина",
  "login.tg.enter": "Войти в панель",
  "login.tg.expired": "Ссылка устарела или уже использована. Запросите новую на странице входа.",
  // обзор
  "overview.title": "Обзор",
  "overview.steps": "Первые шаги",
  "overview.stepsOf": "{done} из {total}",
  "overview.stepsIntro":
    "Шаги, после которых магазин продаёт сам. Остальное можно настроить потом.",
  "overview.step.telegram": "Подключить бота в Telegram",
  "overview.step.telegramHint":
    "Создайте бота в @BotFather и вставьте токен в настройках — магазин заработает сразу.",
  "overview.step.products": "Добавить первый товар",
  "overview.template.title": "Начать с примеров для вашей ниши",
  "overview.template.hint":
    "Добавим категории и несколько скрытых примеров товаров. Покупатели их не видят: поменяйте фото, цену и текст и включите.",
  "overview.template.apply": "Добавить примеры",
  "overview.starter.banner":
    "Это примеры — посмотрите, как выглядит карточка. Покупатели их не видят: поменяйте фото, цену и текст и включите свои.",
  "overview.starter.open": "Открыть товары",
  "overview.starter.remove": "Убрать примеры",
  "overview.step.productsHint":
    "Название, цена, фото; для цифрового материала — файл, который получит покупатель.",
  "overview.step.payment": "Указать, как вам платить",
  "overview.step.paymentHint":
    "Реквизиты для перевода по странам или оплата картой через Robokassa.",
  "overview.step.notifications": "Куда присылать заказы и чеки",
  "overview.step.notificationsHint":
    "Ваш Telegram-id в настройках уведомлений: бот пришлёт каждый новый заказ с кнопками «подтвердить» и «отклонить». Свой id бот скажет по команде /id.",
  "overview.step.legal": "Заполнить реквизиты продавца",
  "overview.step.legalHint":
    "Оферта и реквизиты показываются покупателю в боте и на витрине — это доверие и закон.",
  "overview.step.firstOrder": "Сделать тестовый заказ на себя",
  "overview.step.firstOrderHint":
    "Откройте бота, положите товар в корзину, оформите и пришлите любой чек — заказ появится здесь, и вы увидите весь путь покупателя.",
  "overview.next": "Следующий шаг",
  "overview.testOrder.open": "Тестовый заказ на себя",
  "overview.testOrder.how":
    "Откроется ваш бот на карточке товара. Оформите заказ, пришлите любой скриншот вместо чека, затем подтвердите заказ здесь, в «Заказах», — бот пришлёт вам выдачу, как покупателю.",
  "overview.testOrder.needTelegram": "Сначала подключите бота — тестовый заказ делается в нём.",
  "overview.testOrder.needProducts":
    "Сначала включите хотя бы один товар — на нём и сделаете тестовый заказ.",
  "overview.moved.title": "Вы на новой панели FrogFlow",
  "overview.moved.intro":
    "Заказы, товары, покупатели и настройки перенесены, бот у покупателей тот же. Проверьте три вещи и сделайте тестовый заказ на себя.",
  "overview.moved.where": "Что где теперь",
  "overview.moved.from.orders": "Заказы",
  "overview.moved.from.catalog": "Категории и товары",
  "overview.moved.from.payment": "Реквизиты, Robokassa, зоны доставки",
  "overview.moved.from.promo": "Промокоды и сертификаты",
  "overview.moved.from.broadcast": "Рассылка",
  "overview.moved.from.chat": "Чат с менеджером",
  "overview.moved.from.blocked": "Блокировка",
  "overview.moved.from.instagram": "Instagram: ответы на комментарии (подключение — в настройках)",
  "overview.moved.from.whatsapp": "WhatsApp: аккаунт и бот",
  "overview.moved.from.vip": "VIP-группа",
  "overview.moved.from.settings": "Настройки: уведомления, магазин, бот",
  "overview.moved.check": "Проверьте перед первыми заказами",
  "overview.moved.introNoSales":
    "Покупатели, консультант и настройки перенесены, бот у покупателей тот же. Проверьте две вещи.",
  "overview.moved.checkNoSales": "Проверьте перед первыми вопросами",
  "overview.moved.check.payment": "Реквизиты оплаты по странам — те же, что были в прежней панели.",
  "overview.moved.check.texts":
    "Тексты бота: название, инструкция покупателю, приписка к выдаче. Как их видит покупатель — в «Предпросмотре бота».",
  "overview.moved.check.chat":
    "Чат подтверждений: кто получает новые заказы и чеки (Telegram ID для уведомлений).",
  "overview.moved.open": "Открыть",
  "overview.moved.done": "Всё проверил, скрыть",
  "overview.storefront": "Витрина магазина:",
  "overview.bot": "бот:",
  "overview.attention": "Требуют действия",
  "overview.attentionHint": "чеки на проверке и готовые заказы",
  "overview.revenue30": "Выручка за 30 дней",
  "overview.paidOrders": "{n} оплаченных заказов",
  "overview.productsOnSale": "Товаров в продаже",
  "overview.customers": "Покупателей",
  "overview.recentOrders": "Последние заказы",
  "overview.allOrders": "все заказы",
  "overview.noOrders": "Заказов пока нет.",
  "overview.byStatus": "Заказы по статусам",
  // заказы
  "orders.title": "Заказы",
  "orders.tab.awaiting_confirmation": "Чек на проверке",
  "orders.tab.awaiting_payment": "Ждут оплаты",
  "orders.tab.accepted": "В работе",
  "orders.tab.ready": "Готовы",
  "orders.tab.delivered": "Выданы",
  "orders.tab.rejected": "Отклонены",
  "orders.searchPlaceholder": "№, имя, телефон",
  "orders.empty": "Заказов нет.",
  "orders.col.no": "№",
  "orders.col.customer": "Покупатель",
  "orders.col.items": "Состав",
  "orders.col.total": "Сумма",
  "orders.col.status": "Статус",
  "orders.col.channel": "Канал",
  "orders.col.when": "Когда",
  "orders.export.from": "С даты",
  "orders.export.to": "По дату (включительно)",
  "orders.export.hint": "Без дат — все заказы. Файл открывается в Excel и Google Таблицах.",
  "orders.export.payments": "Оплаты (CSV)",
  "orders.export.paymentsHint":
    "Строка на каждый платёж за период, по дате оплаты. Без контактов покупателей — для бухгалтера. Не входят: выдачи без чека, онлайн-оплаты физических заказов до 28.09.2026 и заказы старше 180 дней.",
  "orders.export.all": "Все данные (ZIP)",
  "orders.export.allHint": "Заказы, их позиции, покупатели и каталог одним архивом.",
  "orders.status.awaiting_payment": "ждёт оплаты",
  "orders.status.awaiting_confirmation": "чек на проверке",
  "orders.status.delivering": "выдаётся",
  "orders.status.delivered": "выдан",
  "orders.status.paid": "оплачен",
  "orders.status.accepted": "принят",
  "orders.status.in_production": "готовится",
  "orders.status.ready": "готов",
  "orders.status.rejected": "отклонён",
  "orders.status.cancelled": "отменён",
  // карточка заказа
  "order.title": "Заказ #{no}",
  "order.origin": "Источник заказа",
  "order.origin.why": "Почему бот так ответил",
  "order.platformWeb": "с сайта · контакты не проверены",
  "order.physical": "физический",
  "order.digital": "цифровой",
  "order.acceptPhysical": "✅ Принять заказ",
  "order.confirmDeliver": "✅ Подтвердить и выдать",
  "order.toProduction": "→ В производство",
  "order.toReady": "→ Готов",
  "order.toDelivered": "→ Выдан",
  "order.toShipped": "→ Отправлен",
  "order.stepBack": "← Шаг назад",
  "order.remind": "⏰ Напомнить об оплате",
  "order.copyLink": "🔗 Скопировать ссылку на заказ",
  "order.linkCopied": "Ссылка скопирована",
  "order.reject": "Отклонить",
  "order.rejectConfirm": "Отклонить заказ? Покупатель получит уведомление.",
  "order.customer": "Покупатель",
  "order.name": "Имя",
  "order.phone": "Телефон",
  "order.email": "Почта",
  "order.country": "Страна",
  "order.fulfillment": "Получение",
  "order.delivery": "🚚 Доставка",
  "order.pickup": "🏠 Самовывоз",
  "order.items": "Состав",
  "order.files": "файлы: {langs}",
  "order.noFiles": "нет",
  "order.discount": "Скидка: {sum}",
  "order.proof": "Чек оплаты",
  "order.openPdf": "Открыть PDF",
  "order.balanceProof": "Чек на остаток",
  "order.balanceReject": "Отклонить чек на остаток",
  "order.balancePendingNote":
    "Покупатель прислал чек на остаток — проверьте его и внесите оплату или отклоните чек.",
  "order.noProof": "Чек ещё не прислан.",
  "order.history": "История",
  "order.noEvents": "Событий пока нет.",
  "order.note": "Заметка",
  "order.noteHint": "Видна только вам",
  // товары
  "products.titleCourses": "Курсы",
  "products.typeTabs": "Тип",
  "products.typeAll": "Все",
  "products.typeGoods": "Товары",
  "products.typeCourses": "Курсы",
  "products.newCourse": "+ Новый курс",
  "products.emptyCourses": "Курсов пока нет.",
  "products.addFirstCourse": "Создать первый курс",
  "students.title": "Ученики",
  "students.subtitle": "Всего учеников: {n}",
  "students.allCourses": "Все курсы",
  "students.noCourses": "Курсов с уроками пока нет.",
  "school.title": "Школа",
  "school.courses": "Курсов",
  "school.students": "Учеников",
  "school.homework": "Работ на проверке",
  "school.behind": "Отстают",
  "school.nextStart": "Ближайший старт: «{course}», поток «{cohort}» — {date}",
  "school.noStart": "Запланированных стартов потоков нет — добавьте поток в карточке курса.",
  "school.noCourses": "Создайте первый курс: «Курсы» → «Новый курс».",
  "launch.title": "Запуск школы",
  "launch.progress": "Выполнено {done} из {total}",
  "launch.slug": "Витрина подключена",
  "launch.slugHint": "Короткий адрес витрины задаёт оператор платформы — напишите ему.",
  "launch.course": "Создан курс",
  "launch.courseHint": "«Товары» → «Новый курс»: название, цена, галочка «Это курс».",
  "launch.lessons": "Добавлены уроки",
  "launch.lessonsHint":
    "В карточке курса: расписание и уроки — текст, файлы, видео ссылкой, задание.",
  "launch.channel": "Подключён закрытый канал",
  "launch.channelHint":
    "Добавьте бота магазина администратором канала с правом приглашать, вставьте id или @имя в карточке курса и нажмите «Проверить».",
  "launch.purchase": "Сделана тестовая покупка",
  "launch.purchaseHint":
    "Купите курс сами: в боте «🎓 Мои курсы» появятся уроки, «Сдать задание» и вступление в канал.",
  "launch.liveNoLinkHint":
    "Эфиров без ссылки: {n}. Ученики видят их в расписании, но войти не смогут: добавьте ссылку Zoom, Google Meet или Telegram в карточке курса, блок «Эфиры потока» (ссылка открывается ученику за 15 минут до начала).",
  "products.title": "Товары",
  "products.count": "{n} позиций",
  "products.importExport": "Импорт / экспорт",
  "products.new": "+ Товар",
  "products.searchPlaceholder": "Название или ключевые слова",
  "products.allCategories": "Все категории",
  "products.onlyHidden": "только скрытые",
  "products.empty": "Товаров нет.",
  "products.showMore": "Показать ещё",
  "products.shown": "Показано {n} из {total}",
  "picker.search": "Найти товар по названию",
  "picker.nothing": "Ничего не нашлось.",
  "picker.change": "Сменить",
  "picker.more": "Показаны первые {n}. Уточните название, чтобы найти остальные.",
  "products.addFirst": "Добавить первый",
  "products.col.name": "Название",
  "products.col.categories": "Категории",
  "products.col.price": "Цена",
  "products.col.files": "Файлы",
  "products.col.onSale": "В продаже",
  "products.variants": "{n} вар.",
  "products.stock": "остаток {n}",
  "products.import.title": "Импорт и экспорт каталога",
  "products.import.intro":
    "Выгрузите каталог в CSV, поправьте в Excel или Google Таблицах и загрузите обратно: строки с id обновятся, новые названия создадутся. Колонки: Название, Цена, Валюта, Категория, Описание, Ключевые слова, В продаже, Остаток, Тип, Ссылка, Ссылка kz.",
  "products.import.download": "Скачать каталог (CSV)",
  "products.import.reading": "Читаем…",
  "products.import.file": "Файл: {name}",
  "products.import.choose": "Выбрать CSV для импорта",
  "products.import.create": "Создать:",
  "products.import.update": "обновить:",
  "products.import.newCategories": "новые категории:",
  "products.import.unknown": "Не поняты колонки (пропущены): {cols}",
  "products.import.line": "строка {line}: {message}",
  "products.import.rowNew": "новый",
  "products.import.rowUpdate": "обновить",
  "products.import.apply": "Применить импорт",
  "products.import.applying": "Загружаем…",
  "products.import.confirm": "Создать {create} и обновить {update} товаров?",
  "products.import.done": "Готово: создано {created}, обновлено {updated}",
  "products.import.doneCategories": ", новых категорий {n}",
  // покупатели
  "customers.title": "Покупатели",
  "customers.shown": "{n} показано",
  "customers.shownOf":
    "Показаны {n} самых новых из {total}. Уточните поиск, чтобы найти остальных.",
  "customers.searchPlaceholder": "Имя, @username, телефон",
  "customers.empty": "Никого не найдено.",
  "customers.col.customer": "Покупатель",
  "customers.col.channel": "Канал",
  "customers.col.contacts": "Контакты",
  "customers.col.points": "Баллы",
  "customers.col.since": "С нами",
  "customers.blocked": "заблокирован",
  "customers.block": "Заблокировать",
  "customers.unblock": "Разблокировать",
  "customers.blockedList": "Заблокированные: {n}",
  "customers.blockedListHint":
    "Заблокированным бот не отвечает, поэтому в списке ниже их может не быть. «Разблокировать» снимает блок, бот снова отвечает.",
  // категории
  "categories.title": "Категории",
  "categories.subtitle": "Дерево каталога в боте и на витрине",
  "categories.new": "+ Категория",
  "categories.empty":
    "Категорий пока нет. Товары без категории показываются на первом скране каталога.",
  "categories.col.name": "Название",
  "categories.col.order": "Порядок",
  "categories.col.visible": "Видна",
  "categories.deleteConfirm": "Удалить категорию?",
  "categories.edit": "Изменить категорию",
  "categories.create": "Новая категория",
  "categories.parent": "Родительская категория",
  "categories.root": "— корень каталога —",
  "categories.showToCustomers": "Показывать покупателям",
  "categories.layout.title": "Верхний ряд на витрине",
  "categories.layout.hint": "Какие категории покупатель видит первыми в Mini App и на витрине.",
  "categories.layout.tree": "Корневые папки, как в боте",
  "categories.layout.flat": "Все категории одним рядом",
  "categories.layout.custom": "Свой список и порядок",
  "categories.layout.add": "Добавить категорию…",
  "categories.layout.empty": "Список пуст — покажем корневые папки.",
  "categories.layout.up": "Выше",
  "categories.layout.down": "Ниже",
  "categories.layout.remove": "Убрать",
  "categories.layout.saved": "Сохранено",
  // модули
  "modules.title": "Модули",
  "modules.subtitle":
    "Что уже работает в вашем магазине и что можно добавить. Цена — разовое подключение; после заявки мы свяжемся с вами и включим модуль.",
  "modules.on": "подключён",
  "modules.soon": "скоро",
  "modules.included": "без доплаты",
  "modules.askEnable": "Попросить включить",
  "locked.title": "«{module}» не подключён",
  "locked.text": "Этот раздел заработает, когда модуль подключат к вашему магазину.",
  "locked.price": "Подключение — {price} ₸ разово.",
  "locked.free": "Входит в тариф без доплаты: оставьте заявку, и мы включим.",
  "locked.open": "Открыть «Модули»",
  "locked.back": "На «Обзор»",
  "locked.pricelist.title": "Консультант по прайсу не включён",
  "locked.pricelist.text":
    "База знаний, фото каталога, прайс и задачи работают вместе с консультантом по прайсу. Его включает оператор FrogFlow — напишите в поддержку.",
  "locked.support": "Написать в поддержку",
  "modules.requested": "Заявка отправлена",
  "modules.connectFor": "Подключить за {price} ₸",
  "modules.connect": "Подключить",
} as const;

export const ru = {
  ...baseRu,
  ...settings,
  ...broadcasts,
  ...instagram,
  ...vip,
  ...shop4Bulk,
  ...topics,
  ...aiBalance,
  ...aiWindow,
  ...product,
  ...discounts,
  ...consultant,
  ...schoolFunnel,
  ...giveaways,
  ...pricelist,
  ...workspace,
  ...homework,
  ...school4,
  ...courseWizard,
  ...courseLanding,
  ...analytics,
  ...chat,
  ...outbox,
  ...crmLog,
  ...apiUse,
  ...freeDelivery,
  ...productList,
  ...audit,
  ...posts,
  ...quiz,
  ...builder,
  ...reviews,
  ...botLook,
  ...gradeSubs,
  ...botPreview,
  ...botTexts,
  ...chatReason,
  ...tickets,
  ...customer,
  ...pipeline,
  ...warehouse,
  ...shop18Requests,
  ...shop18Stale,
  ...shop19Today,
  ...shop19Launch,
  ...shop19Collections,
  ...shop19Bell,
  ...shop19Settings,
  ...shop19Reports,
  ...shop21Home,
  ...shop22RWeek,
  ...shop22RShare,
  ...shop22RTrial,
  ...shop22RKinds,
  ...shop22R,
  ...kaspiInvoice,
  ...shop22Growth,
  ...shop19Segments,
  ...shop19Orders,
  ...shop19Order,
  ...shop21ZOrders,
  ...shop22XTracking,
  ...shop19States,
  ...shop19Search,
  ...shop18Forecast,
  ...help,
  ...news,
  ...support,
  ...takeout,
  ...invites,
  ...wizard,
  ...commission,
  ...shop4Stock,
  ...shop18Bundles,
  ...community,
  ...shop19VAbout,
  ...shop19VDesign,
  ...shop19VMarket,
  ...communityDm,
  ...communityPromos,
  ...communityAuthor,
  ...marketAnalytics,
  ...physical,
  ...refund,
  ...igImport,
  ...deletion,
  ...plan,
  ...sheet,
  ...shop4MinOrder,
  ...similar,
  ...schoolQuiz,
  ...schoolTutor,
  ...errorsCore,
  ...errorsVip,
  ...shop4,
  ...errorsAdmin,
  ...schoolCohort,
  ...schoolLive,
  ...catalog,
  ...schoolTasks,
  ...cost,
} as const;

export type AdminKey = keyof typeof ru;
export type Dict = Partial<Record<AdminKey, string>>;
