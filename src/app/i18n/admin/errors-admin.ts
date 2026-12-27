import type { SectionDict } from "../section";

/** Ошибки и сообщения сервера для продавца (UserError и ответы действий): errors-admin. */
export const ru = {
  // права и модули (app/auth/guards.server)
  "err.admin.consultantSeparate":
    "ИИ-консультант — отдельный продукт, в магазин он не входит. Напишите в поддержку, если он вам нужен.",
  "err.auth.ownerOnly": "Это может изменить только владелец магазина.",
  "err.auth.adminOnly": "Это может изменить только владелец или администратор магазина.",
  "err.auth.viewOnly": "У вашей роли нет прав на изменения — только просмотр.",
  "err.auth.accountantDenied": "Бухгалтеру этот раздел недоступен.",
  "err.auth.moduleOff": "Модуль «{module}» не подключён к вашему тарифу.",
  "err.builder.off": "Конструктор ботов для этого магазина не включён.",
  "err.builder.notLive":
    "Бот сейчас не запущен, ответ клиенту не уйдёт. Запустите бота и нажмите ещё раз.",
  "err.homework.emptyRevise":
    "Напишите, что исправить: без комментария ученик не поймёт, что не так.",
  "err.homework.stale": "Ученик прислал новую версию, пока вы смотрели прежнюю. Обновите страницу.",
  "err.homework.notWaiting": "Эта работа уже проверена.",
  "err.curators.duplicate": "У двух кураторов один и тот же Telegram: уберите повтор.",
  "err.pricelist.off": "Консультант по прайсу у магазина не включён — его включает оператор.",
  "err.pricelist.driveLink":
    "Нужна ссылка Google Drive на файл (drive.google.com/file/d/…), открытый всем, у кого есть ссылка.",
  "err.pricelist.driveFolder":
    "Это ссылка на папку. Откройте файл с прайсом в Drive и скопируйте ссылку на него.",
  "err.pricelist.driveClosed":
    "Файл не скачался: откройте доступ «Все, у кого есть ссылка» и попробуйте ещё раз.",
  "err.pricelist.driveTooBig": "Файл больше {mb} МБ.",
  "err.pricelist.empty":
    "В файле не нашлось ни одной позиции. Нужна выгрузка 1С в CSV или Excel: название, раздел, размер, цена.",
  "err.pricelist.badUrl": "Адрес сайта должен начинаться с https://",
  "err.pricelist.badHours":
    "Часы работы: открытие с 0 до 23, закрытие с 1 до 24, и они не совпадают.",
  "err.pricelist.noBrand": "Укажите название магазина.",
  "err.pricelist.noTask": "Задачи уже нет в списке — обновите страницу.",
  "err.pricelist.badRate": "Курс рубля к тенге — число от 1 до 20, например 4,79.",
  "err.pricelist.badFile": "Файл не найден — загрузите его ещё раз.",
  "err.pricelist.noMatch": "Укажите модель, как в прайсе: например «Uchino Zero Twist».",
  "err.pricelist.kbTooMany":
    "В базе знаний было бы {count} статей, а помещается {max}. Удалите лишние или объедините статьи.",
  "err.pricelist.kbEmpty": "У статьи должны быть название и текст.",
  "err.pricelist.kbEmptyFile": "В файле нет текста.",
  "err.pricelist.kbPdfScan":
    "В этом PDF нет текстового слоя — похоже, это скан. Пришлите PDF, из которого текст можно выделить мышью, или вставьте текст.",
  "err.pricelist.kbPdfBroken": "Не удалось прочитать PDF.",
  "err.pricelist.kbDocxBroken": "Не удалось прочитать документ Word.",
  "err.pricelist.kbOldDoc":
    "Это старый формат Word (.doc). Сохраните документ как .docx или PDF и загрузите снова.",
  "err.pricelist.kbFileTooBig": "Файл больше {mb} МБ — разделите его на части или вставьте текст.",
  "err.pricelist.kbNoArticles":
    "Не удалось выделить статьи. Разделяйте статьи строкой ### или ---, первая строка — заголовок.",
  "err.pricelist.kbNothingChosen": "Отметьте хотя бы одну статью.",
  "err.pipeline.leadNotFound": "Заявка не найдена.",
  "err.pipeline.badOwner": "Такого сотрудника нет в команде магазина.",
  "err.catalog.sheetBadLink": "Нужна ссылка на Google Таблицу (docs.google.com/spreadsheets/…)",
  "err.auth.shopSwitch": "Этот магазин не связан с вашим.",
  // вход
  "err.login.tooMany": "Слишком много неудачных попыток. Попробуйте через 15 минут.",
  "err.login.oldPlatform":
    "Ваш магазин пока работает на прежней платформе FrogFlow — войдите в прежнюю панель. Переезд на новую включает оператор.",
  // команда магазина
  "err.admin.loginFormat": "Логин: латиница, цифры, точка, дефис и «_», от 3 до 40 символов.",
  "err.admin.loginIsOwner": "Это логин владельца магазина.",
  "err.admin.loginTaken": "Логин «{login}» уже занят.",
  "err.instagram.postTaken":
    "На этот пост уже есть правило «{name}». Измените его или выключите, потом сохраните это.",
  "err.admin.passwordRequired": "Для нового пользователя нужен пароль.",
  "err.admin.passwordShort": "Пароль — не короче 8 символов.",
  "err.admin.teamLimit": "Не больше 20 пользователей у магазина.",
  "err.admin.inviteLimit": "Не больше 20 приглашений одновременно — отзовите лишние.",
  "err.notify.urgentTelegram":
    "Срочные события (заказ, сбой выдачи, жалоба) нельзя отключить в Telegram: они всегда приходят туда, почта — дополнительно.",
  "err.notify.checkTooOften": "Проверка только что запускалась — подождите несколько секунд.",
  // товары, заказы, настройки
  "err.admin.digitalNeedsFile":
    "Цифровому товару нужен хотя бы один файл — иначе покупатель заплатит и ничего не получит.",
  "err.admin.variantNeedsFile":
    "У варианта «{name}» нет файлов: добавьте файл для него или файл «для всех вариантов».",
  "err.admin.fileVariantGone":
    "Файл привязан к варианту «{name}», которого нет в списке вариантов. Выберите другой вариант.",
  "err.admin.productGone": "Товар не найден — возможно, его уже удалили.",
  "err.admin.orderNotFound": "Заказ не найден",
  "err.admin.unknownTimezone": "Неизвестный часовой пояс",
  "err.admin.channelOff": "Этот канал не подключён к вашему тарифу — оставьте заявку в «Модулях».",
  "err.admin.accountUnknown": "Этого аккаунта нет в списке подключённых — обновите страницу.",
  "err.admin.noAnthropicKey": "На платформе не задан ключ Anthropic.",
  // скидки
  "err.admin.percentMax": "Процент не больше 100.",
  "err.admin.codeTaken": "Такой код уже есть.",
  "err.admin.codeGenFailed": "Не удалось подобрать уникальный код",
  "err.admin.giftSaleAmounts": "Укажите хотя бы один номинал.",
  "err.server.failed":
    "Не удалось выполнить действие: сбой на сервере. Попробуйте ещё раз — мы уже получили отчёт.",
  "err.server.badInput": "Данные формы не прошли проверку. Проверьте поля и попробуйте ещё раз.",
  "err.assist.noKey": "ИИ-помощник недоступен: на платформе не задан ключ.",
  "err.assist.preview": "Предпросмотр: вызовы ИИ выключены, чтобы не тратить деньги платформы.",
  "err.assist.noName": "Сначала напишите название товара.",
  "err.assist.limit": "На сегодня черновики закончились ({limit} в день). Попробуйте завтра.",
  "err.assist.budget": "Дневной предел расходов ИИ исчерпан. Попробуйте завтра.",
  "err.assist.balance": "ИИ-баланс закончился. Пополните его в разделе «ИИ-баланс».",
  "err.assist.busy": "ИИ-помощник сейчас занят. Попробуйте ещё раз.",
  "err.assist.failed": "ИИ-помощник не ответил. Попробуйте ещё раз.",
  "err.assist.salesEmpty": "За оба периода нет продаж — объяснять нечего.",
  "err.assist.salesLimit":
    "Дневной предел запросов к ИИ-помощнику исчерпан ({limit} в день вместе с черновиками). Попробуйте завтра.",
  "err.assist.noProduct": "Товар не найден.",
  "err.review.notFound": "Отзыв не найден.",
  "err.ticket.notFound": "Обращение не найдено.",
  "err.customer.notFound": "Покупатель не найден.",
  "err.loyalty.negative": "Нельзя списать больше баллов, чем есть: на балансе {points}.",
  "err.loyalty.busy": "Баланс менялся одновременно с вашей правкой. Обновите страницу и повторите.",
  "err.loyalty.tiers": "Уровней может быть не больше {max}.",
  "err.loyalty.tierInvalid":
    "У каждого уровня нужны название (до 40 знаков), сумма от 0 и процент от 1 до 100.",
  "err.loyalty.tierDup": "Суммы «от» у уровней не должны повторяться.",
  "err.invoice.empty": "Добавьте хотя бы одну позицию.",
  "err.invoice.unavailable": "Товар скрыт, удалён или вариант выбран неверно.",
  "err.invoice.mixed": "Цифровые и физические товары — разными счетами.",
  "err.invoice.digitalLimit": "Цифровой товар — одна штука в счёте.",
  "err.invoice.outOfStock": "Не хватает товара на складе.",
  "err.invoice.failed": "Не удалось собрать счёт, попробуйте ещё раз.",
  "err.invoice.cancelled":
    "Счёт не сохранился и отменён, покупателю ничего не ушло. Выставьте его заново.",
  "err.invoice.noCustomer": "Покупатель не найден.",
  "err.invoice.blocked": "Покупатель заблокирован.",
  "err.invoice.noShopInChannel":
    "В этом канале выключено оформление заказа — счёт покупатель не сможет оплатить.",
  "err.invoice.noBot": "У магазина не подключён Telegram-бот.",
  "err.invoice.linkPhysical":
    "Физические товары ссылкой на сайт не выставить: покупателю нужно выбрать дату и адрес. Включите оформление заказа в этом канале.",
  "err.invoice.noPayment": "Не настроены способы оплаты магазина.",
  "err.ticket.badAssignee": "Такого сотрудника нет в команде магазина.",
  "err.review.notDelivered":
    "Ответ не доставлен: покупатель недоступен в своём канале (заблокировал бота или диалог закрыт).",
  "err.review.publicNotSaved":
    "Ответ не сохранён для витрины. Если он уже ушёл покупателю, повторите только «Показать на витрине».",
  "err.template.notEmpty":
    "Примеры добавляются только в пустой магазин — у вас уже есть товары или категории.",
  "err.upload.tooBig": "Файл больше {mb} МБ.",
  "err.upload.badType": "Этот тип файла не поддерживается.",
  "err.upload.empty": "Файл пустой.",
  "err.upload.notStored": "Файл не дошёл до хранилища. Попробуйте ещё раз.",
  // рассылки WhatsApp
  "err.admin.waPickTemplate": "Выберите аккаунт и шаблон WhatsApp.",
  "err.admin.waNotYours": "Этот аккаунт WhatsApp не подключён к вашему магазину.",
  "err.admin.waTemplateMissing": "Шаблон не найден — обновите список шаблонов.",
  "err.admin.waTemplateNotApproved":
    "Шаблон ещё не одобрен Meta (статус {status}) — отправлять нельзя.",
  "err.admin.waTemplateParams": "Шаблон ждёт {count} подстановок — заполните все.",
  "err.admin.waSyncFailed": "Не удалось обновить шаблоны",
  "err.admin.waRejected": "Meta не приняла шаблон",
  // чат с покупателем
  "err.admin.noZernioDialog": "У покупателя нет диалога в Zernio — ответить некуда",
  "err.admin.inboxAssignee": "Такого пользователя нет в команде магазина.",
  "err.admin.sendFailed": "Не удалось отправить сообщение",
  "err.admin.sendTelegramFailed": "Не удалось отправить сообщение в Telegram",
  "err.admin.chatAttachmentBad":
    "Этот файл отправить нельзя: фото — JPEG или PNG до 5 МБ, документ — PDF, Word, Excel, PowerPoint, ZIP или TXT до 20 МБ.",
  "err.admin.tgBuyerUnreachable":
    "Покупатель недоступен в Telegram: он заблокировал бота или удалил аккаунт.",
  "err.admin.tgFileRejected":
    "Telegram не принял файл: проверьте размер и формат или отправьте его документом.",
  "err.admin.channelRefused": "Сообщение не ушло: {reason}",
  "err.admin.waWindowNoTemplate":
    "Прошло больше 24 часов с последнего сообщения покупателя — WhatsApp разрешает писать только одобренным шаблоном. Задайте его: Настройки → «Автоответчик · WhatsApp» → «Шаблон для сообщений вне 24-часового окна».",
  "err.admin.waNoPhone":
    "Прошло больше 24 часов с последнего сообщения покупателя, а его номера нет — шаблон отправить некуда.",
  "err.admin.igWindowClosed":
    "Прошло больше 24 часов с последнего сообщения покупателя — Instagram не даёт написать ему первым. Ответ уйдёт, когда он напишет сам.",
  "err.admin.igWindowLink":
    "Прошло больше 24 часов с последнего сообщения покупателя — Instagram не даёт написать ему первым. Ответ уйдёт, когда он напишет сам. Ссылка на его заказ: {url}",
  // CRM, Instagram, акции, возвратные продажи
  "err.admin.crmUrl": "Адрес должен начинаться с https:// и вести на внешний сервер.",
  "err.admin.crmSaveFirst": "Сначала сохраните адрес вебхука.",
  "err.admin.igPostNotFound": "Zernio не нашёл публикацию по ссылке — проверьте ссылку и аккаунт.",
  "err.admin.igZernioDenied":
    "Zernio не даёт доступа к профилю или аккаунту Instagram этого магазина, поэтому правила и публикации не видны. Напишите оператору платформы: нужно заново привязать профиль Zernio.",
  "err.admin.igZernioUnavailable":
    "Zernio сейчас не отвечает — правила и публикации не загрузились. Обновите страницу через пару минут.",
  "err.admin.offerEnd": "Окончание акции должно быть позже начала.",
  "err.admin.offerPriceScope": "Новую цену можно задать только для товара, не для категории.",
  "err.admin.offerPriceHigher": "Новая цена должна быть ниже обычной цены товара.",
  "err.admin.offerPercent": "Скидка — от 1 до 99 процентов.",
  "err.admin.offerCategory": "Выберите категорию.",
  "err.admin.offerProduct": "Выберите товар.",
  "err.admin.offersFull": "Слишком много акций: удалите прошедшие, прежде чем добавлять новые.",
  "err.admin.offerAnnounceModule":
    "Рассылка недоступна: нужен модуль «Рассылки» и подключённый Telegram-бот.",
  "err.admin.offerGone": "Акция не найдена.",
  "err.admin.offerAnnounceEnded": "Акция уже закончилась.",
  "err.admin.offerAnnounced":
    "Покупателей уже звали на эту акцию — повторная рассылка не отправляется.",
  "err.admin.offerAnnounceBusy": "Уже идёт другая рассылка — дождитесь её и нажмите снова.",
  "err.admin.offerAnnounceNone": "Некому писать: в боте нет покупателей.",
  "err.admin.winbackOrder": "Второе сообщение должно идти позже первого.",
  "err.admin.winbackPromo":
    "Промокод {code} не найден или не действует — заведите его в «Скидках».",
  // действия с заказом (admin.server runOrderAction)
  "msg.orders.rejected": "Заказ #{no} отклонён",
  "msg.orders.alreadyClosed": "Заказ #{no} уже закрыт ({status})",
  "msg.orders.accepted": "Заказ #{no} принят",
  "msg.orders.acceptedPaid": "Заказ #{no} принят, записана оплата {sum}",
  "msg.orders.cannotAccept": "Заказ #{no} нельзя принять из статуса «{status}»",
  "msg.orders.noDialog": "У покупателя из {platform} нет диалога для выдачи",
  "msg.orders.alreadyDelivered": "Заказ #{no} уже выдан",
  "msg.orders.langAsked":
    "Заказ #{no}: покупателю задан вопрос о языке ({count} поз.) — файлы уйдут после ответа",
  "msg.orders.delivered": "Заказ #{no} выдан: {count} поз.",
  "msg.orders.partial": "Выдано {sent}, не удалось {failed}. Проверьте файлы товаров и повторите.",
  "msg.orders.noTransition": "Из этого статуса перехода нет",
  "msg.orders.status": "Статус: {status}",
  "msg.orders.statusChanged": "Статус уже изменился",
  "msg.orders.remindOnlyAwaiting": "Напоминание только для заказов, ждущих оплаты",
  "msg.orders.reminded": "Напоминание отправлено",
  "msg.orders.alreadyReminded": "Напоминание об этом заказе уже отправлено",
  "msg.orders.remindFailed": "Не удалось отправить",
  // курсы (core/courses)
  "err.course.noProduct": "Товар не найден.",
  "err.course.physical": "Курс можно сделать только из цифрового товара, не из физического.",
  "err.course.tooMany": "В курсе не больше {max} уроков.",
  "err.course.noTitle": "У урока {lesson} нет названия.",
  "err.course.badLink": "Ссылка в уроке {lesson} должна начинаться с https://.",
  "err.course.tooManyFiles": "В уроке {lesson} не больше {max} файлов.",
  "err.course.emptyLesson": "Урок {lesson} пустой: добавьте текст, файл или ссылку.",
  "err.course.badSchedule": "Уроки можно открывать раз в 1–60 дней.",
  "err.course.badChannel": "Канал курса: id вида -1001234567890 или @имя_канала.",
  "err.course.badCohort":
    "Поток {cohort}: укажите дату и время старта; последний день набора — датой.",
  "err.course.badTariff": "Срок доступа тарифа — от 1 до 3650 дней.",
  "err.course.badLesson": "Урок {lesson} повреждён — удалите его и добавьте заново.",
  "err.course.tgVideoGone": "Этого видео в уроке уже нет — обновите страницу.",
  "err.course.shortBad": "Короткая ссылка — латиница, цифры и дефис, от 2 до 40 знаков.",
  "err.course.shortTaken": "Эта короткая ссылка уже у другого курса.",
  "err.broadcast.badSegment": "Сегмент заполнен не полностью.",
  "err.broadcast.badSchedule": "Время отправки — от минуты до 60 дней вперёд.",
  "err.broadcast.followupOfFollowup":
    "Это уже досылка — досылать её ещё раз нельзя. Выберите исходную рассылку.",
  "err.broadcast.followupWindowOpen":
    "Три дня после отправки ещё не прошли — заказавшие пока не определены. Досылать можно позже.",
  "err.stock.receiptEmpty": "Добавьте в приход хотя бы одну позицию.",
  "err.stock.receiptTooBig": "В приходе не больше {max} позиций.",
  "err.stock.receiptDuplicate": "Одна и та же позиция указана дважды.",
  "err.stock.badQty": "Количество — целое число от 1 до {max}.",
  "err.stock.badPrice": "Цена закупки — число от 0 до 1 000 000 000.",
  "err.stock.untracked": "У товара не ведётся остаток — включите учёт в карточке товара.",
  "err.stock.receiptNotFound": "Приход не найден.",
  "err.stock.receiptNotDraft": "Приход уже проводится или проведён — изменить его нельзя.",
  "err.stock.receiptTaken": "Приход проводит другой сотрудник — обновите страницу.",
  "err.stock.receiptPosted":
    "Приход уже проведён или проводится — повторно остаток не прибавляется.",
  "err.stock.receiptProduct": "Товар не найден.",
  "err.stock.suppliersChanged": "Список поставщиков изменился. Обновите страницу и повторите.",
  "err.stock.supplierNotFound": "Такого поставщика нет — возможно, его уже удалили.",
  "err.stock.supplierName": "Укажите название поставщика.",
  "err.stock.suppliersMax": "Поставщиков не больше {max}.",
  "err.stock.productNotFound": "Товар не найден.",
  "err.stock.writeoffReason": "Выберите причину списания.",
  "err.stock.writeoffTooMuch": "Нельзя списать {qty} шт.: на складе {stock}.",
  "err.stock.badCount": "Фактический остаток — целое число от 0 до {max}.",
  "err.stock.stocktakeClosed": "Инвентаризация уже подтверждена или отменена — начните новую.",
  "err.stock.stocktakeTooBig": "В инвентаризации не больше {max} товаров.",
  "err.stock.stocktakeTaken": "Инвентаризацию подтверждает другой сотрудник — обновите страницу.",
  "err.stock.stocktakePosted":
    "Инвентаризация уже подтверждена или подтверждается — повторно остаток не меняется.",
  "err.builder.noClient": "Такого клиента у бота нет. Обновите страницу.",
  "err.builder.noSeller": "Такого сотрудника в команде нет.",
  "err.builder.noTag": "Такой метки у бота нет. Обновите страницу.",
  "err.builder.mailGone": "Рассылка уже ушла или отменена. Обновите страницу.",
  "err.builder.mailIssues": "Рассылка не готова: проверьте текст, кнопки и время.",
  "err.builder.mailStep":
    "Кнопка ведёт в шаг, которого нет в запущенном боте. Запустите новую версию бота.",
  "err.builder.noRow": "Этой строки уже нет. Обновите страницу.",
  "err.builder.lockedCell": "Этот столбец ведёт бот, руками его не поменять.",
  "err.builder.badCell":
    "Такое значение в этот столбец не подходит. Проверьте и попробуйте ещё раз.",
  "err.builder.notYours":
    "Этот клиент закреплён не за вами. Попросите администратора передать его вам.",
  "err.builder.busyRows": "Таблицу правят сразу несколько человек. Повторите.",
  "err.builder.paidByHand":
    "«Оплачен» ставит бот, когда деньги подтверждены. Нажмите «Деньги пришли» у счёта.",
  "err.builder.cancelledRow":
    "Отменённое не вернуть: товар и время уже свободны для других. Оформите заново.",
  "err.builder.busyClient": "Клиент сейчас пишет боту. Повторите через пару секунд.",
  "err.builder.refundGone": "Эти деньги уже возвращены или платёж изменился. Обновите страницу.",
  "err.builder.refundSum": "Вернуть можно не больше, чем клиент заплатил. Проверьте сумму.",
  "err.builder.refundNobody": "Данные этого клиента удалены, вернуть деньги через бота нельзя.",
  "err.builder.refundRefused": "Telegram не вернул Звёзды: {why}. Деньги остались у вас.",
  "err.builder.refundUnknown":
    "Telegram не ответил. Нажмите ещё раз: дважды одни и те же Звёзды он не вернёт.",
  "err.builder.channelNotReady": "Сначала подключите этот канал в настройках.",
  "err.builder.channelNotLive": "Сначала запустите бота, потом включайте каналы.",
} as const;

export const kk: SectionDict<typeof ru> = {
  "err.admin.consultantSeparate":
    "ЖИ-кеңесші — жеке өнім, ол дүкенге кірмейді. Керек болса, қолдауға жазыңыз.",
  "err.auth.ownerOnly": "Мұны тек дүкен иесі өзгерте алады.",
  "err.auth.adminOnly": "Мұны тек дүкен иесі немесе әкімшісі өзгерте алады.",
  "err.auth.viewOnly": "Сіздің рөліңізге өзгерту құқығы берілмеген — тек қарау.",
  "err.auth.accountantDenied": "Бұл бөлім бухгалтерге қолжетімсіз.",
  "err.auth.moduleOff": "«{module}» модулі тарифіңізге қосылмаған.",
  "err.builder.off": "Бұл дүкенге бот конструкторы қосылмаған.",
  "err.builder.notLive":
    "Бот қазір іске қосылмаған, клиентке жауап бармайды. Ботты іске қосып, қайта басыңыз.",
  "err.homework.emptyRevise":
    "Нені түзету керегін жазыңыз: түсініктемесіз оқушы не дұрыс емес екенін түсінбейді.",
  "err.homework.stale":
    "Сіз бұрынғы нұсқаны қарап отырғанда оқушы жаңа нұсқа жіберді. Бетті жаңартыңыз.",
  "err.homework.notWaiting": "Бұл жұмыс тексеріліп қойған.",
  "err.curators.duplicate": "Екі куратордың Telegram-ы бірдей: қайталанғанын алып тастаңыз.",
  "err.pricelist.off": "Прайс бойынша кеңесші дүкенде қосылмаған — оны оператор қосады.",
  "err.pricelist.driveLink":
    "Google Drive-тағы файлға сілтеме керек (drive.google.com/file/d/…), сілтемесі бар барлық адамға ашық.",
  "err.pricelist.driveFolder":
    "Бұл қалтаға сілтеме. Drive-та прайс файлын ашып, соған сілтемені көшіріңіз.",
  "err.pricelist.driveClosed":
    "Файл жүктелмеді: «Сілтемесі бар барлық адам» қолжетімділігін ашып, қайталап көріңіз.",
  "err.pricelist.driveTooBig": "Файл {mb} МБ-тан үлкен.",
  "err.pricelist.empty":
    "Файлда бірде-бір позиция табылмады. 1С-тен CSV немесе Excel түсірілімі керек: атауы, бөлімі, өлшемі, бағасы.",
  "err.pricelist.badUrl": "Сайт мекенжайы https:// деп басталуы керек",
  "err.pricelist.badHours":
    "Жұмыс уақыты: ашылуы 0-ден 23-ке дейін, жабылуы 1-ден 24-ке дейін және олар сәйкес келмеуі керек.",
  "err.pricelist.noBrand": "Дүкен атауын көрсетіңіз.",
  "err.pricelist.noTask": "Тапсырма тізімде жоқ — бетті жаңартыңыз.",
  "err.pricelist.badRate": "Рубльдің теңгеге бағамы — 1-ден 20-ға дейінгі сан, мысалы 4,79.",
  "err.pricelist.badFile": "Файл табылмады — қайта жүктеңіз.",
  "err.pricelist.noMatch": "Прайстағыдай модельді көрсетіңіз: мысалы «Uchino Zero Twist».",
  "err.pricelist.kbTooMany":
    "Білім базасында {count} мақала болар еді, ал {max} ғана сыяды. Артығын өшіріңіз немесе мақалаларды біріктіріңіз.",
  "err.pricelist.kbEmpty": "Мақаланың атауы мен мәтіні болуы керек.",
  "err.pricelist.kbEmptyFile": "Файлда мәтін жоқ.",
  "err.pricelist.kbPdfScan":
    "Бұл PDF-те мәтін қабаты жоқ — сканға ұқсайды. Мәтінін тінтуірмен белгілеуге болатын PDF жіберіңіз немесе мәтінді қойыңыз.",
  "err.pricelist.kbPdfBroken": "PDF оқылмады.",
  "err.pricelist.kbDocxBroken": "Word құжаты оқылмады.",
  "err.pricelist.kbOldDoc":
    "Бұл Word-тың ескі пішімі (.doc). Құжатты .docx немесе PDF ретінде сақтап, қайта жүктеңіз.",
  "err.pricelist.kbFileTooBig":
    "Файл {mb} МБ-тан үлкен — оны бөліктерге бөліңіз немесе мәтінді қойыңыз.",
  "err.pricelist.kbNoArticles":
    "Мақалалар бөлінбеді. Мақалаларды ### немесе --- жолымен бөліңіз, бірінші жол — тақырып.",
  "err.pricelist.kbNothingChosen": "Кем дегенде бір мақаланы белгілеңіз.",
  "err.pipeline.leadNotFound": "Өтінім табылмады.",
  "err.pipeline.badOwner": "Дүкен командасында мұндай қызметкер жоқ.",
  "err.catalog.sheetBadLink": "Google Кестеге сілтеме керек (docs.google.com/spreadsheets/…)",
  "err.auth.shopSwitch": "Бұл дүкен сіздікімен байланыстырылмаған.",
  "err.login.tooMany": "Сәтсіз әрекеттер тым көп. 15 минуттан кейін қайталап көріңіз.",
  "err.login.oldPlatform":
    "Дүкеніңіз әзірге FrogFlow-тың бұрынғы платформасында жұмыс істейді — бұрынғы панельге кіріңіз. Жаңа платформаға көшіруді оператор қосады.",
  "err.admin.loginFormat":
    "Логин: латын әріптері, цифрлар, нүкте, дефис және «_», 3-тен 40 таңбаға дейін.",
  "err.admin.loginIsOwner": "Бұл — дүкен иесінің логині.",
  "err.admin.loginTaken": "«{login}» логині бос емес.",
  "err.instagram.postTaken":
    "Бұл постта «{name}» ережесі бар. Соны өзгертіңіз немесе өшіріңіз, содан кейін осыны сақтаңыз.",
  "err.admin.passwordRequired": "Жаңа пайдаланушыға құпиясөз қажет.",
  "err.admin.passwordShort": "Құпиясөз кемінде 8 таңбадан тұруы керек.",
  "err.admin.teamLimit": "Бір дүкенде 20-дан артық пайдаланушы болмайды.",
  "err.admin.inviteLimit": "Бір уақытта 20-дан артық шақыру болмайды — артығын кері қайтарыңыз.",
  "err.notify.urgentTelegram":
    "Шұғыл оқиғаларды (тапсырыс, беру іркілісі, шағым) Telegram-да өшіруге болмайды: олар әрқашан сонда келеді, пошта — қосымша.",
  "err.notify.checkTooOften": "Тексеру дәл қазір іске қосылды — бірнеше секунд күте тұрыңыз.",
  "err.admin.digitalNeedsFile":
    "Цифрлық тауарға кемінде бір файл қажет — әйтпесе сатып алушы төлейді де, ештеңе алмайды.",
  "err.admin.variantNeedsFile":
    "«{name}» нұсқасында файл жоқ: оған файл немесе «барлық нұсқаларға» файл қосыңыз.",
  "err.admin.fileVariantGone":
    "Файл тізімде жоқ «{name}» нұсқасына байланған. Басқа нұсқаны таңдаңыз.",
  "err.admin.productGone": "Тауар табылмады — мүмкін, ол жойылған.",
  "err.admin.orderNotFound": "Тапсырыс табылмады",
  "err.admin.unknownTimezone": "Белгісіз уақыт белдеуі",
  "err.admin.channelOff":
    "Бұл арна тарифіңізге қосылмаған — «Модульдер» бөлімінде өтінім қалдырыңыз.",
  "err.admin.accountUnknown": "Бұл аккаунт қосылғандар тізімінде жоқ — бетті жаңартыңыз.",
  "err.admin.noAnthropicKey": "Платформада Anthropic кілті орнатылмаған.",
  "err.admin.percentMax": "Пайыз 100-ден аспауы керек.",
  "err.admin.codeTaken": "Мұндай код бұрыннан бар.",
  "err.admin.codeGenFailed": "Бірегей код құрастыру мүмкін болмады",
  "err.admin.giftSaleAmounts": "Кемінде бір номинал көрсетіңіз.",
  "err.server.failed":
    "Әрекетті орындау мүмкін болмады: серверде ақау. Қайта көріңіз — есеп бізге жетті.",
  "err.server.badInput": "Форма деректері тексерістен өтпеді. Өрістерді тексеріп, қайта көріңіз.",
  "err.assist.noKey": "ЖИ-көмекші қолжетімсіз: платформада кілт берілмеген.",
  "err.assist.preview":
    "Алдын ала қарау: платформаның ақшасын жұмсамау үшін ЖИ шақырулары өшірулі.",
  "err.assist.noName": "Алдымен тауардың атауын жазыңыз.",
  "err.assist.limit": "Бүгінгі жобалар таусылды (күніне {limit}). Ертең қайталаңыз.",
  "err.assist.budget": "ЖИ шығынының күндік шегі таусылды. Ертең қайталаңыз.",
  "err.assist.balance": "ЖИ балансы таусылды. Оны «ЖИ балансы» бөлімінде толтырыңыз.",
  "err.assist.busy": "ЖИ-көмекші қазір бос емес. Қайта көріңіз.",
  "err.assist.failed": "ЖИ-көмекші жауап бермеді. Қайта көріңіз.",
  "err.assist.salesEmpty": "Екі кезеңде де сатылым жоқ — түсіндіретін ештеңе жоқ.",
  "err.assist.salesLimit":
    "ЖИ-көмекшіге күндізгі сұраныс шегі таусылды (жобалармен бірге күніне {limit}). Ертең қайталаңыз.",
  "err.assist.noProduct": "Тауар табылмады.",
  "err.review.notFound": "Пікір табылмады.",
  "err.ticket.notFound": "Өтініш табылмады.",
  "err.customer.notFound": "Сатып алушы табылмады.",
  "err.loyalty.negative": "Бар ұпайдан артық шегеруге болмайды: балансте {points}.",
  "err.loyalty.busy":
    "Баланс сіздің өзгертуіңізбен бір мезгілде өзгерді. Бетті жаңартып, қайталаңыз.",
  "err.loyalty.tiers": "Деңгей саны {max}-тен аспауы керек.",
  "err.loyalty.tierInvalid":
    "Әр деңгейге атау (40 таңбаға дейін), 0-ден бастап сома және 1-ден 100-ге дейін пайыз қажет.",
  "err.loyalty.tierDup": "Деңгейлердің «бастап» сомалары қайталанбауы керек.",
  "err.invoice.empty": "Кемінде бір позиция қосыңыз.",
  "err.invoice.unavailable": "Тауар жасырылған, жойылған немесе нұсқа қате таңдалған.",
  "err.invoice.mixed": "Цифрлық және физикалық тауарлар — бөлек шоттармен.",
  "err.invoice.digitalLimit": "Цифрлық тауар шотта бір дана ғана.",
  "err.invoice.outOfStock": "Қоймада тауар жетпейді.",
  "err.invoice.failed": "Шотты жинау мүмкін болмады, қайталап көріңіз.",
  "err.invoice.cancelled":
    "Шот сақталмай, бас тартылды, сатып алушыға ештеңе жіберілмеді. Шотты қайта шығарыңыз.",
  "err.invoice.noCustomer": "Сатып алушы табылмады.",
  "err.invoice.blocked": "Сатып алушы бұғатталған.",
  "err.invoice.noShopInChannel":
    "Бұл арнада тапсырыс беру өшірулі — сатып алушы шотты төлей алмайды.",
  "err.invoice.noBot": "Дүкенге Telegram-бот қосылмаған.",
  "err.invoice.linkPhysical":
    "Физикалық тауарларды сайтқа сілтемемен шығаруға болмайды: сатып алушыға күн мен мекенжайды таңдау керек. Осы арнада тапсырыс рәсімдеуді қосыңыз.",
  "err.invoice.noPayment": "Дүкеннің төлем тәсілдері бапталмаған.",
  "err.ticket.badAssignee": "Дүкен командасында мұндай қызметкер жоқ.",
  "err.review.notDelivered":
    "Жауап жеткізілмеді: сатып алушы өз арнасында қолжетімсіз (ботты бұғаттаған немесе диалог жабық).",
  "err.review.publicNotSaved":
    "Жауап витринаға сақталмады. Ол сатып алушыға кетіп қалса, тек «Витринада көрсету» опциясын қайталаңыз.",
  "err.template.notEmpty": "Үлгілер тек бос дүкенге қосылады — сізде тауарлар немесе санаттар бар.",
  "err.upload.tooBig": "Файл {mb} МБ-тан үлкен.",
  "err.upload.badType": "Бұл файл түріне қолдау көрсетілмейді.",
  "err.upload.empty": "Файл бос.",
  "err.upload.notStored": "Файл қоймаға жетпеді. Қайта көріңіз.",
  "err.admin.waPickTemplate": "WhatsApp аккаунты мен шаблонын таңдаңыз.",
  "err.admin.waNotYours": "Бұл WhatsApp аккаунты дүкеніңізге қосылмаған.",
  "err.admin.waTemplateMissing": "Шаблон табылмады — шаблондар тізімін жаңартыңыз.",
  "err.admin.waTemplateNotApproved":
    "Шаблонды Meta әлі мақұлдаған жоқ (мәртебесі {status}) — жіберуге болмайды.",
  "err.admin.waTemplateParams": "Шаблонға {count} мән қажет — барлығын толтырыңыз.",
  "err.admin.waSyncFailed": "Шаблондарды жаңарту мүмкін болмады",
  "err.admin.waRejected": "Meta шаблонды қабылдамады",
  "err.admin.noZernioDialog": "Сатып алушының Zernio-да диалогы жоқ — жауап жіберетін жер жоқ",
  "err.admin.inboxAssignee": "Мұндай пайдаланушы дүкен командасында жоқ.",
  "err.admin.sendFailed": "Хабарламаны жіберу мүмкін болмады",
  "err.admin.sendTelegramFailed": "Хабарламаны Telegram-ға жіберу мүмкін болмады",
  "err.admin.chatAttachmentBad":
    "Бұл файлды жіберуге болмайды: фото — 5 МБ-қа дейінгі JPEG немесе PNG, құжат — 20 МБ-қа дейінгі PDF, Word, Excel, PowerPoint, ZIP немесе TXT.",
  "err.admin.tgBuyerUnreachable":
    "Сатып алушы Telegram-да қолжетімсіз: ол ботты бұғаттаған немесе аккаунтын жойған.",
  "err.admin.tgFileRejected":
    "Telegram файлды қабылдамады: өлшемі мен пішімін тексеріңіз немесе құжат ретінде жіберіңіз.",
  "err.admin.channelRefused": "Хабарлама жіберілмеді: {reason}",
  "err.admin.waWindowNoTemplate":
    "Сатып алушының соңғы хабарламасынан бері 24 сағаттан көп өтті — WhatsApp тек бекітілген шаблонмен жазуға рұқсат береді. Оны орнатыңыз: Баптаулар → «Автожауап · WhatsApp» → «24 сағаттық терезеден тыс хабарламалар шаблоны».",
  "err.admin.waNoPhone":
    "Сатып алушының соңғы хабарламасынан бері 24 сағаттан көп өтті, ал оның нөмірі жоқ — шаблонды жіберетін жер жоқ.",
  "err.admin.igWindowClosed":
    "Сатып алушының соңғы хабарламасынан бері 24 сағаттан көп өтті — Instagram оған бірінші жазуға рұқсат бермейді. Ол өзі жазғанда жауап кетеді.",
  "err.admin.igWindowLink":
    "Сатып алушының соңғы хабарламасынан бері 24 сағаттан көп өтті — Instagram оған бірінші жазуға рұқсат бермейді. Ол өзі жазғанда жауап кетеді. Оның тапсырысының сілтемесі: {url}",
  "err.admin.crmUrl": "Мекенжай https:// деп басталып, сыртқы серверге апаруы керек.",
  "err.admin.crmSaveFirst": "Алдымен вебхук мекенжайын сақтаңыз.",
  "err.admin.igPostNotFound":
    "Zernio сілтеме бойынша жарияланымды таппады — сілтеме мен аккаунтты тексеріңіз.",
  "err.admin.igZernioDenied":
    "Zernio бұл дүкеннің профиліне не Instagram аккаунтына рұқсат бермейді, сондықтан ережелер мен жарияланымдар көрінбейді. Платформа операторына жазыңыз: Zernio профилін қайта байлау керек.",
  "err.admin.igZernioUnavailable":
    "Zernio қазір жауап бермейді — ережелер мен жарияланымдар жүктелмеді. Бірнеше минуттан кейін бетті жаңартыңыз.",
  "err.admin.offerEnd": "Акция басталғаннан кейін аяқталуы керек.",
  "err.admin.offerPriceScope": "Жаңа бағаны тек тауарға қоюға болады, санатқа емес.",
  "err.admin.offerPriceHigher": "Жаңа баға тауардың әдеттегі бағасынан төмен болуы керек.",
  "err.admin.offerPercent": "Жеңілдік — 1-ден 99 пайызға дейін.",
  "err.admin.offerCategory": "Санатты таңдаңыз.",
  "err.admin.offerProduct": "Тауарды таңдаңыз.",
  "err.admin.offersFull": "Акция тым көп: жаңасын қосар алдында өткендерін жойыңыз.",
  "err.admin.offerAnnounceModule":
    "Жіберу қолжетімсіз: «Тарату» модулі мен қосылған Telegram-бот керек.",
  "err.admin.offerGone": "Акция табылмады.",
  "err.admin.offerAnnounceEnded": "Акция аяқталып қойған.",
  "err.admin.offerAnnounced": "Сатып алушылар бұл акцияға шақырылған — қайта жіберілмейді.",
  "err.admin.offerAnnounceBusy": "Басқа тарату жүріп жатыр — аяқталуын күтіп, қайта басыңыз.",
  "err.admin.offerAnnounceNone": "Жазатын адам жоқ: ботта сатып алушылар жоқ.",
  "err.admin.winbackOrder": "Екінші хабарлама біріншісінен кейін жіберілуі керек.",
  "err.admin.winbackPromo":
    "{code} промокоды табылмады немесе жарамсыз — оны «Жеңілдіктер» бөлімінде жасаңыз.",
  "msg.orders.rejected": "#{no} тапсырыс қабылданбады",
  "msg.orders.alreadyClosed": "#{no} тапсырыс жабылып қойған ({status})",
  "msg.orders.accepted": "#{no} тапсырыс қабылданды",
  "msg.orders.acceptedPaid": "#{no} тапсырыс қабылданды, {sum} төлем жазылды",
  "msg.orders.cannotAccept": "#{no} тапсырысты «{status}» мәртебесінен қабылдауға болмайды",
  "msg.orders.noDialog": "{platform} арқылы келген сатып алушымен беру үшін диалог жоқ",
  "msg.orders.alreadyDelivered": "#{no} тапсырыс бұрын берілген",
  "msg.orders.langAsked":
    "#{no} тапсырыс: сатып алушыдан тіл сұралды ({count} поз.) — файлдар жауаптан кейін жіберіледі",
  "msg.orders.delivered": "#{no} тапсырыс берілді: {count} поз.",
  "msg.orders.partial":
    "Берілді: {sent}, берілмеді: {failed}. Тауар файлдарын тексеріп, қайталаңыз.",
  "msg.orders.noTransition": "Бұл мәртебеден өту жоқ",
  "msg.orders.status": "Мәртебе: {status}",
  "msg.orders.statusChanged": "Мәртебе әлдеқашан өзгерген",
  "msg.orders.remindOnlyAwaiting": "Еске салу тек төлем күтіп тұрған тапсырыстарға жіберіледі",
  "msg.orders.reminded": "Еске салу жіберілді",
  "msg.orders.alreadyReminded": "Бұл тапсырыс туралы еске салу жіберіліп қойған",
  "msg.orders.remindFailed": "Жіберу мүмкін болмады",
  "err.course.noProduct": "Тауар табылмады.",
  "err.course.physical": "Курсты тек цифрлық тауардан жасауға болады, физикалық тауардан емес.",
  "err.course.tooMany": "Курста {max} сабақтан көп болмайды.",
  "err.course.noTitle": "{lesson}-сабақтың атауы жоқ.",
  "err.course.badLink": "{lesson}-сабақтағы сілтеме https:// деп басталуы керек.",
  "err.course.tooManyFiles": "{lesson}-сабақта {max} файлдан көп болмайды.",
  "err.course.emptyLesson": "{lesson}-сабақ бос: мәтін, файл немесе сілтеме қосыңыз.",
  "err.course.badSchedule": "Сабақтарды 1–60 күнде бір рет ашуға болады.",
  "err.course.badChannel": "Курс арнасы: -1001234567890 түріндегі id немесе @арна_аты.",
  "err.course.badCohort":
    "{cohort}-ағын: басталу күні мен уақытын көрсетіңіз; қабылдаудың соңғы күні — күнмен.",
  "err.course.badTariff": "Тарифтің қолжетімділік мерзімі — 1-ден 3650 күнге дейін.",
  "err.course.badLesson": "{lesson}-сабақ бүлінген — оны өшіріп, қайта қосыңыз.",
  "err.course.tgVideoGone": "Бұл бейне сабақта енді жоқ — бетті жаңартыңыз.",
  "err.course.shortBad":
    "Қысқа сілтеме — латын әріптері, сандар және сызықша, 2-ден 40 таңбаға дейін.",
  "err.course.shortTaken": "Бұл қысқа сілтеме басқа курста бар.",
  "err.broadcast.badSegment": "Сегмент толық толтырылмаған.",
  "err.broadcast.badSchedule": "Жіберу уақыты — бір минуттан 60 күнге дейін алда.",
  "err.broadcast.followupOfFollowup":
    "Бұл — қайта жіберу, оны тағы қайта жіберуге болмайды. Бастапқы таратуды таңдаңыз.",
  "err.broadcast.followupWindowOpen":
    "Жіберілгеннен кейін үш күн әлі өтпеді — тапсырыс бергендер әлі анықталмады. Кейінірек қайта жіберуге болады.",
  "err.stock.receiptEmpty": "Кіріске кемінде бір позиция қосыңыз.",
  "err.stock.receiptTooBig": "Кірісте {max} позициядан көп болмауы керек.",
  "err.stock.receiptDuplicate": "Бір позиция екі рет көрсетілген.",
  "err.stock.badQty": "Саны — 1-ден {max}-ке дейінгі бүтін сан.",
  "err.stock.badPrice": "Сатып алу бағасы — 0-ден 1 000 000 000-ға дейінгі сан.",
  "err.stock.untracked": "Тауардың қалдығы есепке алынбайды — тауар картасында есепті қосыңыз.",
  "err.stock.receiptNotFound": "Кіріс табылмады.",
  "err.stock.receiptNotDraft":
    "Кіріс жүргізіліп жатыр немесе жүргізілген — оны өзгертуге болмайды.",
  "err.stock.receiptTaken": "Кірісті басқа қызметкер жүргізіп жатыр — бетті жаңартыңыз.",
  "err.stock.receiptPosted": "Кіріс жүргізілген немесе жүргізіліп жатыр — қалдық қайта қосылмайды.",
  "err.stock.receiptProduct": "Тауар табылмады.",
  "err.stock.suppliersChanged": "Жеткізушілер тізімі өзгерді. Бетті жаңартып, қайталаңыз.",
  "err.stock.supplierNotFound": "Мұндай жеткізуші жоқ — мүмкін, оны жойып тастаған.",
  "err.stock.supplierName": "Жеткізушінің атауын көрсетіңіз.",
  "err.stock.suppliersMax": "Жеткізушілер {max}-тен көп болмауы керек.",
  "err.stock.productNotFound": "Тауар табылмады.",
  "err.stock.writeoffReason": "Есептен шығару себебін таңдаңыз.",
  "err.stock.writeoffTooMuch": "{qty} данаға есептен шығаруға болмайды: қоймада {stock}.",
  "err.stock.badCount": "Нақты қалдық — 0-ден {max}-ке дейінгі бүтін сан.",
  "err.stock.stocktakeClosed": "Түгендеу расталған немесе тоқтатылған — жаңасын бастаңыз.",
  "err.stock.stocktakeTooBig": "Түгендеуде {max} тауардан көп болмауы керек.",
  "err.stock.stocktakeTaken": "Түгендеуді басқа қызметкер растап жатыр — бетті жаңартыңыз.",
  "err.stock.stocktakePosted":
    "Түгендеу расталған немесе расталып жатыр — қалдық қайта өзгермейді.",
  "err.builder.noClient": "Ботта мұндай клиент жоқ. Бетті жаңартыңыз.",
  "err.builder.noSeller": "Командада мұндай қызметкер жоқ.",
  "err.builder.noTag": "Ботта мұндай белгі жоқ. Бетті жаңартыңыз.",
  "err.builder.mailGone": "Тарату жіберілген немесе тоқтатылған. Бетті жаңартыңыз.",
  "err.builder.mailIssues": "Тарату дайын емес: мәтінді, батырмаларды және уақытты тексеріңіз.",
  "err.builder.mailStep":
    "Түйме іске қосылған ботта жоқ қадамға апарады. Боттың жаңа нұсқасын іске қосыңыз.",
  "err.builder.noRow": "Бұл жол енді жоқ. Бетті жаңартыңыз.",
  "err.builder.lockedCell": "Бұл бағанды бот жүргізеді, қолмен өзгертуге болмайды.",
  "err.builder.badCell": "Мұндай мән бұл бағанға сәйкес келмейді. Тексеріп, қайта көріңіз.",
  "err.builder.notYours": "Бұл клиент сізге бекітілмеген. Әкімшіден оны сізге беруін сұраңыз.",
  "err.builder.busyRows": "Кестені бірнеше адам қатар өзгертіп жатыр. Қайталаңыз.",
  "err.builder.paidByHand":
    "«Төленді» дегенді ақша расталғанда бот қояды. Шоттың жанындағы «Ақша келді» түймесін басыңыз.",
  "err.builder.cancelledRow":
    "Бас тартылғанды қайтару мүмкін емес: тауар мен уақыт басқаларға ашық. Қайта рәсімдеңіз.",
  "err.builder.busyClient": "Клиент қазір ботқа жазып жатыр. Бірнеше секундтан кейін қайталаңыз.",
  "err.builder.refundGone": "Бұл ақша қайтарылған немесе төлем өзгерген. Бетті жаңартыңыз.",
  "err.builder.refundSum": "Клиент төлегеннен артық қайтаруға болмайды. Соманы тексеріңіз.",
  "err.builder.refundNobody":
    "Бұл клиенттің деректері жойылған, ақшаны бот арқылы қайтару мүмкін емес.",
  "err.builder.refundRefused": "Telegram Жұлдыздарды қайтармады: {why}. Ақша сізде қалды.",
  "err.builder.refundUnknown":
    "Telegram жауап бермеді. Қайта басыңыз: бір Жұлдыздарды ол екі рет қайтармайды.",
  "err.builder.channelNotReady": "Алдымен бұл арнаны баптауларда қосыңыз.",
  "err.builder.channelNotLive": "Алдымен ботты іске қосыңыз, содан кейін арналарды қосыңыз.",
};

export const en: SectionDict<typeof ru> = {
  "err.admin.consultantSeparate":
    "The AI consultant is a separate product and is not part of the shop. Write to support if you need it.",
  "err.auth.ownerOnly": "Only the shop owner can change this.",
  "err.auth.adminOnly": "Only the shop owner or administrator can change this.",
  "err.auth.viewOnly": "Your role cannot make changes — view only.",
  "err.auth.accountantDenied": "This section is not available to the accountant.",
  "err.auth.moduleOff": "The “{module}” module is not included in your plan.",
  "err.builder.off": "The bot builder is not enabled for this shop.",
  "err.builder.notLive":
    "The bot is not running, so the customer would get no reply. Launch the bot and press again.",
  "err.homework.emptyRevise":
    "Write what to fix: without a comment the student won't know what's wrong.",
  "err.homework.stale":
    "The student sent a new version while you were viewing the previous one. Refresh the page.",
  "err.homework.notWaiting": "This work has already been reviewed.",
  "err.curators.duplicate": "Two curators have the same Telegram: remove the duplicate.",
  "err.pricelist.off":
    "The price-list consultant is not enabled for this shop — the operator turns it on.",
  "err.pricelist.driveLink":
    "A Google Drive link to a file is needed (drive.google.com/file/d/…), open to anyone with the link.",
  "err.pricelist.driveFolder":
    "This is a folder link. Open the price list file in Drive and copy the link to it.",
  "err.pricelist.driveClosed":
    "The file did not download: set access to “Anyone with the link” and try again.",
  "err.pricelist.driveTooBig": "The file is larger than {mb} MB.",
  "err.pricelist.empty":
    "No items found in the file. Upload a 1C export in CSV or Excel: name, section, size, price.",
  "err.pricelist.badUrl": "The website address must start with https://",
  "err.pricelist.badHours":
    "Working hours: opening from 0 to 23, closing from 1 to 24, and they must differ.",
  "err.pricelist.noBrand": "Enter the shop name.",
  "err.pricelist.noTask": "The task is no longer in the list — refresh the page.",
  "err.pricelist.badRate": "The RUB to KZT rate must be a number from 1 to 20, e.g. 4.79.",
  "err.pricelist.badFile": "File not found — please upload it again.",
  "err.pricelist.noMatch": "Enter the model as in the price list, e.g. “Uchino Zero Twist”.",
  "err.pricelist.kbTooMany":
    "The knowledge base would have {count} articles, but it holds {max}. Delete some or merge articles.",
  "err.pricelist.kbEmpty": "The article needs a title and text.",
  "err.pricelist.kbEmptyFile": "The file has no text.",
  "err.pricelist.kbPdfScan":
    "This PDF has no text layer — it looks like a scan. Send a PDF whose text can be selected with the mouse, or paste the text.",
  "err.pricelist.kbPdfBroken": "Could not read the PDF.",
  "err.pricelist.kbDocxBroken": "Could not read the Word document.",
  "err.pricelist.kbOldDoc":
    "This is the old Word format (.doc). Save the document as .docx or PDF and upload it again.",
  "err.pricelist.kbFileTooBig":
    "The file is larger than {mb} MB — split it into parts or paste the text.",
  "err.pricelist.kbNoArticles":
    "Could not split the text into articles. Separate articles with a ### or --- line; the first line is the title.",
  "err.pricelist.kbNothingChosen": "Select at least one article.",
  "err.pipeline.leadNotFound": "Lead not found.",
  "err.pipeline.badOwner": "There is no such team member in this shop.",
  "err.catalog.sheetBadLink": "A Google Sheets link is needed (docs.google.com/spreadsheets/…)",
  "err.auth.shopSwitch": "This shop is not linked to yours.",
  "err.login.tooMany": "Too many failed attempts. Please try again in 15 minutes.",
  "err.login.oldPlatform":
    "Your shop still runs on the previous FrogFlow platform — sign in to the old panel. The move to the new one is enabled by the operator.",
  "err.admin.loginFormat":
    "Login: Latin letters, digits, dot, hyphen and “_”, from 3 to 40 characters.",
  "err.admin.loginIsOwner": "This is the shop owner's login.",
  "err.admin.loginTaken": "The login “{login}” is already taken.",
  "err.instagram.postTaken":
    "This post already has the rule “{name}”. Edit it or switch it off, then save this one.",
  "err.admin.passwordRequired": "A new user needs a password.",
  "err.admin.passwordShort": "The password must be at least 8 characters.",
  "err.admin.teamLimit": "A shop can have no more than 20 users.",
  "err.admin.inviteLimit": "No more than 20 invites at once — revoke the extra ones.",
  "err.notify.urgentTelegram":
    "Urgent events (order, delivery failure, complaint) can't be turned off in Telegram: they always arrive there, email is in addition.",
  "err.notify.checkTooOften": "The check has just been run — wait a few seconds.",
  "err.admin.digitalNeedsFile":
    "A digital product needs at least one file — otherwise the buyer pays and gets nothing.",
  "err.admin.variantNeedsFile":
    "The option “{name}” has no files: add a file for it or a file “for all options”.",
  "err.admin.fileVariantGone":
    "A file is linked to the option “{name}”, which is not in the options list. Choose another option.",
  "err.admin.productGone": "Product not found — it may have been deleted.",
  "err.admin.orderNotFound": "Order not found",
  "err.admin.unknownTimezone": "Unknown time zone",
  "err.admin.channelOff":
    "This channel is not included in your plan — send a request in “Modules”.",
  "err.admin.accountUnknown": "This account is not in the connected list — refresh the page.",
  "err.admin.noAnthropicKey": "No Anthropic key is set on the platform.",
  "err.admin.percentMax": "The percentage cannot exceed 100.",
  "err.admin.codeTaken": "This code already exists.",
  "err.admin.codeGenFailed": "Could not generate a unique code",
  "err.admin.giftSaleAmounts": "Enter at least one amount.",
  "err.server.failed":
    "The action failed because of a server error. Please try again — we have already received a report.",
  "err.server.badInput": "The form data did not pass validation. Check the fields and try again.",
  "err.assist.noKey": "The AI assistant is unavailable: the platform has no API key.",
  "err.assist.preview":
    "Preview mode: AI calls are turned off so the platform does not spend money.",
  "err.assist.noName": "Enter the product name first.",
  "err.assist.limit": "No drafts left for today ({limit} per day). Try again tomorrow.",
  "err.assist.budget": "The daily AI spending limit is used up. Try again tomorrow.",
  "err.assist.balance": "Your AI balance has run out. Top it up in the “AI balance” section.",
  "err.assist.busy": "The AI assistant is busy right now. Please try again.",
  "err.assist.failed": "The AI assistant did not respond. Please try again.",
  "err.assist.salesEmpty": "There are no sales in either period — nothing to explain.",
  "err.assist.salesLimit":
    "The daily limit of AI assistant requests is used up ({limit} a day, drafts included). Try again tomorrow.",
  "err.assist.noProduct": "Product not found.",
  "err.review.notFound": "Review not found.",
  "err.ticket.notFound": "Request not found.",
  "err.customer.notFound": "Customer not found.",
  "err.loyalty.negative": "You cannot subtract more points than the balance: {points} available.",
  "err.loyalty.busy":
    "The balance changed at the same time as your edit. Refresh the page and try again.",
  "err.loyalty.tiers": "There can be at most {max} levels.",
  "err.loyalty.tierInvalid":
    "Each level needs a name (up to 40 characters), an amount from 0 and a percent from 1 to 100.",
  "err.loyalty.tierDup": "The “from” amounts of the levels must not repeat.",
  "err.invoice.empty": "Add at least one item.",
  "err.invoice.unavailable": "The product is hidden, deleted or the variant is wrong.",
  "err.invoice.mixed": "Digital and physical products go in separate invoices.",
  "err.invoice.digitalLimit": "A digital product can be in an invoice only once.",
  "err.invoice.outOfStock": "Not enough stock.",
  "err.invoice.failed": "Could not build the invoice, please try again.",
  "err.invoice.cancelled":
    "The invoice was not saved and has been cancelled; nothing was sent to the buyer. Please issue it again.",
  "err.invoice.noCustomer": "Customer not found.",
  "err.invoice.blocked": "The customer is blocked.",
  "err.invoice.noShopInChannel":
    "Checkout is off in this channel, so the customer could not pay the invoice.",
  "err.invoice.noBot": "The shop has no Telegram bot connected.",
  "err.invoice.linkPhysical":
    "Physical goods can't be invoiced by a website link: the customer has to pick a date and address. Turn on checkout in this channel.",
  "err.invoice.noPayment": "The shop has no payment methods set up.",
  "err.ticket.badAssignee": "There is no such member in the shop team.",
  "err.review.notDelivered":
    "The reply was not delivered: the customer is unreachable in their channel (blocked the bot or the chat is closed).",
  "err.review.publicNotSaved":
    "The reply was not saved for the storefront. If it already went to the customer, repeat only “Show on the storefront”.",
  "err.template.notEmpty":
    "Examples can only be added to an empty shop: you already have products or categories.",
  "err.upload.tooBig": "The file is larger than {mb} MB.",
  "err.upload.badType": "This file type is not supported.",
  "err.upload.empty": "The file is empty.",
  "err.upload.notStored": "The file did not reach storage. Please try again.",
  "err.admin.waPickTemplate": "Choose a WhatsApp account and template.",
  "err.admin.waNotYours": "This WhatsApp account is not connected to your shop.",
  "err.admin.waTemplateMissing": "Template not found — refresh the template list.",
  "err.admin.waTemplateNotApproved":
    "The template has not been approved by Meta yet (status {status}) — it cannot be sent.",
  "err.admin.waTemplateParams": "The template expects {count} values — fill them all in.",
  "err.admin.waSyncFailed": "Could not refresh the templates",
  "err.admin.waRejected": "Meta did not accept the template",
  "err.admin.noZernioDialog": "The buyer has no Zernio conversation — there is nowhere to reply",
  "err.admin.inboxAssignee": "There is no such user in the shop team.",
  "err.admin.sendFailed": "Could not send the message",
  "err.admin.sendTelegramFailed": "Could not send the message to Telegram",
  "err.admin.chatAttachmentBad":
    "This file cannot be sent: a photo must be JPEG or PNG up to 5 MB, a document PDF, Word, Excel, PowerPoint, ZIP or TXT up to 20 MB.",
  "err.admin.tgBuyerUnreachable":
    "The buyer is unreachable in Telegram: they blocked the bot or deleted the account.",
  "err.admin.tgFileRejected":
    "Telegram did not accept the file: check its size and format or send it as a document.",
  "err.admin.channelRefused": "The message was not sent: {reason}",
  "err.admin.waWindowNoTemplate":
    "More than 24 hours have passed since the customer's last message — WhatsApp only allows an approved template. Set it in Settings → “Autoresponder · WhatsApp” → “Template for messages outside the 24-hour window”.",
  "err.admin.waNoPhone":
    "More than 24 hours have passed since the customer's last message and there is no phone number to send a template to.",
  "err.admin.igWindowClosed":
    "More than 24 hours have passed since the customer's last message — Instagram does not let you message them first. Your reply can go out once they write.",
  "err.admin.igWindowLink":
    "More than 24 hours have passed since the customer's last message — Instagram does not let you message them first. Your reply can go out once they write. Link to their order: {url}",
  "err.admin.crmUrl": "The address must start with https:// and point to an external server.",
  "err.admin.crmSaveFirst": "Save the webhook address first.",
  "err.admin.igPostNotFound":
    "Zernio could not find a post at this link — check the link and the account.",
  "err.admin.igZernioDenied":
    "Zernio denies access to this shop’s profile or Instagram account, so rules and posts are not visible. Contact the platform operator: the Zernio profile needs to be linked again.",
  "err.admin.igZernioUnavailable":
    "Zernio is not responding right now — rules and posts did not load. Refresh the page in a couple of minutes.",
  "err.admin.offerEnd": "The offer must end after it starts.",
  "err.admin.offerPriceScope": "A new price can be set for a product only, not for a category.",
  "err.admin.offerPriceHigher": "The new price must be lower than the product's regular price.",
  "err.admin.offerPercent": "The discount is from 1 to 99 percent.",
  "err.admin.offerCategory": "Choose a category.",
  "err.admin.offerProduct": "Choose a product.",
  "err.admin.offersFull": "Too many offers: delete past ones before adding new ones.",
  "err.admin.offerAnnounceModule":
    "Sending is unavailable: the Broadcasts module and a connected Telegram bot are required.",
  "err.admin.offerGone": "Offer not found.",
  "err.admin.offerAnnounceEnded": "The offer has already ended.",
  "err.admin.offerAnnounced":
    "Buyers were already invited to this offer — it will not be sent again.",
  "err.admin.offerAnnounceBusy": "Another broadcast is running — wait for it and press again.",
  "err.admin.offerAnnounceNone": "Nobody to write to: the bot has no buyers.",
  "err.admin.winbackOrder": "The second message must be sent later than the first.",
  "err.admin.winbackPromo":
    "Promo code {code} was not found or is not active — create it in “Discounts”.",
  "msg.orders.rejected": "Order #{no} rejected",
  "msg.orders.alreadyClosed": "Order #{no} is already closed ({status})",
  "msg.orders.accepted": "Order #{no} accepted",
  "msg.orders.acceptedPaid": "Order #{no} accepted, payment of {sum} recorded",
  "msg.orders.cannotAccept": "Order #{no} cannot be accepted from the status “{status}”",
  "msg.orders.noDialog": "The buyer from {platform} has no conversation to deliver to",
  "msg.orders.alreadyDelivered": "Order #{no} has already been delivered",
  "msg.orders.langAsked":
    "Order #{no}: the buyer was asked to choose a language ({count} items) — the files will be sent after they reply",
  "msg.orders.delivered": "Order #{no} delivered: {count} items",
  "msg.orders.partial": "Delivered {sent}, failed {failed}. Check the product files and try again.",
  "msg.orders.noTransition": "The status cannot be changed this way",
  "msg.orders.status": "Status: {status}",
  "msg.orders.statusChanged": "The status has already changed",
  "msg.orders.remindOnlyAwaiting": "Reminders are only for orders awaiting payment",
  "msg.orders.reminded": "Reminder sent",
  "msg.orders.alreadyReminded": "A reminder for this order has already been sent",
  "msg.orders.remindFailed": "Could not send",
  "err.course.noProduct": "Product not found.",
  "err.course.physical": "A course can only be made from a digital product, not a physical one.",
  "err.course.tooMany": "A course can have at most {max} lessons.",
  "err.course.noTitle": "Lesson {lesson} has no title.",
  "err.course.badLink": "The link in lesson {lesson} must start with https://.",
  "err.course.tooManyFiles": "Lesson {lesson} can have at most {max} files.",
  "err.course.emptyLesson": "Lesson {lesson} is empty: add text, a file or a link.",
  "err.course.badSchedule": "Lessons can open once every 1–60 days.",
  "err.course.badChannel": "Course channel: an id like -1001234567890 or @channel_name.",
  "err.course.badCohort":
    "Cohort {cohort}: set the start date and time; the last enrolment day as a date.",
  "err.course.badTariff": "A tariff’s access period is 1 to 3650 days.",
  "err.course.badLesson": "Lesson {lesson} is damaged — delete it and add it again.",
  "err.course.tgVideoGone": "This video is no longer in the lesson — refresh the page.",
  "err.course.shortBad": "Short link: Latin letters, digits and hyphens, 2 to 40 characters.",
  "err.course.shortTaken": "Another course already uses this short link.",
  "err.broadcast.badSegment": "The segment is not filled in completely.",
  "err.broadcast.badSchedule": "Send time must be from one minute to 60 days ahead.",
  "err.broadcast.followupOfFollowup":
    "This is already a follow-up — it cannot be followed up again. Pick the original broadcast.",
  "err.broadcast.followupWindowOpen":
    "Three days after sending have not passed yet — buyers are not determined. You can send the follow-up later.",
  "err.stock.receiptEmpty": "Add at least one line to the receipt.",
  "err.stock.receiptTooBig": "A receipt holds at most {max} lines.",
  "err.stock.receiptDuplicate": "The same line is listed twice.",
  "err.stock.badQty": "Quantity must be a whole number from 1 to {max}.",
  "err.stock.badPrice": "Purchase price must be a number from 0 to 1,000,000,000.",
  "err.stock.untracked": "This product has no stock tracking — turn it on in the product card.",
  "err.stock.receiptNotFound": "Receipt not found.",
  "err.stock.receiptNotDraft":
    "The receipt is being posted or is already posted — it can't be changed.",
  "err.stock.receiptTaken": "Another team member is posting this receipt — refresh the page.",
  "err.stock.receiptPosted":
    "The receipt is already posted or being posted — stock is not added again.",
  "err.stock.receiptProduct": "Product not found.",
  "err.stock.suppliersChanged": "The supplier list has changed. Refresh the page and try again.",
  "err.stock.supplierNotFound": "There is no such supplier — it may have been deleted already.",
  "err.stock.supplierName": "Enter the supplier's name.",
  "err.stock.suppliersMax": "No more than {max} suppliers.",
  "err.stock.productNotFound": "Product not found.",
  "err.stock.writeoffReason": "Choose a write-off reason.",
  "err.stock.writeoffTooMuch": "Can't write off {qty}: only {stock} in stock.",
  "err.stock.badCount": "Actual stock must be a whole number from 0 to {max}.",
  "err.stock.stocktakeClosed": "The stocktake is already confirmed or cancelled — start a new one.",
  "err.stock.stocktakeTooBig": "A stocktake holds at most {max} products.",
  "err.stock.stocktakeTaken":
    "Another team member is confirming this stocktake — refresh the page.",
  "err.stock.stocktakePosted":
    "The stocktake is already confirmed or being confirmed — stock is not changed again.",
  "err.builder.noClient": "The bot has no such customer. Refresh the page.",
  "err.builder.noSeller": "There is no such person on the team.",
  "err.builder.noTag": "The bot has no such tag. Refresh the page.",
  "err.builder.mailGone": "This broadcast has already gone out or was cancelled. Refresh the page.",
  "err.builder.mailIssues": "The broadcast is not ready: check the text, buttons and time.",
  "err.builder.mailStep":
    "A button leads to a step the running bot does not have. Launch the new version of the bot.",
  "err.builder.noRow": "This row no longer exists. Refresh the page.",
  "err.builder.lockedCell": "The bot fills this column, so it can’t be edited by hand.",
  "err.builder.badCell": "This value doesn’t fit the column. Check it and try again.",
  "err.builder.notYours":
    "This client is assigned to someone else. Ask an administrator to hand them over to you.",
  "err.builder.busyRows": "Several people are editing this table at once. Try again.",
  "err.builder.paidByHand":
    "The bot marks an order as paid once the money is confirmed. Press the “money received” button on the invoice.",
  "err.builder.cancelledRow":
    "A cancelled record can’t be restored: its item and time are already free for others. Create a new one.",
  "err.builder.busyClient":
    "The client is messaging the bot right now. Try again in a couple of seconds.",
  "err.builder.refundGone":
    "This money has already been refunded or the payment has changed. Refresh the page.",
  "err.builder.refundSum": "You can't refund more than the customer paid. Check the amount.",
  "err.builder.refundNobody":
    "This customer's data was deleted, so the bot can't refund the money.",
  "err.builder.refundRefused":
    "Telegram did not refund the Stars: {why}. The money is still yours.",
  "err.builder.refundUnknown":
    "Telegram did not answer. Press again: it never refunds the same Stars twice.",
  "err.builder.channelNotReady": "Connect this channel in settings first.",
  "err.builder.channelNotLive": "Launch the bot first, then turn channels on.",
};

export const uz: SectionDict<typeof ru> = {
  "err.admin.consultantSeparate":
    "AI-maslahatchi — alohida mahsulot, u do‘konga kirmaydi. Kerak bo‘lsa, qo‘llab-quvvatlashga yozing.",
  "err.auth.ownerOnly": "Buni faqat doʻkon egasi oʻzgartira oladi.",
  "err.auth.adminOnly": "Buni faqat doʻkon egasi yoki administratori oʻzgartira oladi.",
  "err.auth.viewOnly": "Sizning rolingizda oʻzgartirish huquqi yoʻq — faqat koʻrish.",
  "err.auth.accountantDenied": "Bu boʻlim buxgalter uchun yopiq.",
  "err.auth.moduleOff": "«{module}» moduli tarifingizga ulanmagan.",
  "err.builder.off": "Bu doʻkon uchun bot konstruktori yoqilmagan.",
  "err.builder.notLive":
    "Bot hozir ishga tushirilmagan, mijozga javob bormaydi. Botni ishga tushirib, qayta bosing.",
  "err.homework.emptyRevise":
    "Nimani tuzatish kerakligini yozing: izohsiz o‘quvchi nima noto‘g‘ri ekanini tushunmaydi.",
  "err.homework.stale":
    "Siz avvalgi versiyani ko‘rayotganingizda o‘quvchi yangi versiya yubordi. Sahifani yangilang.",
  "err.homework.notWaiting": "Bu ish allaqachon tekshirilgan.",
  "err.curators.duplicate": "Ikki kuratorda bir xil Telegram: takrorini olib tashlang.",
  "err.pricelist.off": "Narxnoma bo‘yicha maslahatchi do‘konda yoqilmagan — uni operator yoqadi.",
  "err.pricelist.driveLink":
    "Google Drive’dagi faylga havola kerak (drive.google.com/file/d/…), havolasi bor hammaga ochiq.",
  "err.pricelist.driveFolder":
    "Bu papkaga havola. Drive’da narxnoma faylini oching va unga havolani nusxalang.",
  "err.pricelist.driveClosed":
    "Fayl yuklanmadi: «Havolasi bor hamma» ruxsatini oching va qayta urinib ko‘ring.",
  "err.pricelist.driveTooBig": "Fayl {mb} MB dan katta.",
  "err.pricelist.empty":
    "Faylda birorta ham pozitsiya topilmadi. 1C dan CSV yoki Excel eksport kerak: nomi, bo‘lim, o‘lcham, narx.",
  "err.pricelist.badUrl": "Sayt manzili https:// bilan boshlanishi kerak",
  "err.pricelist.badHours":
    "Ish vaqti: ochilish 0 dan 23 gacha, yopilish 1 dan 24 gacha va ular bir xil bo‘lmasin.",
  "err.pricelist.noBrand": "Do‘kon nomini kiriting.",
  "err.pricelist.noTask": "Vazifa endi ro‘yxatda yo‘q — sahifani yangilang.",
  "err.pricelist.badRate": "Rublning tengega kursi — 1 dan 20 gacha son, masalan 4,79.",
  "err.pricelist.badFile": "Fayl topilmadi — qaytadan yuklang.",
  "err.pricelist.noMatch": "Modelni narxnomadagidek kiriting: masalan «Uchino Zero Twist».",
  "err.pricelist.kbTooMany":
    "Bilimlar bazasida {count} ta maqola bo‘lardi, sig‘imi esa {max} ta. Ortiqchasini o‘chiring yoki maqolalarni birlashtiring.",
  "err.pricelist.kbEmpty": "Maqolada sarlavha va matn bo‘lishi kerak.",
  "err.pricelist.kbEmptyFile": "Faylda matn yo‘q.",
  "err.pricelist.kbPdfScan":
    "Bu PDF da matn qatlami yo‘q — skanga o‘xshaydi. Matnini sichqoncha bilan belgilash mumkin bo‘lgan PDF yuboring yoki matnni joylashtiring.",
  "err.pricelist.kbPdfBroken": "PDF o‘qilmadi.",
  "err.pricelist.kbDocxBroken": "Word hujjati o‘qilmadi.",
  "err.pricelist.kbOldDoc":
    "Bu Word ning eski formati (.doc). Hujjatni .docx yoki PDF sifatida saqlab, qayta yuklang.",
  "err.pricelist.kbFileTooBig":
    "Fayl {mb} MB dan katta — uni qismlarga bo‘ling yoki matnni joylashtiring.",
  "err.pricelist.kbNoArticles":
    "Maqolalar ajratilmadi. Maqolalarni ### yoki --- qatori bilan ajrating, birinchi qator — sarlavha.",
  "err.pricelist.kbNothingChosen": "Kamida bitta maqolani belgilang.",
  "err.pipeline.leadNotFound": "Ariza topilmadi.",
  "err.pipeline.badOwner": "Doʻkon jamoasida bunday xodim yoʻq.",
  "err.catalog.sheetBadLink": "Google Jadval havolasi kerak (docs.google.com/spreadsheets/…)",
  "err.auth.shopSwitch": "Bu doʻkon sizniki bilan bogʻlanmagan.",
  "err.login.tooMany":
    "Muvaffaqiyatsiz urinishlar juda koʻp. 15 daqiqadan keyin qayta urinib koʻring.",
  "err.login.oldPlatform":
    "Doʻkoningiz hozircha FrogFlowning avvalgi platformasida ishlaydi — avvalgi panelga kiring. Yangi platformaga oʻtishni operator yoqadi.",
  "err.admin.loginFormat":
    "Login: lotin harflari, raqamlar, nuqta, defis va «_», 3 tadan 40 tagacha belgi.",
  "err.admin.loginIsOwner": "Bu doʻkon egasining logini.",
  "err.admin.loginTaken": "«{login}» logini band.",
  "err.instagram.postTaken":
    "Bu postda «{name}» qoidasi allaqachon bor. Uni o‘zgartiring yoki o‘chiring, keyin buni saqlang.",
  "err.admin.passwordRequired": "Yangi foydalanuvchi uchun parol kerak.",
  "err.admin.passwordShort": "Parol kamida 8 ta belgidan iborat boʻlishi kerak.",
  "err.admin.teamLimit": "Bitta doʻkonda 20 tadan ortiq foydalanuvchi boʻlmaydi.",
  "err.admin.inviteLimit":
    "Bir vaqtda 20 tadan ortiq taklif boʻlmaydi — ortiqchasini bekor qiling.",
  "err.notify.urgentTelegram":
    "Shoshilinch hodisalarni (buyurtma, topshirish xatosi, shikoyat) Telegram'da o'chirib bo'lmaydi: ular doim shu yerga keladi, pochta — qo'shimcha.",
  "err.notify.checkTooOften": "Tekshiruv hozirgina ishga tushirilgan — bir necha soniya kuting.",
  "err.admin.digitalNeedsFile":
    "Raqamli mahsulotga kamida bitta fayl kerak — aks holda xaridor pul toʻlaydi-yu, hech narsa olmaydi.",
  "err.admin.variantNeedsFile":
    "«{name}» variantida fayl yoʻq: unga fayl yoki «barcha variantlar uchun» fayl qoʻshing.",
  "err.admin.fileVariantGone":
    "Fayl variantlar roʻyxatida yoʻq «{name}» variantiga bogʻlangan. Boshqa variantni tanlang.",
  "err.admin.productGone": "Mahsulot topilmadi — ehtimol, u o'chirilgan.",
  "err.admin.orderNotFound": "Buyurtma topilmadi",
  "err.admin.unknownTimezone": "Nomaʼlum vaqt mintaqasi",
  "err.admin.channelOff":
    "Bu kanal tarifingizga ulanmagan — «Modullar» boʻlimida soʻrov qoldiring.",
  "err.admin.accountUnknown": "Bu akkaunt ulanganlar ro‘yxatida yo‘q — sahifani yangilang.",
  "err.admin.noAnthropicKey": "Platformada Anthropic kaliti koʻrsatilmagan.",
  "err.admin.percentMax": "Foiz 100 dan oshmasligi kerak.",
  "err.admin.codeTaken": "Bunday kod allaqachon mavjud.",
  "err.admin.codeGenFailed": "Takrorlanmas kod tanlab boʻlmadi",
  "err.admin.giftSaleAmounts": "Kamida bitta nominal kiriting.",
  "err.server.failed":
    "Amalni bajarib boʻlmadi: serverda nosozlik. Qayta urinib koʻring — hisobot bizga yetib keldi.",
  "err.server.badInput":
    "Forma maʼlumotlari tekshiruvdan oʻtmadi. Maydonlarni tekshirib, qayta urinib koʻring.",
  "err.assist.noKey": "AI-yordamchi mavjud emas: platformada kalit berilmagan.",
  "err.assist.preview":
    "Oldindan ko‘rish: platforma pulini sarflamaslik uchun AI chaqiruvlari o‘chirilgan.",
  "err.assist.noName": "Avval mahsulot nomini yozing.",
  "err.assist.limit": "Bugungi qoralamalar tugadi (kuniga {limit}). Ertaga urinib koʻring.",
  "err.assist.budget": "AI xarajatlarining kunlik chegarasi tugadi. Ertaga urinib koʻring.",
  "err.assist.balance": "AI balansi tugadi. Uni «AI balansi» boʻlimida toʻldiring.",
  "err.assist.busy": "AI yordamchi hozir band. Qayta urinib koʻring.",
  "err.assist.failed": "AI-yordamchi javob bermadi. Qayta urinib koʻring.",
  "err.assist.salesEmpty": "Ikkala davrda ham savdo yo‘q — tushuntiradigan narsa yo‘q.",
  "err.assist.salesLimit":
    "AI yordamchiga kunlik so‘rovlar chegarasi tugadi (qoralamalar bilan birga kuniga {limit} ta). Ertaga urinib ko‘ring.",
  "err.assist.noProduct": "Mahsulot topilmadi.",
  "err.review.notFound": "Sharh topilmadi.",
  "err.ticket.notFound": "Murojaat topilmadi.",
  "err.customer.notFound": "Xaridor topilmadi.",
  "err.loyalty.negative": "Balansdagidan koʻp ball ayirib boʻlmaydi: balansda {points}.",
  "err.loyalty.busy":
    "Balans siz oʻzgartirgan paytda oʻzgardi. Sahifani yangilab, qayta urinib koʻring.",
  "err.loyalty.tiers": "Darajalar soni {max} tadan oshmasligi kerak.",
  "err.loyalty.tierInvalid":
    "Har bir daraja uchun nom (40 belgigacha), 0 dan boshlab summa va 1 dan 100 gacha foiz kerak.",
  "err.loyalty.tierDup": "Darajalarning «dan» summalari takrorlanmasligi kerak.",
  "err.invoice.empty": "Kamida bitta pozitsiya qoʻshing.",
  "err.invoice.unavailable": "Mahsulot yashirilgan, oʻchirilgan yoki variant notoʻgʻri tanlangan.",
  "err.invoice.mixed": "Raqamli va jismoniy mahsulotlar — alohida hisoblar bilan.",
  "err.invoice.digitalLimit": "Raqamli mahsulot hisobda faqat bitta.",
  "err.invoice.outOfStock": "Omborda mahsulot yetarli emas.",
  "err.invoice.failed": "Hisobni yigʻib boʻlmadi, qayta urinib koʻring.",
  "err.invoice.cancelled":
    "Hisob saqlanmadi va bekor qilindi, xaridorga hech narsa yuborilmadi. Hisobni qayta chiqaring.",
  "err.invoice.noCustomer": "Xaridor topilmadi.",
  "err.invoice.blocked": "Xaridor bloklangan.",
  "err.invoice.noShopInChannel":
    "Bu kanalda buyurtma berish oʻchirilgan — xaridor hisobni toʻlay olmaydi.",
  "err.invoice.noBot": "Doʻkonga Telegram-bot ulanmagan.",
  "err.invoice.linkPhysical":
    "Jismoniy tovarlarni saytga havola bilan chiqarib boʻlmaydi: xaridor sana va manzilni tanlashi kerak. Bu kanalda buyurtma berishni yoqing.",
  "err.invoice.noPayment": "Doʻkonning toʻlov usullari sozlanmagan.",
  "err.ticket.badAssignee": "Doʻkon jamoasida bunday xodim yoʻq.",
  "err.review.notDelivered":
    "Javob yetkazilmadi: xaridor oʻz kanalida mavjud emas (botni bloklagan yoki suhbat yopilgan).",
  "err.review.publicNotSaved":
    "Javob vitrina uchun saqlanmadi. Agar u xaridorga ketgan boʻlsa, faqat «Vitrinada koʻrsatish»ni takrorlang.",
  "err.template.notEmpty":
    "Namunalar faqat boʻsh do‘konga qo‘shiladi: sizda mahsulot yoki toifalar bor.",
  "err.upload.tooBig": "Fayl {mb} MB dan katta.",
  "err.upload.badType": "Bu fayl turi qoʻllab-quvvatlanmaydi.",
  "err.upload.empty": "Fayl boʻsh.",
  "err.upload.notStored": "Fayl omborga yetib bormadi. Qayta urinib koʻring.",
  "err.admin.waPickTemplate": "WhatsApp akkaunti va shablonini tanlang.",
  "err.admin.waNotYours": "Bu WhatsApp akkaunti doʻkoningizga ulanmagan.",
  "err.admin.waTemplateMissing": "Shablon topilmadi — shablonlar roʻyxatini yangilang.",
  "err.admin.waTemplateNotApproved":
    "Shablon hali Meta tomonidan tasdiqlanmagan (holati {status}) — yuborib boʻlmaydi.",
  "err.admin.waTemplateParams": "Shablon {count} ta qiymat kutmoqda — hammasini toʻldiring.",
  "err.admin.waSyncFailed": "Shablonlarni yangilab boʻlmadi",
  "err.admin.waRejected": "Meta shablonni qabul qilmadi",
  "err.admin.noZernioDialog": "Xaridorning Zernioda suhbati yoʻq — javob yuboradigan joy yoʻq",
  "err.admin.inboxAssignee": "Do‘kon jamoasida bunday foydalanuvchi yo‘q.",
  "err.admin.sendFailed": "Xabarni yuborib boʻlmadi",
  "err.admin.sendTelegramFailed": "Xabarni Telegramga yuborib boʻlmadi",
  "err.admin.chatAttachmentBad":
    "Bu faylni yuborib boʻlmaydi: foto — 5 MB gacha JPEG yoki PNG, hujjat — 20 MB gacha PDF, Word, Excel, PowerPoint, ZIP yoki TXT.",
  "err.admin.tgBuyerUnreachable":
    "Xaridor Telegramda mavjud emas: u botni bloklagan yoki akkauntini oʻchirgan.",
  "err.admin.tgFileRejected":
    "Telegram faylni qabul qilmadi: hajmi va formatini tekshiring yoki hujjat sifatida yuboring.",
  "err.admin.channelRefused": "Xabar yuborilmadi: {reason}",
  "err.admin.waWindowNoTemplate":
    "Xaridorning oxirgi xabaridan beri 24 soatdan ko‘p vaqt o‘tdi — WhatsApp faqat tasdiqlangan shablon bilan yozishga ruxsat beradi. Uni sozlang: Sozlamalar → «Avtojavob · WhatsApp» → «24 soatlik oynadan tashqari xabarlar uchun shablon».",
  "err.admin.waNoPhone":
    "Xaridorning oxirgi xabaridan beri 24 soatdan ko‘p vaqt o‘tdi, uning raqami esa yo‘q — shablonni yuborib bo‘lmaydi.",
  "err.admin.igWindowClosed":
    "Xaridorning oxirgi xabaridan beri 24 soatdan ko‘p vaqt o‘tdi — Instagram unga birinchi bo‘lib yozishga ruxsat bermaydi. U o‘zi yozganda javob ketadi.",
  "err.admin.igWindowLink":
    "Xaridorning oxirgi xabaridan beri 24 soatdan ko‘p vaqt o‘tdi — Instagram unga birinchi bo‘lib yozishga ruxsat bermaydi. U o‘zi yozganda javob ketadi. Buyurtmasiga havola: {url}",
  "err.admin.crmUrl": "Manzil https:// bilan boshlanishi va tashqi serverga olib borishi kerak.",
  "err.admin.crmSaveFirst": "Avval webhook manzilini saqlang.",
  "err.admin.igPostNotFound":
    "Zernio havola boʻyicha postni topmadi — havola va akkauntni tekshiring.",
  "err.admin.igZernioDenied":
    "Zernio bu doʻkonning profili yoki Instagram akkauntiga ruxsat bermaydi, shuning uchun qoidalar va postlar koʻrinmaydi. Platforma operatoriga yozing: Zernio profilini qayta bogʻlash kerak.",
  "err.admin.igZernioUnavailable":
    "Zernio hozir javob bermayapti — qoidalar va postlar yuklanmadi. Bir necha daqiqadan soʻng sahifani yangilang.",
  "err.admin.offerEnd": "Aksiya boshlanganidan keyin tugashi kerak.",
  "err.admin.offerPriceScope": "Yangi narxni faqat mahsulotga qo‘yish mumkin, toifaga emas.",
  "err.admin.offerPriceHigher": "Yangi narx mahsulotning odatdagi narxidan past bo‘lishi kerak.",
  "err.admin.offerPercent": "Chegirma — 1 dan 99 foizgacha.",
  "err.admin.offerCategory": "Toifani tanlang.",
  "err.admin.offerProduct": "Mahsulotni tanlang.",
  "err.admin.offersFull":
    "Aksiyalar juda ko‘p: yangisini qo‘shishdan oldin o‘tganlarini o‘chiring.",
  "err.admin.offerAnnounceModule":
    "Yuborish mavjud emas: «Xabarnomalar» moduli va ulangan Telegram-bot kerak.",
  "err.admin.offerGone": "Aksiya topilmadi.",
  "err.admin.offerAnnounceEnded": "Aksiya allaqachon tugagan.",
  "err.admin.offerAnnounced": "Xaridorlar bu aksiyaga allaqachon chaqirilgan — qayta yuborilmaydi.",
  "err.admin.offerAnnounceBusy": "Boshqa xabar yuborilmoqda — tugashini kutib, qayta bosing.",
  "err.admin.offerAnnounceNone": "Yozadigan odam yo‘q: botda xaridorlar yo‘q.",
  "err.admin.winbackOrder": "Ikkinchi xabar birinchisidan keyin yuborilishi kerak.",
  "err.admin.winbackPromo":
    "{code} promokodi topilmadi yoki amal qilmaydi — uni «Chegirmalar» boʻlimida yarating.",
  "msg.orders.rejected": "#{no} buyurtma rad etildi",
  "msg.orders.alreadyClosed": "#{no} buyurtma allaqachon yopilgan ({status})",
  "msg.orders.accepted": "#{no} buyurtma qabul qilindi",
  "msg.orders.acceptedPaid": "#{no} buyurtma qabul qilindi, {sum} toʻlov yozildi",
  "msg.orders.cannotAccept": "#{no} buyurtmani «{status}» holatidan qabul qilib boʻlmaydi",
  "msg.orders.noDialog": "{platform} orqali kelgan xaridor bilan topshirish uchun suhbat yoʻq",
  "msg.orders.alreadyDelivered": "#{no} buyurtma allaqachon topshirilgan",
  "msg.orders.langAsked":
    "#{no} buyurtma: xaridordan til soʻraldi ({count} ta pozitsiya) — fayllar javobdan keyin yuboriladi",
  "msg.orders.delivered": "#{no} buyurtma topshirildi: {count} ta pozitsiya",
  "msg.orders.partial":
    "Topshirildi: {sent}, topshirib boʻlmadi: {failed}. Mahsulot fayllarini tekshirib, qayta urinib koʻring.",
  "msg.orders.noTransition": "Bu holatdan oʻtish yoʻq",
  "msg.orders.status": "Holat: {status}",
  "msg.orders.statusChanged": "Holat allaqachon oʻzgargan",
  "msg.orders.remindOnlyAwaiting": "Eslatma faqat toʻlov kutayotgan buyurtmalar uchun",
  "msg.orders.reminded": "Eslatma yuborildi",
  "msg.orders.alreadyReminded": "Bu buyurtma haqida eslatma allaqachon yuborilgan",
  "msg.orders.remindFailed": "Yuborib boʻlmadi",
  "err.course.noProduct": "Mahsulot topilmadi.",
  "err.course.physical":
    "Kursni faqat raqamli mahsulotdan yaratish mumkin, jismoniy mahsulotdan emas.",
  "err.course.tooMany": "Kursda {max} tadan ortiq dars boʻlmaydi.",
  "err.course.noTitle": "{lesson}-darsning nomi yoʻq.",
  "err.course.badLink": "{lesson}-darsdagi havola https:// bilan boshlanishi kerak.",
  "err.course.tooManyFiles": "{lesson}-darsda {max} tadan ortiq fayl boʻlmaydi.",
  "err.course.emptyLesson": "{lesson}-dars boʻsh: matn, fayl yoki havola qoʻshing.",
  "err.course.badSchedule": "Darslarni 1–60 kunda bir marta ochish mumkin.",
  "err.course.badChannel": "Kurs kanali: -1001234567890 ko‘rinishidagi id yoki @kanal_nomi.",
  "err.course.badCohort":
    "{cohort}-oqim: boshlanish sanasi va vaqtini kiriting; qabulning oxirgi kuni — sana bilan.",
  "err.course.badTariff": "Tarifning kirish muddati — 1 dan 3650 kungacha.",
  "err.course.badLesson": "{lesson}-dars buzilgan — uni oʻchirib, qaytadan qoʻshing.",
  "err.course.tgVideoGone": "Bu video darsda endi yoʻq — sahifani yangilang.",
  "err.course.shortBad":
    "Qisqa havola — lotin harflari, raqamlar va chiziqcha, 2 dan 40 belgigacha.",
  "err.course.shortTaken": "Bu qisqa havola boshqa kursda band.",
  "err.broadcast.badSegment": "Segment to'liq to'ldirilmagan.",
  "err.broadcast.badSchedule": "Yuborish vaqti — bir daqiqadan 60 kungacha oldinda.",
  "err.broadcast.followupOfFollowup":
    "Bu allaqachon qayta yuborish — uni yana qayta yuborib boʻlmaydi. Dastlabki xabarni tanlang.",
  "err.broadcast.followupWindowOpen":
    "Yuborilgandan keyin uch kun hali oʻtmadi — buyurtma berganlar hali aniqlanmadi. Keyinroq qayta yuborishingiz mumkin.",
  "err.stock.receiptEmpty": "Kirimga kamida bitta pozitsiya qoʻshing.",
  "err.stock.receiptTooBig": "Kirimda {max} tadan ortiq pozitsiya boʻlmasligi kerak.",
  "err.stock.receiptDuplicate": "Bir xil pozitsiya ikki marta koʻrsatilgan.",
  "err.stock.badQty": "Miqdor — 1 dan {max} gacha butun son.",
  "err.stock.badPrice": "Xarid narxi — 0 dan 1 000 000 000 gacha son.",
  "err.stock.untracked": "Tovarning qoldigi hisobga olinmaydi — tovar kartasida hisobni yoqing.",
  "err.stock.receiptNotFound": "Kirim topilmadi.",
  "err.stock.receiptNotDraft": "Kirim oʻtkazilmoqda yoki oʻtkazilgan — uni oʻzgartirib boʻlmaydi.",
  "err.stock.receiptTaken": "Kirimni boshqa xodim oʻtkazmoqda — sahifani yangilang.",
  "err.stock.receiptPosted":
    "Kirim allaqachon oʻtkazilgan yoki oʻtkazilmoqda — qoldiq qayta qoʻshilmaydi.",
  "err.stock.receiptProduct": "Tovar topilmadi.",
  "err.stock.suppliersChanged":
    "Yetkazib beruvchilar roʻyxati oʻzgardi. Sahifani yangilab, qayta urining.",
  "err.stock.supplierNotFound":
    "Bunday yetkazib beruvchi yoʻq — u allaqachon oʻchirilgan boʻlishi mumkin.",
  "err.stock.supplierName": "Yetkazib beruvchining nomini kiriting.",
  "err.stock.suppliersMax": "Yetkazib beruvchilar {max} tadan oshmasligi kerak.",
  "err.stock.productNotFound": "Tovar topilmadi.",
  "err.stock.writeoffReason": "Hisobdan chiqarish sababini tanlang.",
  "err.stock.writeoffTooMuch":
    "{qty} donani hisobdan chiqarib boʻlmaydi: omborda {stock} dona bor.",
  "err.stock.badCount": "Haqiqiy qoldiq — 0 dan {max} gacha butun son.",
  "err.stock.stocktakeClosed":
    "Inventarizatsiya tasdiqlangan yoki bekor qilingan — yangisini boshlang.",
  "err.stock.stocktakeTooBig": "Inventarizatsiyada {max} tadan ortiq tovar boʻlmasligi kerak.",
  "err.stock.stocktakeTaken": "Inventarizatsiyani boshqa xodim tasdiqlamoqda — sahifani yangilang.",
  "err.stock.stocktakePosted":
    "Inventarizatsiya allaqachon tasdiqlangan yoki tasdiqlanmoqda — qoldiq qayta oʻzgarmaydi.",
  "err.builder.noClient": "Botda bunday mijoz yoʻq. Sahifani yangilang.",
  "err.builder.noSeller": "Jamoada bunday xodim yoʻq.",
  "err.builder.noTag": "Botda bunday belgi yoʻq. Sahifani yangilang.",
  "err.builder.mailGone": "Tarqatma yuborilgan yoki bekor qilingan. Sahifani yangilang.",
  "err.builder.mailIssues": "Tarqatma tayyor emas: matn, tugmalar va vaqtni tekshiring.",
  "err.builder.mailStep":
    "Tugma ishga tushirilgan botda yoʻq qadamga olib boradi. Botning yangi versiyasini ishga tushiring.",
  "err.builder.noRow": "Bu qator endi yo‘q. Sahifani yangilang.",
  "err.builder.lockedCell": "Bu ustunni bot yuritadi, qo‘lda o‘zgartirib bo‘lmaydi.",
  "err.builder.badCell": "Bunday qiymat bu ustunga mos emas. Tekshirib, qayta urinib ko‘ring.",
  "err.builder.notYours":
    "Bu mijoz sizga biriktirilmagan. Administratordan uni sizga berishini so‘rang.",
  "err.builder.busyRows": "Jadvalni bir vaqtda bir necha kishi tahrirlamoqda. Qaytadan urining.",
  "err.builder.paidByHand":
    "«To‘langan» holatini pul tasdiqlanganda bot qo‘yadi. Hisob yonidagi «Pul keldi» tugmasini bosing.",
  "err.builder.cancelledRow":
    "Bekor qilinganni qaytarib bo‘lmaydi: tovar va vaqt boshqalar uchun bo‘shagan. Qaytadan rasmiylashtiring.",
  "err.builder.busyClient": "Mijoz hozir botga yozmoqda. Bir necha soniyadan so‘ng qaytaring.",
  "err.builder.refundGone": "Bu pul qaytarilgan yoki toʻlov oʻzgargan. Sahifani yangilang.",
  "err.builder.refundSum": "Mijoz toʻlaganidan ortiq qaytarib boʻlmaydi. Summani tekshiring.",
  "err.builder.refundNobody":
    "Bu mijozning maʼlumotlari oʻchirilgan, pulni bot orqali qaytarib boʻlmaydi.",
  "err.builder.refundRefused": "Telegram Yulduzlarni qaytarmadi: {why}. Pul sizda qoldi.",
  "err.builder.refundUnknown":
    "Telegram javob bermadi. Yana bosing: bir xil Yulduzlarni u ikki marta qaytarmaydi.",
  "err.builder.channelNotReady": "Avval bu kanalni sozlamalarda ulang.",
  "err.builder.channelNotLive": "Avval botni ishga tushiring, keyin kanallarni yoqing.",
};
