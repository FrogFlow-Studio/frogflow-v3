import type { SectionDict } from "../section";

/** Раздел «settings» — ключи с префиксом `settings.`. */
export const ru = {
  "settings.title": "Оплата и настройки",
  "settings.saved": "Сохранено",
  "settings.name": "Название",
  "settings.order": "Порядок",
  "settings.off": "выкл",
  // магазин
  "settings.shop.title": "Магазин",
  "settings.shop.name": "Название в боте",
  "settings.shop.adminChatId": "Telegram ID для уведомлений о заказах",
  "settings.shop.adminChatIdHint":
    "Через запятую. Можно ID группы. Владелец{owner} получает всегда. Свой ID узнаётся командой /id в боте.",
  "settings.shop.contactLink": "Ссылка «Связаться с продавцом»",
  "settings.shop.loyaltyPercent": "Баллы за покупку, % от суммы заказа",
  "settings.shop.loyaltyHint":
    "Начисляются после выдачи; 1 балл = 1 единица валюты при оплате следующего заказа.",
  "settings.shop.loyaltyMaxRedeem": "Списывать баллами не больше, % суммы заказа",
  "settings.shop.loyaltyMaxRedeemHint":
    "100 — баллами можно оплатить весь заказ. Остаток покупатель платит как обычно; чек и Robokassa сверяют сумму уже после списания.",
  "settings.shop.langTiming": "Язык материалов",
  "settings.shop.langTimingHint":
    "До оформления покупатель может взять «все языки» — позиция стоит ×N по числу языков товара. При выдаче Telegram спрашивает язык кнопкой на каждую позицию, Instagram и WhatsApp получают все языки.",
  "settings.shop.langDuring": "Спрашивать при выдаче",
  "settings.shop.langBefore": "Спрашивать до оформления (с ценой за все языки)",
  "settings.shop.instruction": "Текст инструкции покупателю",
  "settings.shop.deliveryNote": "Приписка к сообщению о выдаче (Instagram, WhatsApp)",
  "settings.shop.deliveryNoteHint":
    "Последний абзац сообщения «заказ выдан» в Direct и WhatsApp, например: «Если не успели скачать файлы, повторная отправка платная». Пусто — «Если письма нет — проверьте папку „Спам“ и напишите сюда, поможем.»",
  "settings.shop.currency": "Валюта магазина",
  "settings.shop.currencyHint": "По умолчанию для новых товаров, реквизитов и витрины.",
  "settings.shop.timezone": "Часовой пояс",
  "settings.shop.timezoneHint": "Даты выдачи, напоминания и выгрузки — в этом поясе.",
  "settings.shop.timezoneDefault": "как у платформы (Алматы)",
  "settings.shop.tagline": "Подзаголовок витрины",
  "settings.shop.taglineHint":
    "Одна строка под названием магазина на витрине; пусто — из «О продавце».",
  "settings.shop.accent": "Цвет витрины",
  "settings.shop.accentHint": "Кнопки и акценты на витрине /s/…; галочка снята — цвет платформы.",
  "settings.shop.webCheckout": "Оформление заказа на сайте",
  "settings.shop.tgLogin": "Вход покупателей через Telegram на витрине",
  "settings.shop.tgLoginHint":
    "Заказы с сайта и из бота сойдутся в одной карточке покупателя. Сначала в @BotFather отправьте /setdomain, выберите бота магазина и укажите адрес витрины (например, www.frogflow.tech). Без этого кнопка Telegram покажет ошибку «Bot domain invalid». Работает вместе с оформлением на сайте.",
  "settings.shop.webCheckoutHint":
    "Покупатель оплачивает цифровые товары прямо на витрине по реквизитам страны и загружает чек; материалы открываются на странице заказа.",
  // способы оплаты
  "settings.pay.title": "Способы оплаты по странам",
  "settings.pay.addCountry": "+ Страна",
  "settings.pay.intro":
    "Покупатель выбирает страну, видит реквизиты и QR, присылает чек. Первая страна в списке — домашняя, по ней считается цена, пока страна покупателя неизвестна.",
  "settings.pay.deleteConfirm": "Удалить способ оплаты?",
  "settings.pay.empty": "Пока ни одной страны — покупатели не смогут оформить заказ.",
  "settings.pay.countryCode": "Код страны",
  "settings.pay.countryPlaceholder": "Казахстан",
  "settings.pay.currency": "Валюта",
  "settings.pay.instructions": "Реквизиты и инструкция",
  "settings.pay.instructionsHint": "Этот текст покупатель увидит после оформления.",
  "settings.pay.qr": "QR-код (картинка)",
  "settings.pay.qrReplace": "Заменить",
  "settings.pay.qrUpload": "Загрузить",
  "settings.pay.qrRemove": "Убрать",
  "settings.pay.active": "Активен",
  "settings.pay.allPrices": "Цены во всех валютах оплаты",
  "settings.pay.allPricesHint":
    "Карточка товара в Telegram, Instagram и WhatsApp покажет цену в каждой валюте оплаты, например «1500 ₸ / 490 ₽». Страну покупатель выбирает при оплате цифрового заказа и видит сумму в её валюте. Нужен модуль «Мультивалютность» и 2–3 разные валюты оплаты, иначе показывается одна цена.",
  // Telegram
  "settings.tg.title": "Telegram-бот",
  "settings.tg.connected": "Бот @{username} подключён, вебхук установлен.",
  "settings.tg.webhookFailed": "Токен принят, но вебхук не установлен: {error}",
  "settings.tg.unknown": "неизвестно",
  "settings.tg.working": "@{username} работает",
  "settings.tg.checkWebhook": "@{username} · проверьте вебхук",
  "settings.tg.tokenDead": "@{username} · токен не действует",
  "settings.tg.tokenDeadHint":
    "Telegram больше не принимает этот токен. Возьмите новый в @BotFather и вставьте выше.",
  "settings.tg.botFallback": "бот",
  "settings.tg.notConnected": "не подключён",
  "settings.tg.step1Before": "В Telegram откройте",
  "settings.tg.step1Middle": ", команда",
  "settings.tg.step1After": ", придумайте имя.",
  "settings.tg.step2Before": "Скопируйте токен вида",
  "settings.tg.step2After": "и вставьте ниже. Всё остальное платформа сделает сама.",
  "settings.tg.tokenNew": "Новый токен, если сменили бота",
  "settings.tg.tokenPlaceholder": "Токен из BotFather",
  "settings.tg.replace": "Заменить",
  "settings.tg.connect": "Подключить",
  "settings.tg.webhookNow": "Вебхук сейчас: {url}.",
  "settings.tg.webhookNone": "не установлен",
  "settings.tg.legacy":
    "Магазин обслуживается старой платформой — вставьте токен ещё раз, чтобы перевести сюда.",
  "settings.tg.reinstall": "Вставьте токен ещё раз, чтобы переустановить.",
  "settings.tg.secondBot.title": "Кнопка перехода на второй бот",
  "settings.tg.secondBot.hint":
    "Добавит кастомную кнопку в нижнее меню этого бота со ссылкой на второй бот (например, подписку) или любой сайт.",
  "settings.tg.secondBot.label": "Название кнопки в меню",
  "settings.tg.secondBot.labelPlaceholder": "📅 Подписка по классам",
  "settings.tg.secondBot.url": "Второй бот или ссылка",
  "settings.tg.secondBot.urlHint": "Например, @aa_teach_sub_bot или https://t.me/...",
  "settings.tg.secondBot.text": "Текст перед переходом",
  "settings.tg.secondBot.textPlaceholder":
    "Учебные материалы по классам и неделям — переходите в нашего бота по кнопке ниже:",
  "settings.tg.checkBot": "Проверить бота",
  "settings.tg.repair": "Починить",
  "settings.tg.checkOk": "Всё в порядке: бот готов принимать сообщения.",
  "settings.tg.skip.not_v2": "Магазин обслуживается старой платформой — проверять нечего.",
  "settings.tg.skip.no_token": "Бот не подключён — сначала вставьте токен.",
  "settings.tg.repairFailed.telegram": "Telegram не принял установку: {reason}",
  "settings.tg.repairFailed.unknown": "Установка не удалась — повторите позже.",
  "settings.tg.check.token.ok": "Токен рабочий: @{username}.",
  "settings.tg.check.token.dead":
    "Токен недействителен: Telegram его не принимает. Вставьте новый токен из BotFather.",
  "settings.tg.check.token.noReply": "Telegram не ответил — повторите проверку позже.",
  "settings.tg.check.webhook.ok": "Вебхук стоит на нашем адресе, в очереди обновлений: {pending}.",
  "settings.tg.check.webhook.none":
    "Вебхук не установлен, бот не получает сообщения. Нажмите «Починить».",
  "settings.tg.check.webhook.foreign":
    "Вебхук смотрит на другой адрес ({host}), сообщения идут не к нам. «Починить» вернёт его на наш адрес.",
  "settings.tg.check.webhook.error":
    "Telegram не смог доставить обновление: {error}. В очереди: {pending}.",
  "settings.tg.check.webhook.noReply": "Telegram не ответил про вебхук — повторите проверку позже.",
  "settings.tg.check.updates.ok": "Нужные типы обновлений включены.",
  "settings.tg.check.updates.missing":
    "Не включены типы обновлений: {list}. «Починить» включит их.",
  "settings.tg.check.updates.needWebhook": "Проверим после того, как вебхук встанет на наш адрес.",
  "settings.tg.check.updates.noReply":
    "Telegram не ответил про типы обновлений — повторите проверку позже.",
  "settings.tg.check.commands.ok": "Меню команд бота установлено.",
  "settings.tg.check.commands.none": "Меню команд не установлено. «Починить» поставит его.",
  "settings.tg.check.commands.stale": "Меню команд устарело. «Починить» обновит его.",
  "settings.tg.check.commands.noReply":
    "Telegram не ответил про меню команд — повторите проверку позже.",
  "settings.tg.check.late": "Не успели проверить за отведённое время — повторите проверку.",
  // Instagram и WhatsApp
  "settings.ch.title": "Instagram и WhatsApp",
  "settings.ch.syncedCount": "Подключено аккаунтов: {n}.",
  "settings.ch.syncedNone":
    "Подключённых аккаунтов пока нет — завершите авторизацию и нажмите «Обновить».",
  "settings.ch.liveOne": "{n} аккаунт подключено",
  "settings.ch.liveMany": "{n} аккаунта подключено",
  "settings.ch.notConnected": "не подключено",
  "settings.ch.intro":
    "Бот отвечает в Direct и WhatsApp, ведёт каталог и заказы и передаёт сложные вопросы вам в «Чат». Нажмите «Подключить», войдите в аккаунт и дайте разрешения — дальше платформа сделает всё сама.",
  "settings.ch.notConfigured":
    "На платформе не настроено подключение мессенджеров — оператор добавит его, и кнопки заработают.",
  "settings.ch.expired": "нужно переподключить",
  "settings.ch.working": "работает",
  "settings.ch.account": "Аккаунт {id}",
  "settings.ch.byOperator": "подключён оператором",
  "settings.dbot.title": "Автоответчик · {channel}",
  "settings.dbot.enabled": "включён",
  "settings.dbot.intro":
    "Как бот ведёт себя в переписке этого канала. Настройки те же, что были в прежней панели.",
  "settings.dbot.scope": "На что отвечать",
  "settings.dbot.scope.purchases": "Только по заказам",
  "settings.dbot.scope.purchasesHint":
    "Бот отвечает, только когда к нему обращаются: «старт», «каталог» или ваше слово-вызов, код материала (#245 или слово из ключевых слов карточки, например #кпп), кнопки, чек к заказу — и пока покупатель с ним переписывается. На обычные сообщения молчит: диалог остаётся непрочитанным, и вы видите в приложении, кому ответить. Исключение — ответы из карточки «Сообщения без вопроса и оплата из других стран»: чтобы бот молчал и на них, включите там «Не отвечать на обычные сообщения».",
  "settings.dbot.scope.all": "На все сообщения",
  "settings.dbot.scope.allHint": "Бот отвечает на любую реплику, вопросы передаёт вам.",
  "settings.dbot.triggers": "Команды, которыми покупатель зовёт бота",
  "settings.dbot.triggersHint":
    "Через запятую. Встроенные «каталог», «корзина», «купить» работают всегда.",
  "settings.dbot.triggersPlaceholder": "заказать, прайс, хочу купить",
  "settings.dbot.script": "Ответ на короткое или непонятное сообщение",
  "settings.dbot.scriptHint": "Этот текст не заменяет поиск товаров, корзину и оформление заказа.",
  "settings.dbot.scriptPlaceholder": "Оставьте пустым, чтобы использовать стандартный ответ.",
  "settings.dbot.features": "Что доступно в переписке",
  "settings.dbot.feature.catalog": "каталог",
  "settings.dbot.feature.search": "поиск по номеру",
  "settings.dbot.feature.cart": "корзина",
  "settings.dbot.feature.checkout": "оформление заказа",
  "settings.dbot.feature.express": "быстрая покупка по автоматизации",
  "settings.dbot.feature.expressHint":
    "«+» или кодовое слово под рилсом сразу оформляют заказ на товар правила: одно сообщение с суммой и кнопками оплаты, без корзины.",
  "settings.dbot.feature.buyButton": "кнопка «Купить» в ответе ИИ-консультанта",
  "settings.dbot.feature.buyButtonHint":
    "Когда покупатель спрашивает о конкретном товаре, консультант отвечает с кнопкой «Купить»: нажатие сразу оформляет заказ и присылает оплату.",
  "settings.dbot.feature.buyButtonPhoto": "фото товара над кнопкой «Купить»",
  "settings.dbot.feature.buyButtonPhotoHint":
    "Первый ответ консультанта о товаре приходит одним сообщением: фото товара, текст и кнопка «Купить». Нет подходящего фото — без фото. По умолчанию выключено.",
  "settings.dbot.feature.buyReminder": "напоминание с кнопкой «Купить»",
  "settings.dbot.feature.buyReminderHint":
    "Получил кнопку «Купить» и молчит 3 часа — бот один раз, днём и в пределах суток после его сообщения, присылает кнопку ещё раз. По умолчанию выключено.",
  "settings.dbot.feature.proofLock": "после чека скрывать каталог и корзину",
  "settings.dbot.feature.proofLockHint":
    "Покупатель прислал чек — пока вы не подтвердите или не отклоните заказ (не дольше 7 дней после заказа), бот здесь не открывает каталог, корзину и оформление, а даёт ссылки на Telegram-бот и сайт магазина, если они есть. По умолчанию выключено.",
  "settings.dbot.ignoreExcluded": "Не отвечать номерам из списка исключений (раздел «Рассылки»)",
  "settings.dbot.notifyTemplate": "Шаблон для сообщений вне 24-часового окна",
  "settings.dbot.sellerPause": "Пауза бота после вашего ответа руками",
  "settings.dbot.sellerPauseHint":
    "Вы ответили покупателю сами из приложения Instagram или WhatsApp — бот в этом диалоге молчит это время. Команды «меню», «корзина» и нажатия кнопок работают всегда. Чек на шаге оплаты бот принимает и в паузе.",
  "settings.dbot.introConsultant":
    "Покупателям в этом канале отвечает ИИ-консультант. Включатель, «На что отвечать», команды и магазин в переписке на него не действуют: его включатель и пауза после ответа менеджера (в часах) — на странице консультанта.",
  "settings.dbot.sellerPauseHintConsultant":
    "Вы ответили покупателю сами из приложения Instagram или WhatsApp — бот в этом диалоге молчит это время. У консультанта есть и своя пауза в часах; пока идёт любая из двух, он молчит.",
  "settings.dbot.openConsultant": "Открыть страницу консультанта",
  "settings.dbot.sellerPause.15": "15 минут",
  "settings.dbot.sellerPause.30": "30 минут",
  "settings.dbot.sellerPause.60": "1 час",
  "settings.dbot.sellerPause.day": "До конца дня",
  "settings.dbot.notifyTemplateHint":
    "Имя одобренного Meta шаблона с одним параметром {{1}} и язык через двоеточие. Без него бот попробует служебную отправку без шаблона.",
  "settings.notify.title": "Уведомления",
  "settings.notify.intro":
    "Что и куда вам приходит. Telegram — всем получателям из «Telegram ID для уведомлений»; почта — на адрес ниже.",
  "settings.notify.col.event": "Событие",
  "settings.notify.col.email": "Почта",
  "settings.notify.kind.new_order": "Новый заказ и чек",
  "settings.notify.kind.delivery_failure": "Сбой выдачи материалов",
  "settings.notify.kind.complaint": "Жалоба на оплату",
  "settings.notify.kind.question": "Вопрос покупателя, заявка консультанта",
  "settings.notify.kind.native_cart": "Корзина из каталога WhatsApp",
  "settings.notify.kind.account": "Отключился Instagram или WhatsApp",
  "settings.notify.kind.fulfillment": "Завтра выдача или доставка",
  "settings.notify.kind.system": "Остальное (сервисные)",
  "settings.notify.urgent": "срочное — приходит и в тихие часы, всегда в Telegram",
  "settings.notify.col.emailOff": "почта платформы не настроена",
  "settings.notify.email": "Почта для уведомлений",
  "settings.notify.emailHint": "Письма уходят с адреса платформы.",
  "settings.notify.noMail": "Отправка почты на платформе не настроена — только Telegram.",
  "settings.notify.quiet": "Тихие часы",
  "settings.notify.quietHint": "Несрочное копится и приходит утренним дайджестом. Пояс: {tz}.",
  "settings.notify.digest": "Утренний дайджест",
  "settings.notify.digestHint":
    "Сводка за сутки: заказы, ожидающие подтверждения, недоставленное и всё отложенное за ночь.",
  "settings.notify.digestAt": "присылать в",
  "settings.notify.check": "Проверить уведомления",
  "settings.notify.checking": "Отправляем…",
  "settings.notify.checkHint":
    "Отправит тестовое сообщение каждому получателю по каждому включённому каналу и покажет, дошло ли. Это настоящие сообщения: проверьте телефон.",
  "settings.notify.check.ok": "дошло",
  "settings.notify.check.blocked": "получатель заблокировал бота",
  "settings.notify.check.deactivated": "аккаунт Telegram удалён",
  "settings.notify.check.chat_not_found":
    "неверный чат: получатель не писал боту /start или id указан с ошибкой",
  "settings.notify.check.is_bot": "это id другого бота, а не человека",
  "settings.notify.check.no_rights": "у бота нет права писать в этот чат",
  "settings.notify.check.unauthorized": "токен бота недействителен",
  "settings.notify.check.rate_limit": "Telegram просит подождать — повторите позже",
  "settings.notify.check.no_answer":
    "Telegram не ответил: сообщение могло дойти, проверьте телефон",
  "settings.notify.check.other": "не дошло",
  "settings.notify.check.no_recipients":
    "получателей нет: укажите Telegram ID в настройках магазина",
  "settings.notify.check.no_bot": "бот Telegram не подключён",
  "settings.notify.check.mail_off": "почта платформы не настроена — письма не уходят",
  "settings.notify.check.mail_no_address": "адрес почты не указан",
  "settings.notify.check.mail_failed": "письмо не ушло",
  "settings.notify.check.push_none": "нет устройств с включённым push или не дошло",
  "settings.notify.check.pushOk": "устройств: {n}",
  "settings.notify.check.chTelegram": "Telegram",
  "settings.notify.check.chEmail": "Почта",
  "settings.notify.check.chPush": "Push в админку",
  "settings.dbot.nativeCatalogHint":
    "Корзина из каталога Meta: чтобы бот оформил такой заказ сам, укажите в каталоге Meta артикулом (Content ID) id товара, его номер или точное название из админки.",
  "settings.ib.title": "Быстрые вопросы в Instagram",
  "settings.ib.enabled": "включены",
  "settings.ib.intro":
    "Подсказки, которые покупатель видит, когда впервые пишет вам в Direct. Нажатие открывает каталог, заказы, оплату или просьбу описать вопрос. Тексты можно менять, до 80 знаков.",
  "settings.ib.kind.catalog": "Каталог",
  "settings.ib.kind.orders": "Мои заказы",
  "settings.ib.kind.pay": "Как оплатить",
  "settings.ib.kind.contact": "Связаться с продавцом",
  "settings.ib.needsShop":
    "Подсказки ведут в магазин в Direct: они появятся, когда включён автоответчик Instagram, а «Каталог» и «Как оплатить» — когда эти части магазина включены.",
  "settings.ib.notApplied":
    "Сохранено, но Instagram пока не принял подсказки — попробуем снова автоматически.",
  "settings.ch.connectInstagram": "Подключить Instagram",
  "settings.ch.connectWhatsapp": "Подключить WhatsApp",
  "settings.ch.refresh": "Обновить список",
  "settings.ch.disconnect": "Отключить",
  "settings.ch.disconnectConfirm":
    "Отключить {name}? Бот перестанет отвечать и писать в этом аккаунте, он будет отключён и в Zernio. Переписка, заказы и покупатели останутся. Чтобы вернуть аккаунт, подключите его заново.",
  "settings.ch.disconnected": "Аккаунт отключён.",
  "settings.ch.updatedAt": "Обновлено {date}",
  // физические товары
  "settings.ful.title": "Физические товары: получение и оплата",
  "settings.ful.pickup": "Самовывоз",
  "settings.ful.delivery": "Доставка",
  "settings.ful.paymentMode": "Оплата физических заказов",
  "settings.ful.full": "Полная предоплата по чеку",
  "settings.ful.deposit": "Задаток по чеку, остаток при получении",
  "settings.ful.onReceipt": "Оплата при получении, без чека",
  "settings.ful.depositPercent": "Задаток, % от суммы",
  "settings.ful.slots": "Слоты времени получения",
  "settings.ful.slotsHint":
    "По строке: «10:00–12:00». Покупатель выберет время после даты. Пусто — только дата.",
  "settings.ful.closedWeekdays": "Нерабочие дни недели",
  "settings.ful.wd1": "Пн",
  "settings.ful.wd2": "Вт",
  "settings.ful.wd3": "Ср",
  "settings.ful.wd4": "Чт",
  "settings.ful.wd5": "Пт",
  "settings.ful.wd6": "Сб",
  "settings.ful.wd7": "Вс",
  "settings.ful.closedDates": "Нерабочие даты",
  "settings.ful.closedDatesHint":
    "По строке: «31.12.2026» или отрезок «30.12.2026–03.01.2027». В эти дни покупатель не выберет получение, а срок изготовления считается только по рабочим дням. Пусто — выдача каждый день.",
  "settings.ful.closedAll": "Нельзя отметить все семь дней нерабочими.",
  "settings.ful.closedTooMany":
    "Нерабочих дат не больше {max}: удалите прошедшие или объедините в отрезки.",
  "settings.ful.dayLimit": "Заказов на день",
  "settings.ful.slotLimit": "Заказов на слот",
  "settings.ful.limitHint":
    "Пусто — без лимита. Считаются заказы с датой выдачи, кроме отклонённых, отменённых и возвращённых. Неоплаченный заказ покупателя без чека держит место сутки (заказ, внесённый продавцом, и частично оплаченный — без срока). Занятые дата или слот покупателю не предлагаются; если последнее место заняли одновременно, второй заказ не создаётся. Заказы, которые продавец вносит сам, лимитом не ограничены; лимит на слот работает, когда слоты заданы.",
  "settings.ful.slotLimitNoSlots":
    "Лимит на слот задан, а слотов нет — он не действует. Добавьте слоты времени выше.",
  // зоны доставки
  "settings.zones.title": "Зоны доставки",
  "settings.zones.add": "+ Зона",
  "settings.zones.intro":
    "Покупатель выбирает зону при доставке, её цена добавляется к заказу. Без зон бот просто спросит адрес.",
  "settings.zones.empty": "Зон пока нет.",
  "settings.zones.deleteConfirm": "Удалить зону?",
  "settings.zones.namePlaceholder": "Алмалинский район",
  "settings.zones.price": "Цена",
  "settings.zones.active": "Активна",
  // юридические страницы
  "settings.legal.title": "Юридические страницы",
  "settings.legal.intro":
    "Показываются в боте (кнопка «Информация») и на витрине{path}. Пустой текст — страница скрыта.",
  "settings.legal.offer": "Публичная оферта",
  "settings.legal.privacy": "Политика конфиденциальности",
  "settings.legal.requisites": "Реквизиты продавца",
  "settings.legal.templateSchool": "Вставить шаблон для онлайн-школы (РФ)",
  "settings.legal.templateReplace": "Заменить текущий текст шаблоном?",
  "settings.legal.templateHint":
    "Шаблон — отправная точка: заполните данные в [квадратных скобках] и покажите текст своему юристу перед публикацией. Когда оферта или политика опубликованы, покупатель на сайте ставит галочку согласия, а в боте видит строку об акцепте при оплате.",
  "settings.legal.about": "О продавце",
  // Robokassa
  "settings.crm.title": "CRM и Google Таблицы",
  "settings.crm.intro":
    "События заказов уходят POST-запросом JSON на ваш адрес: входящий вебхук amoCRM или Битрикс24, веб-приложение Google Apps Script, Make, Zapier. Если сервер не ответил за 10 секунд или ответил ошибкой 5xx, событие само не повторяется: оно могло дойти. Смотрите «Журнал доставки» ниже и повторяйте кнопкой — событие уйдёт с тем же event_id, и CRM сможет отбросить дубль.",
  "settings.crm.url": "Адрес вебхука",
  "settings.crm.urlHint": "Только https. Пусто — интеграция выключена.",
  "settings.crm.secret": "Секрет для подписи",
  "settings.crm.secretHint":
    "Необязательно. Подпись — заголовок X-FrogFlow-Signature: sha256=HMAC тела.",
  "settings.crm.secretSet": "Секрет задан; введите новый, чтобы заменить.",
  "settings.crm.events": "Какие события отправлять",
  "settings.push.title": "Push на этом устройстве",
  "settings.push.intro":
    "Уведомления о заказах приходят прямо на телефон или компьютер. На телефоне сначала добавьте админку на главный экран («Поделиться → На экран „Домой“» или «Установить приложение»), затем включите push.",
  "settings.push.enable": "Включить push",
  "settings.push.disable": "Выключить",
  "settings.push.on": "Push включён на этом устройстве",
  "settings.push.denied": "Уведомления запрещены в браузере — разрешите их в настройках сайта.",
  "settings.push.unsupported":
    "Этот браузер не поддерживает push. На iPhone — сначала добавьте админку на экран «Домой».",
  "settings.api.title": "API для разработчиков",
  "settings.api.intro":
    "Ключ даёт доступ к заказам и товарам магазина из вашей учётной системы. Храните его как пароль: у кого ключ, тот видит заказы с контактами покупателей.",
  "settings.api.none": "Ключа ещё нет.",
  "settings.api.active": "Ключ действует: …{last4}, создан {date}.",
  "settings.api.copyNow": "Скопируйте ключ сейчас — больше его не покажем:",
  "settings.api.create": "Создать ключ",
  "settings.api.rotate": "Выпустить новый ключ",
  "settings.api.revoke": "Отозвать ключ",
  "settings.api.rotateConfirm": "Прежний ключ перестанет работать сразу. Выпустить новый?",
  "settings.api.revokeConfirm": "Отозвать ключ? Интеграции с ним перестанут работать.",
  "settings.api.webhooks":
    "События заказов приходят вебхуком — модуль «Интеграция с CRM и Таблицами»; полный список событий — в его карточке.",
  "settings.crm.event.placed": "заказ создан",
  "settings.crm.event.proof": "пришёл чек",
  "settings.crm.event.delivered": "заказ выдан",
  "settings.crm.event.delivery_failed": "сбой выдачи",
  "settings.crm.event.rejected": "заказ отклонён",
  "settings.crm.event.status": "смена статуса",
  "settings.crm.event.payment": "оплата получена",
  "settings.crm.event.refund": "возврат",
  "settings.crm.event.courier": "передан курьеру",
  "settings.crm.test": "Проверить вебхук",
  "settings.crm.testOk": "Адрес принял проверочное событие ping (ответ {status}).",
  "settings.crm.testFail": "Адрес не принял: {error}",
  "settings.stars.title": "Telegram Stars",
  "settings.stars.intro":
    "Покупатель платит звёздами Telegram в один тап, без карт и реквизитов. Звёзды приходят на баланс бота; вывести их можно через Fragment.",
  "settings.stars.rate": "Сколько стоит 1 ⭐, {currency}",
  "settings.stars.rateHint":
    "Сумма заказа делится на курс и округляется вверх. Пусто — кнопка оплаты звёздами не показывается.",
  "settings.rk.title": "Robokassa: оплата картой",
  "settings.crypto.title": "Криптовалюта: NOWPayments",
  "settings.crypto.intro":
    "Счёт-инвойс в криптовалюте из бота; заказ подтверждается сам после подтверждения сети. В кабинете NOWPayments укажите адрес IPN:",
  "settings.crypto.enabled": "Принимать оплату криптовалютой",
  "settings.crypto.apiKey": "Ключ API",
  "settings.crypto.ipnSecret": "Секрет IPN",
  "settings.prodamus.title": "Карта РФ и СБП: Продамус",
  "settings.prodamus.intro":
    "Для продавца из России (самозанятый, ИП, ООО) со своим аккаунтом Продамуса. В кабинете Продамуса скопируйте адрес платёжной формы и секретный ключ, а адрес для уведомлений об оплате укажите этот:",
  "settings.prodamus.enabled": "Принимать оплату картой РФ и через СБП",
  "settings.prodamus.formUrl": "Адрес платёжной формы (…payform.ru или …proeducation.kz)",
  "settings.prodamus.secretKey": "Секретный ключ",
  "settings.prodamus.currency": "Валюта кассы",
  "settings.prodamus.rate":
    "Курс: сколько тенге за 1 единицу валюты кассы (у кассы в тенге — за 1 ₽)",
  "settings.prodamus.currencyHint":
    "Заказ в валюте кассы оплачивается как есть. Если цены в тенге, а касса в рублях, укажите курс: сумма в тенге делится на него и округляется вверх до целого рубля, покупатель видит сумму в рублях. Без курса у заказов в тенге кнопки Продамуса нет. Курс не обновляется сам — меняйте его здесь. Форма с адресом на .kz считает только в тенге: для неё валюта кассы всегда тенге. Если у неё задан курс (сколько тенге за 1 ₽), заказ в рублях (страна оплаты Россия) выставляется в тенге по нему, вверх до тенге, а банк покупателя списывает рубли по курсу Продамуса. Ставьте курс Продамуса, а не биржевой, иначе с карты спишется больше рублёвой цены. Цена в рублях у товара без своей «Цены для России» считается по этому же курсу (цена в тенге делится на курс), а не по биржевому — сколько ₽ видит покупатель, столько ₸ и спишет форма.",
  "settings.prodamus.payHint": "Своя инструкция по оплате (необязательно)",
  "settings.prodamus.payHintPlaceholder":
    "Например: 1) Укажите номер телефона 2) Нажмите «Оплатить» 3) Выберите СБП или карту РФ",
  "settings.prodamus.payHintHelp":
    "Если заполнено, бот в Telegram и Instagram пишет этот текст под суммой в сообщении «Заказ оформлен» вместо нашей подсказки. Текст уходит как есть, на всех языках одинаково. Оплата Продамусом подтверждается сама, чек присылать не обязательно.",
  "settings.prodamus.ruOnly": "Кнопка «Картой РФ» только покупателям из России",
  "settings.prodamus.ruOnlyHelp":
    "Покупатели других стран (например, Казахстана) её не видят и платят своим способом. Если страна в заказе не выбрана, кнопка остаётся.",
  "settings.prodamus.ruNoManual":
    "Покупателям из России только «Картой РФ», без перевода по реквизитам",
  "settings.prodamus.ruNoManualHelp":
    "У заказов со страной оплаты «Россия» кнопки ручного перевода нет — только оплата формой Продамуса. Если форма не настроена или не принимает валюту заказа, перевод по реквизитам остаётся.",
  "settings.prodamus.itemName": "Название материала в форме оплаты",
  "settings.prodamus.itemNameHelp":
    "Вместо «Заказ №N» форма покажет «573 Новогодний фотостенд Заказ №N»: только буквы, цифры и пробелы. После включения откройте одну ссылку на оплату: если форма пишет «Ошибка подписи», выключите галочку.",
  "settings.stripe.title": "Иностранная карта: Stripe",
  "settings.stripe.intro":
    "В кабинете Stripe (Developers → Webhooks) добавьте вебхук с событиями checkout.session.completed и checkout.session.async_payment_succeeded на адрес:",
  "settings.stripe.enabled": "Принимать оплату иностранной картой и PayPal",
  "settings.stripe.secretKey": "Секретный ключ (sk_…)",
  "settings.stripe.webhookSecret": "Секрет вебхука (whsec_…)",
  "settings.kaspi.title": "Kaspi: ApiPay",
  "settings.kaspi.intro":
    "Кнопка «Оплатить в Kaspi» в боте, Instagram и WhatsApp: покупатель платит в приложении Kaspi, деньги идут на ваш Kaspi Pay, заказ подтверждается и выдаётся сам. Нужна ваша организация в ApiPay с подключённым кассиром. В кабинете ApiPay (Настройки → API-ключи) укажите адрес вебхука:",
  "settings.kaspi.enabled": "Принимать оплату через Kaspi",
  "settings.kaspi.apiKey": "Ключ API (X-API-Key)",
  "settings.kaspi.webhookSecret": "Секрет вебхука",
  "settings.kaspi.testMode":
    "Тестовый режим (песочница ApiPay: ссылки ненастоящие, тестовые оплаты засчитываются)",
  "settings.rk.introResult": "В личном кабинете Robokassa укажите Result URL",
  "settings.rk.introSuccess": ", Success URL",
  "settings.rk.introFail": ", Fail URL",
  "settings.rk.introTail": ", метод POST, алгоритм MD5.",
  "settings.rk.enable": "Включить оплату картой",
  "settings.rk.test": "Тестовый режим",
  "settings.rk.pass1": "Пароль #1 (боевой)",
  "settings.rk.pass2": "Пароль #2 (боевой)",
  "settings.rk.pass1Test": "Тестовый пароль #1",
  "settings.rk.region": "Страна кассы",
  "settings.rk.regionKz": "Казахстан (robokassa.kz, тенге)",
  "settings.rk.regionRu": "Россия (robokassa.ru, рубли)",
  "settings.rk.regionHint":
    "Касса списывает в своей валюте: оплата картой показывается только для заказов в тенге (Казахстан) или в рублях (Россия).",
  "settings.rk.receipt": "Передавать чек 54-ФЗ (онлайн-касса Robokassa)",
  "settings.rk.sno": "Система налогообложения",
  "settings.rk.snoAccount": "Как в личном кабинете",
  "settings.rk.tax": "НДС",
  "settings.rk.receiptHint":
    "В чек уходят позиции заказа и доставка; скидка раскладывается по позициям, сумма чека равна сумме оплаты. Курс и цифровой товар — услуга, физический — товар.",
  "settings.rk.pass2Test": "Тестовый пароль #2",
  // умный поиск
  "settings.ss.title": "Умный поиск по каталогу",
  "settings.ss.intro":
    "Текстовый поиск в боте, в Instagram и WhatsApp и на витрине сначала подбирает товары по смыслу через языковую модель — например, «что-то на день рождения пятилетке». Если поиск выключен, баланс пуст, дневной лимит исчерпан или вызов не удался, остаётся обычный поиск по словам. Каждый вызов стоит денег и учитывается ниже; лимит — 200 вызовов в день на бота и не чаще раза в 45 секунд у одного покупателя.",
  "settings.ss.noKey":
    "На платформе не задан ключ Anthropic — поиск не заработает, пока оператор его не добавит.",
  "settings.ss.enable": "Включить умный поиск",
  "settings.ss.on": "Включён",
  "settings.ss.off": "Выключен",
  "settings.ss.todayCalls": "Сегодня вызовов",
  "settings.ss.todaySpend": "Расход сегодня",
  "settings.ss.totalSpend": "Расход всего",
  "settings.ss.spendFor": "${usd} за {n} вызовов",
  "settings.ss.lastError": "Последняя ошибка: {error}",
  // распознавание чеков
  "settings.ocr.title": "Распознавание чеков",
  "settings.weekly.title": "Недельный отчёт",
  "settings.weekly.intro":
    "По понедельникам в 9:00 бот магазина присылает итоги прошлой недели: выручку, скорость оплаты и выдачи, вернувшихся покупателей, одну строку «что изменилось», воронку покупателя, лучший канал и топ товаров. Отчёт приходит на языке админки.",
  "settings.weekly.on": "Включён",
  "settings.weekly.off": "Выключен",
  "settings.weekly.noSales":
    "Пока у вас нет включённых товаров, отчёт не отправляется: в нём были бы одни нули.",
  "settings.autoV3.title": "Новые автосообщения",
  "settings.autoV3.intro":
    "Просьба об оценке через несколько дней после выдачи заказа, напоминание «акция кончается завтра» и напоминание о корзине в Instagram и WhatsApp. Работают только у тех покупателей, кому магазин может писать, и учитываются в потолке «одно маркетинговое сообщение в сутки». Раз в час также дошлёт «Товар появился» тем, кто в листе ожидания и кому сообщение не ушло сразу (не хватило времени или за сутки уже было маркетинговое сообщение). Пока выключено, покупателям это не отправляется. Каждая функция дополнительно зависит от своего модуля.",
  "settings.autoV3.on": "Включены",
  "settings.autoV3.off": "Выключены",
  "settings.svcNotice.title": "Служебные уведомления из Instagram и WhatsApp",
  "settings.svcNotice.intro":
    "Эти сообщения бот присылает вам в Telegram. Выключите те, которые мешают: покупателям это ничего не меняет, бот работает как раньше. Заказы, чеки, жалобы и вопросы покупателей сюда не входят, они настраиваются в «Уведомлениях». Последний переключатель — не уведомление: он решает, отвечает ли бот покупателю на присланный номер.",
  "settings.svcNotice.photo": "Покупатель прислал фото, а заказа, который ждёт оплаты, нет",
  "settings.svcNotice.pause": "Бот на паузе в диалоге: вы ответили покупателю сами",
  "settings.svcNotice.phone": "Покупатель прислал номер телефона в переписке",
  "settings.svcNotice.phoneReply":
    "Бот отвечает на номер «Записал ваш номер» (переписка станет прочитанной, и номер легко пропустить)",
  "settings.print3d.title": "Студия 3D-печати: таблица заказов",
  "settings.print3d.intro":
    "Вносите заказы в Google Таблицу. Вопросы клиентов бот пересылает в рабочую группу. Ответьте на сообщение в группе, чтобы бот передал ответ клиенту.",
  "settings.print3d.sheet": "Ссылка на Google Таблицу",
  "settings.print3d.sheetHint":
    "Доступ «Все, у кого есть ссылка», читатель. Колонки: Номер, Имя, Телефон, Заказ, Срок, Сумма, Фото, Статус; обязательны Номер и Заказ. Фото — ссылка Google Диска с открытым доступом.",
  "settings.print3d.badLink": "Нужна ссылка вида https://docs.google.com/spreadsheets/…",
  "settings.print3d.auto": "Подтверждать заказы автоматически по телефону",
  "settings.print3d.autoHint":
    "Бот проверяет таблицу раз в минуту. Клиент один раз делится своим номером в Telegram. Укажите рабочую группу и добавляйте фото ссылкой. При включении бот обработает и уже заполненные строки без отметки об отправке.",
  "settings.print3d.ready": "Писать клиенту «заказ готов»",
  "settings.print3d.readyHint":
    "Когда в колонке «Статус» появится «готово», бот один раз напишет клиенту, если тот уже писал боту.",
  "settings.print3d.group": "ID рабочей группы в Telegram",
  "settings.print3d.groupHint":
    "Добавьте бота в рабочую группу и введите её ID. ID группы начинается с минуса, например -1001234567890.",
  "settings.print3d.search": "Раздел или настройка…",
  "settings.print3d.overview.title": "Заказы студии",
  "settings.print3d.overview.hint":
    "Записывайте заказы в Google Таблицу. Карточки с фото и вопросы клиентов приходят в рабочую группу Telegram.",
  "settings.print3d.overview.set": "Настроено",
  "settings.print3d.overview.unset": "Не настроено",
  "settings.print3d.overview.openSheet": "Открыть таблицу заказов",
  "settings.print3d.overview.openBot": "Открыть бота",
  "settings.payRemind.title": "Напоминание об оплате",
  "settings.payRemind.intro":
    "Если заказ из бота, Instagram или WhatsApp не оплачен, бот один раз напомнит покупателю сумму и реквизиты. В Instagram и WhatsApp — только если покупатель писал магазину в последние сутки.",
  "settings.payRemind.off": "Не напоминать",
  "settings.payRemindHold.label": "Не напоминать по спорным заказам",
  "settings.payRemindHold.hint":
    "Если у покупателя открыто обращение (спрашивал о другом товаре, прислал чек вам напрямую) или после этого заказа он оформил другой, бот не напоминает об оплате. Вам приходит сообщение: отмените заказ или подтвердите оплату.",
  "settings.payRemind.after": "Через {n} ч после оформления",
  "settings.chatExpire.label": "Отменять неоплаченные заказы из чата",
  "settings.chatExpire.off": "Не отменять",
  "settings.chatExpire.after": "Через {n} ч после оформления",
  "settings.chatExpire.hint":
    "Заказ из бота, Instagram или WhatsApp без чека и без оплаты отменяется через выбранное время, товар возвращается на склад, баллы и промокод — покупателю. Покупателю сообщение не приходит. Заказы, оформленные до включения, не отменяются. По умолчанию выключено.",
  "settings.emailAsk.title": "Почта после оплаты (Instagram)",
  "settings.emailAsk.intro":
    "Материалы всегда приходят в переписку. Включено — после чека бот спрашивает почту и шлёт туда копию. Выключено — не спрашивает; если покупатель сам попросит «на почту», бот спросит адрес и отправит письмо.",
  "settings.emailAsk.label": "Спрашивать почту после чека",
  "settings.emailOptional.label": "Почта по желанию",
  "settings.emailOptional.hint":
    "На вопрос о почте покупатель отвечает «вацап», «сюда», «в инстаграм», «не надо» — бот один раз пишет, что файлы придут в переписку после проверки чека, и больше почту не спрашивает. Если адрес всё же напишут, он сохранится.",
  "settings.receiptText.title": "Чек текстом",
  "settings.receiptText.intro":
    "Kaspi иногда не даёт сделать скриншот, и покупатель вставляет текст чека: «Оплата совершена 800 ₸ … № чека QR…» или уведомление банка «Покупка: 1 700 ₸, ИП …». Включено — бот принимает такой текст как чек (что это чек, а не рассказ «я оплатила», решает ИИ): отвечает «Принял чек, передаю на проверку», а заказ приходит вам на подтверждение с текстом чека, как с фото. Автопроверка текст не читает: поступление денег проверьте сами.",
  "settings.receiptText.label": "Принимать чек текстом",
  "settings.payChat.title": "Оплата и чеки в переписке",
  "settings.payChat.intro":
    "Instagram и WhatsApp. Что написал покупатель («не проходит», «скриншот не загружается»), понимает ИИ, а не список слов. Сообщение всегда остаётся в «Чате». Тексты ответов меняются в «Настройки → Текст бота → Instagram».",
  "settings.payChat.failedLabel": "Не принимать чек, если покупатель пишет, что платёж не прошёл",
  "settings.payChat.failedHint":
    "Фото с подписью «Не проходит» или фото и следом «Не проходит» — не чек. Бот отвечает «Похоже, платёж не прошёл. Попробуйте ещё раз или напишите, какой у вас банк», заказ остаётся «ждёт оплату», вопрос приходит вам. Если чек уже успел записаться (не раньше 15 минут назад), он снимается, и вам приходит уведомление. Если потом покупатель спрашивает, как оплатить, или называет свой банк, бот ещё раз присылает шаг оплаты (реквизиты или ссылку) — не чаще раза в полчаса.",
  "settings.payChat.offerLabel": "Предлагать чек текстом, если скриншот не отправляется",
  "settings.payChat.offerHint":
    "Покупатель пишет «скриншот не загружается», «можно чек на ватсап?» — бот один раз на заказ предлагает скопировать сюда текст чека с номером операции и суммой. Работает, когда включено «Принимать чек текстом». Следующие такие сообщения приходят вам.",
  "settings.payChat.numberLabel": "Номер товара сразу после заказа — сначала про заказ",
  "settings.payChat.numberHint":
    "В первые 30 минут после неоплаченного заказа покупатель пишет «3» — бот не открывает товар 003, а отвечает: «Заказ #N ждёт оплату. Отменить заказ: напишите «Отмена». Нужен другой товар — пришлите его номер ещё раз». Один раз на заказ.",
  "settings.payChat.resendLabel": "Спрашивать перед повторной отправкой заказа старше 14 дней",
  "settings.payChat.resendHint":
    "Покупатель прислал почту или просит прислать материалы, а его последнему заказу больше 14 дней. Бот спрашивает «Ваш последний заказ — №N от 10.09 (…). Отправить его ещё раз? Ответьте «да»» и отправляет только после «да». Другой ответ приходит вам.",
  "settings.triage.title": "Сообщения без вопроса и оплата из других стран",
  "settings.triage.intro":
    "Что за сообщение пришло в Direct или WhatsApp, понимает ИИ, а не список слов. Сообщение всегда остаётся в «Чате». Разбор тратит ИИ-баланс магазина (доли цента на сообщение); баланс кончился — сообщения идут прежним путём, к вам.",
  "settings.triage.keepUnreadLabel": "Не отвечать на обычные сообщения",
  "settings.triage.keepUnreadHint":
    "Бот не отвечает на сообщения не по заказу: вопросы об оплате из других стран, «как получить?», «несколько материалов одним чеком?», название материала, которого нет в боте. Вопрос приходит вам обращением, а диалог в Instagram остаётся непрочитанным — любой ответ бота пометил бы его прочитанным. Кнопки, коды материалов, заказ и чек бот ведёт как раньше. Переключатели ниже при этом не действуют.",
  "settings.triage.chatterLabel": "Не открывать обращение на «спасибо», эмодзи и «+»",
  "settings.triage.chatterHint":
    "«Благодарю! 🌹», «Браво!», «🔥», «+», «Я подписана» без вопроса и просьбы — бот молчит, обращение не открывается. После выданного заказа на «спасибо» бот, как и раньше, один раз отвечает текстом «Ответ на «спасибо»». «Спасибо, а когда придёт?» — это вопрос, он уходит вам.",
  "settings.triage.foreignLabel": "Отвечать про оплату из других стран",
  "settings.triage.foreignHint":
    "Покупатель спрашивает, как оплатить из страны, для которой у вас нет способа оплаты («В бел. руб можно?», «я из Узбекистана, как оплатить?»). Бот раз в сутки отвечает, что оплату оттуда подключают и вы напишете, а вопрос приходит вам обращением. Текст — «Настройки → Текст бота → Instagram → Оплата из другой страны». Россия сюда не входит: у неё своя оплата.",
  "settings.triage.kaspiForeign":
    "Покупатель из такой страны выбрал перевод Kaspi и пишет «Не получится» — бот один раз на заказ отвечает, что Kaspi принимает только карты Казахстана и оплату из его страны подключают, банк не спрашивает. Текст — «Текст бота → Instagram → Kaspi из другой страны».",
  "settings.triage.howToBuyLabel": "Отвечать на «как получить?» после кнопки «Купить»",
  "settings.triage.howToBuyHint":
    "Покупатель получил сообщение с кнопкой «Купить» и спрашивает «Как можно получить?», «как заказать?», а заказа ещё нет. Бот отвечает «Чтобы получить материал, нажмите «Купить» под сообщением: я оформлю заказ и пришлю способы оплаты» и присылает кнопку ещё раз, не чаще раза в 30 минут. Пока заказ ждёт оплату, бот так не отвечает. Текст — «Текст бота → Instagram → Как получить материал».",
  "settings.triage.severalLabel": "Отвечать на «несколько материалов одним чеком?»",
  "settings.triage.severalHint":
    "Покупатель спрашивает, можно ли купить или оплатить несколько материалов одним заказом или одним чеком («Можно вот эти 2 материала одним чеком?»). Бот раз в сутки отвечает, что вопрос у вас и вы напишете, а вопрос приходит вам обращением. Текст — «Текст бота → Instagram → Несколько материалов одним чеком».",
  "settings.triage.requestLabel": "Отвечать на название материала, которого нет в боте",
  "settings.triage.requestHint":
    "Покупатель пишет название материала, а правила или товара с таким названием нет («Классный уголок», «Материал для доски»). Что это просьба о материале, понимает ИИ. Бот раз в сутки отвечает, что вопрос у вас, и присылает кнопку «Каталог»; вопрос приходит вам обращением, повторы — в то же обращение без ответа. Текст — «Текст бота → Instagram → Материал, которого нет в боте».",
  "settings.triage.foreignOrder":
    "Если покупатель уже сказал, что он из такой страны, и нажал «Купить», бот оформляет заказ, но не показывает Kaspi и карту РФ: пишет номер заказа и что вы напишете, как оплатить, а вопрос приходит вам обращением. Текст — «Текст бота → Instagram → Заказ из страны без оплаты».",
  "settings.ocr.intro":
    "Чек, присланный в бот, читает ИИ: сумма, валюта, дата, номер операции, получатель. Бот сверяет его с заказом, реквизитами и прошлыми чеками и пишет вам в уведомлении и в карточке заказа: «совпал», «подозрительный» с причинами (следы правки, «в обработке», чек раньше заказа) или «повтор». Скрин без оплаты или с ошибкой платежа бот просит прислать заново. Банк чек не подтверждает — поступление денег смотрите у себя в банке. Стоимость — около $1 за 1000 чеков с ИИ-баланса.",
  "settings.ocr.noKey":
    "На платформе не задан ключ ИИ — чеки идут на ручную проверку, пока оператор его не добавит.",
  "settings.ocr.auto": "Автопроверка чеков",
  "settings.ocr.on": "Автопроверка включена",
  "settings.ocr.off": "Выключена — проверяете сами",
  "settings.ocr.deliver": "Выдавать заказ сразу, если чек совпал",
  "settings.ocr.deliverOn": "Совпавший чек выдаёт заказ сам, без вашей кнопки",
  "settings.ocr.deliverOff": "Выключено — вы подтверждаете кнопкой, бот только подсказывает",
  "settings.watermark.title": "Защита PDF от перепродажи",
  "settings.watermark.intro":
    "На каждой странице выдаваемого PDF пишется, кто купил: имя латиницей, @логин или почта и номер заказа. Оригинал в каталоге не меняется.",
  "settings.watermark.switch": "Водяной знак на PDF",
  "settings.watermark.on": "Включён",
  "settings.watermark.off": "Выключен",
  "settings.courseInBot.title": "Курс в боте",
  "settings.courseInBot.intro":
    "Ученица проходит курс прямо в чате с ботом: после оплаты приходит «Курс открыт ✅» с кнопкой «▶️ Начать урок 1», а под каждым уроком — «Следующий урок →», если он уже открыт. Ссылка на страницу курса остаётся кнопкой «Открыть на сайте».",
  "settings.courseInBot.switch": "Проходить курс в боте",
  "settings.courseInBot.on": "Включено",
  "settings.courseInBot.off": "Выключено — после оплаты приходит ссылка на страницу курса",
  "settings.lessonsByBot.intro":
    "Продавец присылает своему боту в личку видео (до 2 ГБ) или ссылку на видео с подписью — названием урока, например «1.2 Материалы», — бот добавляет урок в конец курса. Подпись с номером уже существующего урока («1.1») кладёт видео в этот урок, подпись как у последнего урока — тоже в него. Ученица получает видео прямо в чат, без пересылки. Если курсов несколько и номер не подсказывает, бот спросит, в какой. В ответе — кнопки «Посмотреть урок» и «Убрать это видео». Покупатели этого не видят.",
  "settings.lessonsByBot.switch": "Добавлять уроки сообщением боту",
  "settings.lessonsByBot.off": "Выключено — уроки добавляются только в панели",
  "settings.proofEta.intro":
    "Когда ученица присылает чек, бот пишет, кто и когда его проверит: «Айс проверит его сегодня до 20:00» — по рабочим часам из «Текстов бота» (их нет — без времени) — и что ответ придёт в этот же чат. Выключено — «Ожидайте подтверждения продавца».",
  "settings.proofEta.switch": "Писать, кто и когда проверит чек",
  "settings.proofEta.off": "Выключено — «Ожидайте подтверждения продавца»",
  "settings.proofEta.checker": "Кто проверяет чек",
  "settings.proofEta.checkerHint": "Имя в тексте для покупателя. Пусто — «Продавец».",
  "settings.proofEta.save": "Сохранить имя",
  "settings.ocr.month": "Распознано в этом месяце",
  "settings.ocr.total": "Всего",
  // команда
  "settings.team.title": "Команда",
  "settings.team.add": "+ Пользователь",
  "settings.team.intro":
    "Менеджер ведёт заказы, товары, покупателей, чат и рассылки; «просмотр» — только смотрит и выгружает. Настройки, оплата, модули и команда — только у владельца. Кто что сделал, видно в истории заказа.",
  "settings.team.loading": "Загрузка…",
  "settings.team.onlyYou": "Пока только вы.",
  "settings.team.deleteConfirm": "Удалить пользователя {username}? Он больше не сможет войти.",
  "settings.team.username": "Логин",
  "settings.team.usernameHint": "латиница, цифры, «_», от 3 символов",
  "settings.team.name": "Имя",
  "settings.team.role": "Роль",
  "settings.team.roleManager": "Менеджер — заказы, товары, чат, рассылки",
  "settings.team.roleAdmin":
    "Администратор — всё, кроме тарифа, платежей, команды и удаления магазина",
  "settings.team.roleViewer": "Просмотр — только смотреть и выгружать",
  "settings.team.roleAccountant":
    "Бухгалтер — заказы, оплаты, чеки, выручка и выгрузка заказов без контактов покупателей",
  "settings.team.newPassword": "Новый пароль (пусто — не менять)",
  "settings.team.password": "Пароль",
  "settings.team.passwordHint": "не короче 8 символов",
  "settings.team.invite": "Пригласить по ссылке",
  "settings.team.inviteIntro":
    "Человек сам придумает логин и пароль по вашей ссылке. Ссылка одноразовая и действует 7 дней.",
  "settings.team.inviteCreate": "Создать ссылку",
  "settings.team.inviteLinkOnce":
    "Ссылка показана один раз — отправьте её человеку. Она сработает один раз и действует до {date}.",
  "settings.team.inviteCopy": "Скопировать",
  "settings.team.inviteCopied": "Скопировано",
  "settings.team.invitePending": "Ждут ответа",
  "settings.team.inviteRevoke": "Отозвать",
  "settings.team.inviteRevokeConfirm": "Отозвать приглашение? Ссылка перестанет работать.",
  "settings.team.inviteUntil": "до {date}",
  "settings.team.journal": "Журнал",
  "staffInvite.title": "Приглашение в команду",
  "staffInvite.intro": "Магазин «{shop}» приглашает вас в команду, роль: {role}.",
  "staffInvite.username": "Логин",
  "staffInvite.name": "Имя",
  "staffInvite.password": "Пароль",
  "staffInvite.passwordHint": "не короче 8 символов",
  "staffInvite.submit": "Принять и создать вход",
  "staffInvite.invalid":
    "Ссылка не действует: она просрочена, уже использована или отозвана. Попросите владельца прислать новую.",
  "staffInvite.done": "Готово. Теперь войдите под своим логином.",
  "staffInvite.login": "Войти",
  "settings.api.scope": "Права ключа",
  "settings.api.scopeWrite": "Чтение и правка товаров (остатки, цены)",
  "settings.api.scopeRead": "Только чтение",
  "settings.api.scopeReadOn": "Права: только чтение.",
  "settings.api.scopeWriteOn": "Права: чтение и правка товаров.",
} as const;

export const kk: SectionDict<typeof ru> = {
  "settings.title": "Төлем және баптаулар",
  "settings.saved": "Сақталды",
  "settings.name": "Атауы",
  "settings.order": "Реті",
  "settings.off": "өшірулі",
  "settings.shop.title": "Дүкен",
  "settings.shop.name": "Боттағы атауы",
  "settings.shop.adminChatId": "Тапсырыс хабарламалары үшін Telegram ID",
  "settings.shop.adminChatIdHint":
    "Үтір арқылы. Топтың ID-ін де көрсетуге болады. Иесі{owner} әрқашан алады. Өз ID-іңізді боттағы /id командасы арқылы білесіз.",
  "settings.shop.contactLink": "«Сатушымен байланысу» сілтемесі",
  "settings.shop.loyaltyPercent": "Сатып алу үшін ұпай, тапсырыс сомасының %-ы",
  "settings.shop.loyaltyHint":
    "Беруден кейін есептеледі; 1 ұпай = келесі тапсырысты төлегенде 1 валюта бірлігі.",
  "settings.shop.loyaltyMaxRedeem": "Ұпаймен ең көбі, тапсырыс сомасының %-ы",
  "settings.shop.loyaltyMaxRedeemHint":
    "100 — бүкіл тапсырысты ұпаймен төлеуге болады. Қалғанын сатып алушы әдеттегідей төлейді; чек пен Robokassa соманы ұпай шегерілгеннен кейін тексереді.",
  "settings.shop.langTiming": "Материалдар тілі",
  "settings.shop.langTimingHint":
    "Рәсімдеуге дейін сатып алушы «барлық тілдерді» ала алады — позиция тауар тілдерінің санына қарай ×N тұрады. Беру кезінде Telegram әр позиция үшін тілді түймемен сұрайды, Instagram мен WhatsApp барлық тілдерді алады.",
  "settings.shop.langDuring": "Беру кезінде сұрау",
  "settings.shop.langBefore": "Рәсімдеуге дейін сұрау (барлық тілдердің бағасымен)",
  "settings.shop.instruction": "Сатып алушыға нұсқаулық мәтіні",
  "settings.shop.deliveryNote": "Беру туралы хабарламаға қосымша (Instagram, WhatsApp)",
  "settings.shop.deliveryNoteHint":
    "Direct пен WhatsApp-тағы «тапсырыс берілді» хабарламасының соңғы абзацы, мысалы: «Файлдарды уақытында жүктемесеңіз, қайта жіберу ақылы». Бос болса — «Хат келмесе, „Спам“ қалтасын тексеріп, осында жазыңыз» мәтіні (орысша).",
  "settings.shop.currency": "Дүкен валютасы",
  "settings.shop.currencyHint": "Жаңа тауарлар, деректемелер және витрина үшін әдепкі.",
  "settings.shop.timezone": "Уақыт белдеуі",
  "settings.shop.timezoneHint": "Беру күндері, еске салулар мен экспорт — осы белдеуде.",
  "settings.shop.timezoneDefault": "платформадағыдай (Алматы)",
  "settings.shop.tagline": "Витрина тақырыпшасы",
  "settings.shop.taglineHint":
    "Витринадағы дүкен атауының астындағы бір жол; бос — «Сатушы туралы» бөлімінен.",
  "settings.shop.accent": "Витрина түсі",
  "settings.shop.accentHint":
    "/s/… витринасындағы түймелер мен акценттер; құсбелгі алынса — платформа түсі.",
  "settings.shop.webCheckout": "Сайтта тапсырыс рәсімдеу",
  "settings.shop.tgLogin": "Витринада сатып алушылардың Telegram арқылы кіруі",
  "settings.shop.tgLoginHint":
    "Сайттағы және боттағы тапсырыстар сатып алушының бір карточкасында болады. Алдымен @BotFather-ге /setdomain жіберіп, дүкен ботын таңдап, витрина мекенжайын көрсетіңіз (мысалы, www.frogflow.tech). Онсыз Telegram батырмасы «Bot domain invalid» қатесін көрсетеді. Сайтта рәсімдеумен бірге жұмыс істейді.",
  "settings.shop.webCheckoutHint":
    "Сатып алушы цифрлық тауарларды витринада ел деректемелері бойынша төлеп, чекті жүктейді; материалдар тапсырыс бетінде ашылады.",
  "settings.pay.title": "Елдер бойынша төлем тәсілдері",
  "settings.pay.addCountry": "+ Ел",
  "settings.pay.intro":
    "Сатып алушы елді таңдап, реквизиттер мен QR-ды көреді және чек жібереді. Тізімдегі бірінші ел — негізгі: сатып алушының елі белгісіз болғанша баға сол бойынша есептеледі.",
  "settings.pay.deleteConfirm": "Төлем тәсілін жою керек пе?",
  "settings.pay.empty": "Әзірге бірде-бір ел жоқ — сатып алушылар тапсырыс рәсімдей алмайды.",
  "settings.pay.countryCode": "Ел коды",
  "settings.pay.countryPlaceholder": "Қазақстан",
  "settings.pay.currency": "Валюта",
  "settings.pay.instructions": "Реквизиттер мен нұсқаулық",
  "settings.pay.instructionsHint": "Бұл мәтінді сатып алушы рәсімдеуден кейін көреді.",
  "settings.pay.qr": "QR-код (сурет)",
  "settings.pay.qrReplace": "Ауыстыру",
  "settings.pay.qrUpload": "Жүктеу",
  "settings.pay.qrRemove": "Алып тастау",
  "settings.pay.active": "Белсенді",
  "settings.pay.allPrices": "Барлық төлем валюталарындағы бағалар",
  "settings.pay.allPricesHint":
    "Telegram, Instagram және WhatsApp-тағы тауар карточкасы бағаны әр төлем валютасында көрсетеді, мысалы «1500 ₸ / 490 ₽». Сатып алушы цифрлық тапсырысты төлегенде елді таңдап, сол елдің валютасындағы соманы көреді. «Көпвалюталық» модулі және 2–3 түрлі төлем валютасы қажет, әйтпесе бір баға көрсетіледі.",
  "settings.tg.title": "Telegram-бот",
  "settings.tg.connected": "@{username} боты қосылды, вебхук орнатылды.",
  "settings.tg.webhookFailed": "Токен қабылданды, бірақ вебхук орнатылмады: {error}",
  "settings.tg.unknown": "белгісіз",
  "settings.tg.working": "@{username} жұмыс істеп тұр",
  "settings.tg.checkWebhook": "@{username} · вебхукты тексеріңіз",
  "settings.tg.tokenDead": "@{username} · токен жарамсыз",
  "settings.tg.tokenDeadHint":
    "Telegram бұл токенді енді қабылдамайды. @BotFather-ден жаңасын алып, жоғарыға қойыңыз.",
  "settings.tg.botFallback": "бот",
  "settings.tg.notConnected": "қосылмаған",
  "settings.tg.step1Before": "Telegram-да",
  "settings.tg.step1Middle": " ботын ашып,",
  "settings.tg.step1After": " командасын беріңіз де, атын ойлап табыңыз.",
  "settings.tg.step2Before": "Мынадай түрдегі токенді көшіріңіз:",
  "settings.tg.step2After": "және төменге қойыңыз. Қалғанын платформа өзі жасайды.",
  "settings.tg.tokenNew": "Ботты ауыстырсаңыз — жаңа токен",
  "settings.tg.tokenPlaceholder": "BotFather-дан алынған токен",
  "settings.tg.replace": "Ауыстыру",
  "settings.tg.connect": "Қосу",
  "settings.tg.webhookNow": "Қазіргі вебхук: {url}.",
  "settings.tg.webhookNone": "орнатылмаған",
  "settings.tg.legacy":
    "Дүкенге ескі платформа қызмет көрсетіп тұр — осында көшіру үшін токенді қайта қойыңыз.",
  "settings.tg.reinstall": "Қайта орнату үшін токенді тағы бір рет қойыңыз.",
  "settings.tg.secondBot.title": "Екінші ботқа өту батырмасы",
  "settings.tg.secondBot.hint":
    "Осы боттың төменгі мәзіріне екінші ботқа (мысалы, жазылымға) немесе сайтқа сілтемесі бар батырма қосады.",
  "settings.tg.secondBot.label": "Мәзірдегі батырма атауы",
  "settings.tg.secondBot.labelPlaceholder": "📅 Сынып бойынша жазылым",
  "settings.tg.secondBot.url": "Екінші бот немесе сілтеме",
  "settings.tg.secondBot.urlHint": "Мысалы, @aa_teach_sub_bot немесе https://t.me/...",
  "settings.tg.secondBot.text": "Өту алдындағы мәтін",
  "settings.tg.secondBot.textPlaceholder":
    "Сыныптар мен апталар бойынша оқу материалдары — төмендегі батырма арқылы өтіңіз:",
  "settings.tg.checkBot": "Ботты тексеру",
  "settings.tg.repair": "Түзету",
  "settings.tg.checkOk": "Бәрі дұрыс: бот хабарламаларды қабылдауға дайын.",
  "settings.tg.skip.not_v2": "Дүкенге ескі платформа қызмет көрсетеді — тексеретін ештеңе жоқ.",
  "settings.tg.skip.no_token": "Бот қосылмаған — алдымен токенді қойыңыз.",
  "settings.tg.repairFailed.telegram": "Telegram орнатуды қабылдамады: {reason}",
  "settings.tg.repairFailed.unknown": "Орнату сәтсіз болды — кейінірек қайталаңыз.",
  "settings.tg.check.token.ok": "Токен жұмыс істейді: @{username}.",
  "settings.tg.check.token.dead":
    "Токен жарамсыз: Telegram оны қабылдамайды. BotFather-ден жаңа токен қойыңыз.",
  "settings.tg.check.token.noReply": "Telegram жауап бермеді — тексеруді кейінірек қайталаңыз.",
  "settings.tg.check.webhook.ok": "Вебхук біздің мекенжайда тұр, жаңартулар кезегінде: {pending}.",
  "settings.tg.check.webhook.none":
    "Вебхук орнатылмаған, бот хабарламаларды алмайды. «Түзету» түймесін басыңыз.",
  "settings.tg.check.webhook.foreign":
    "Вебхук басқа мекенжайға қарайды ({host}), хабарламалар бізге келмейді. «Түзету» оны біздің мекенжайға қайтарады.",
  "settings.tg.check.webhook.error":
    "Telegram жаңартуды жеткізе алмады: {error}. Кезекте: {pending}.",
  "settings.tg.check.webhook.noReply":
    "Telegram вебхук туралы жауап бермеді — тексеруді кейінірек қайталаңыз.",
  "settings.tg.check.updates.ok": "Қажетті жаңарту түрлері қосулы.",
  "settings.tg.check.updates.missing":
    "Жаңарту түрлері қосылмаған: {list}. «Түзету» оларды қосады.",
  "settings.tg.check.updates.needWebhook":
    "Вебхук біздің мекенжайға орнатылғаннан кейін тексереміз.",
  "settings.tg.check.updates.noReply":
    "Telegram жаңарту түрлері туралы жауап бермеді — тексеруді кейінірек қайталаңыз.",
  "settings.tg.check.commands.ok": "Бот командаларының мәзірі орнатылған.",
  "settings.tg.check.commands.none": "Командалар мәзірі орнатылмаған. «Түзету» оны орнатады.",
  "settings.tg.check.commands.stale": "Командалар мәзірі ескірген. «Түзету» оны жаңартады.",
  "settings.tg.check.commands.noReply":
    "Telegram командалар мәзірі туралы жауап бермеді — тексеруді кейінірек қайталаңыз.",
  "settings.tg.check.late": "Белгіленген уақытта тексеріп үлгермедік — тексеруді қайталаңыз.",
  "settings.ch.title": "Instagram және WhatsApp",
  "settings.ch.syncedCount": "Қосылған аккаунттар: {n}.",
  "settings.ch.syncedNone":
    "Қосылған аккаунттар әзірге жоқ — авторизацияны аяқтап, «Жаңарту» түймесін басыңыз.",
  "settings.ch.liveOne": "{n} аккаунт қосылған",
  "settings.ch.liveMany": "{n} аккаунт қосылған",
  "settings.ch.notConnected": "қосылмаған",
  "settings.ch.intro":
    "Бот Direct пен WhatsApp-та жауап береді, каталог пен тапсырыстарды жүргізеді, күрделі сұрақтарды сізге «Чатқа» жібереді. «Қосу» түймесін басып, аккаунтқа кіріңіз де, рұқсат беріңіз — әрі қарай платформа бәрін өзі жасайды.",
  "settings.ch.notConfigured":
    "Платформада мессенджерлерді қосу бапталмаған — оператор қосқан соң түймелер жұмыс істейді.",
  "settings.ch.expired": "қайта қосу керек",
  "settings.ch.working": "жұмыс істеп тұр",
  "settings.ch.account": "Аккаунт {id}",
  "settings.ch.byOperator": "оператор қосқан",
  "settings.dbot.title": "Автожауап · {channel}",
  "settings.dbot.enabled": "қосулы",
  "settings.dbot.intro":
    "Бот осы арнадағы хат алмасуда өзін қалай ұстайды. Параметрлер бұрынғы панельдегімен бірдей.",
  "settings.dbot.scope": "Неге жауап беру",
  "settings.dbot.scope.purchases": "Тек тапсырыстар бойынша",
  "settings.dbot.scope.purchasesHint":
    "Бот оған жүгінгенде ғана жауап береді: «старт», «каталог» немесе сіздің шақыру сөзіңіз, материал коды (#245 немесе карточканың кілт сөзі, мысалы #кпп), батырмалар, тапсырыс чегі — және сатып алушы онымен жазысып жатқанда. Қарапайым хабарламаларға жауап бермейді: диалог оқылмаған болып қалады, кімге жауап беру керектігін қолданбадан көресіз. Ерекшелік — «Сұрақсыз хабарламалар және басқа елдерден төлем» карточкасындағы жауаптар: бот оларға да жауап бермеуі үшін сол жерде «Қарапайым хабарламаларға жауап бермеу» қосыңыз.",
  "settings.dbot.scope.all": "Барлық хабарламаларға",
  "settings.dbot.scope.allHint":
    "Бот кез келген хабарламаға жауап береді, сұрақтарды сізге жібереді.",
  "settings.dbot.triggers": "Сатып алушы ботты шақыратын командалар",
  "settings.dbot.triggersHint":
    "Үтір арқылы. Кірістірілген «каталог», «корзина», «купить» әрқашан жұмыс істейді.",
  "settings.dbot.triggersPlaceholder": "тапсырыс беру, прайс, сатып алғым келеді",
  "settings.dbot.script": "Қысқа немесе түсініксіз хабарламаға жауап",
  "settings.dbot.scriptHint":
    "Бұл мәтін тауар іздеуді, себетті және тапсырысты рәсімдеуді алмастырмайды.",
  "settings.dbot.scriptPlaceholder": "Стандартты жауапты пайдалану үшін бос қалдырыңыз.",
  "settings.dbot.features": "Хат алмасуда не қолжетімді",
  "settings.dbot.feature.catalog": "каталог",
  "settings.dbot.feature.search": "нөмір бойынша іздеу",
  "settings.dbot.feature.cart": "себет",
  "settings.dbot.feature.checkout": "тапсырысты рәсімдеу",
  "settings.dbot.feature.express": "автоматтандыру бойынша жылдам сатып алу",
  "settings.dbot.feature.expressHint":
    "Рилс астындағы «+» немесе кодтық сөз ереже тауарына бірден тапсырыс ресімдейді: сомасы мен төлем батырмалары бар бір хабарлама, себетсіз.",
  "settings.dbot.feature.buyButton": "ЖИ-кеңесші жауабындағы «Сатып алу» батырмасы",
  "settings.dbot.feature.buyButtonHint":
    "Сатып алушы нақты тауар туралы сұрағанда, кеңесші «Сатып алу» батырмасымен жауап береді: басқанда тапсырыс бірден ресімделіп, төлем жіберіледі.",
  "settings.dbot.feature.buyButtonPhoto": "«Сатып алу» батырмасының үстінде тауар суреті",
  "settings.dbot.feature.buyButtonPhotoHint":
    "Кеңесшінің тауар туралы алғашқы жауабы бір хабарламамен келеді: тауар суреті, мәтін және «Сатып алу» батырмасы. Жарамды сурет болмаса — суретсіз. Әдепкіде өшірулі.",
  "settings.dbot.feature.buyReminder": "«Сатып алу» батырмасымен еске салу",
  "settings.dbot.feature.buyReminderHint":
    "«Сатып алу» батырмасын алып, 3 сағат үндемесе — бот бір рет, күндіз және оның хабарынан кейінгі бір тәулік ішінде батырманы қайта жібереді. Әдепкіде өшірулі.",
  "settings.dbot.feature.proofLock": "чектен кейін каталог пен себетті жасыру",
  "settings.dbot.feature.proofLockHint":
    "Сатып алушы чек жіберді — тапсырысты растағанша не қабылдамағанша (тапсырыстан кейін 7 күннен аспай), бот мұнда каталогты, себетті және рәсімдеуді ашпайды, оның орнына дүкеннің Telegram-боты мен сайтына сілтеме береді (бар болса). Әдепкіде өшірулі.",
  "settings.dbot.ignoreExcluded":
    "Ерекшелік тізіміндегі нөмірлерге жауап бермеу («Хабарламалар» бөлімі)",
  "settings.dbot.notifyTemplate": "24 сағаттық терезеден тыс хабарламалар шаблоны",
  "settings.dbot.sellerPause": "Қолмен жауап бергеннен кейінгі бот үзілісі",
  "settings.dbot.sellerPauseHint":
    "Сіз сатып алушыға Instagram немесе WhatsApp қолданбасынан өзіңіз жауап бердіңіз — осы уақытта бот бұл диалогта үнсіз. «Мәзір», «себет» пәрмендері мен түймелер әрдайым жұмыс істейді. Төлем кезеңіндегі чекті бот үзілісте де қабылдайды.",
  "settings.dbot.introConsultant":
    "Бұл арнада сатып алушыларға ЖИ-кеңесші жауап береді. Қосқыш, «Неге жауап беру», командалар мен хат алмасудағы дүкен оған әсер етпейді: оның қосқышы мен менеджер жауабынан кейінгі үзілісі (сағатпен) — кеңесші бетінде.",
  "settings.dbot.sellerPauseHintConsultant":
    "Сіз сатып алушыға Instagram немесе WhatsApp қосымшасынан өзіңіз жауап бердіңіз — бот осы диалогта осы уақыт үндемейді. Кеңесшінің сағатпен өз үзілісі де бар; екеуінің кез келгені жүріп тұрғанда, ол үндемейді.",
  "settings.dbot.openConsultant": "Кеңесші бетін ашу",
  "settings.dbot.sellerPause.15": "15 минут",
  "settings.dbot.sellerPause.30": "30 минут",
  "settings.dbot.sellerPause.60": "1 сағат",
  "settings.dbot.sellerPause.day": "Күн соңына дейін",
  "settings.dbot.notifyTemplateHint":
    "Бір {{1}} параметрі бар Meta бекіткен шаблон атауы және қос нүкте арқылы тілі. Онсыз бот шаблонсыз қызметтік жіберуді сынайды.",
  "settings.notify.title": "Хабарландырулар",
  "settings.notify.intro":
    "Сізге не және қайда келеді. Telegram — «Хабарландырулар үшін Telegram ID» ішіндегі барлық алушыларға; пошта — төмендегі мекенжайға.",
  "settings.notify.col.event": "Оқиға",
  "settings.notify.col.email": "Пошта",
  "settings.notify.kind.new_order": "Жаңа тапсырыс және чек",
  "settings.notify.kind.delivery_failure": "Материалдарды беру сәтсіздігі",
  "settings.notify.kind.complaint": "Төлемге шағым",
  "settings.notify.kind.question": "Сатып алушы сұрағы, консультант өтінімі",
  "settings.notify.kind.native_cart": "WhatsApp каталогынан себет",
  "settings.notify.kind.account": "Instagram немесе WhatsApp ажыратылды",
  "settings.notify.kind.fulfillment": "Ертең беру немесе жеткізу",
  "settings.notify.kind.system": "Қалғаны (қызметтік)",
  "settings.notify.urgent": "шұғыл — тыныш сағаттарда да келеді, әрқашан Telegram-ға",
  "settings.notify.col.emailOff": "платформаның поштасы бапталмаған",
  "settings.notify.email": "Хабарландырулар үшін пошта",
  "settings.notify.emailHint": "Хаттар платформа мекенжайынан кетеді.",
  "settings.notify.noMail": "Платформада пошта жіберу бапталмаған — тек Telegram.",
  "settings.notify.quiet": "Тыныш сағаттар",
  "settings.notify.quietHint": "Шұғыл емес жиналып, таңертеңгі дайджестпен келеді. Белдеу: {tz}.",
  "settings.notify.digest": "Таңертеңгі дайджест",
  "settings.notify.digestHint":
    "Тәуліктік қорытынды: тапсырыстар, растауды күткендер, жеткізілмегені және түнде кейінге қалдырылғанның бәрі.",
  "settings.notify.digestAt": "жіберу уақыты",
  "settings.notify.check": "Хабарландыруларды тексеру",
  "settings.notify.checking": "Жіберілуде…",
  "settings.notify.checkHint":
    "Қосылған әр арна бойынша әр алушыға сынақ хабарлама жібереді және жеткенін көрсетеді. Бұл нақты хабарламалар: телефонды қараңыз.",
  "settings.notify.check.ok": "жетті",
  "settings.notify.check.blocked": "алушы ботты бұғаттаған",
  "settings.notify.check.deactivated": "Telegram аккаунты жойылған",
  "settings.notify.check.chat_not_found":
    "чат дұрыс емес: алушы ботқа /start жазбаған немесе id қате",
  "settings.notify.check.is_bot": "бұл адамның емес, басқа боттың id-і",
  "settings.notify.check.no_rights": "ботта бұл чатқа жазуға құқық жоқ",
  "settings.notify.check.unauthorized": "бот токені жарамсыз",
  "settings.notify.check.rate_limit": "Telegram күте тұруды сұрайды — кейінірек қайталаңыз",
  "settings.notify.check.no_answer":
    "Telegram жауап бермеді: хабарлама жетуі мүмкін, телефонды қараңыз",
  "settings.notify.check.other": "жетпеді",
  "settings.notify.check.no_recipients": "алушылар жоқ: дүкен баптауларында Telegram ID көрсетіңіз",
  "settings.notify.check.no_bot": "Telegram боты қосылмаған",
  "settings.notify.check.mail_off": "платформаның поштасы бапталмаған — хаттар кетпейді",
  "settings.notify.check.mail_no_address": "пошта мекенжайы көрсетілмеген",
  "settings.notify.check.mail_failed": "хат кетпеді",
  "settings.notify.check.push_none": "push қосылған құрылғы жоқ немесе жетпеді",
  "settings.notify.check.pushOk": "құрылғы: {n}",
  "settings.notify.check.chTelegram": "Telegram",
  "settings.notify.check.chEmail": "Пошта",
  "settings.notify.check.chPush": "Әкімшілікке push",
  "settings.dbot.nativeCatalogHint":
    "Meta каталогынан себет: бот мұндай тапсырысты өзі рәсімдеуі үшін Meta каталогында артикул (Content ID) ретінде тауар id-ін, нөмірін немесе әкімші панеліндегі нақты атауын көрсетіңіз.",
  "settings.ib.title": "Instagram-дағы жылдам сұрақтар",
  "settings.ib.enabled": "қосулы",
  "settings.ib.intro":
    "Сатып алушы Direct-ке алғаш жазғанда көретін кеңестер. Басу каталогты, тапсырыстарды, төлемді немесе сұрақты сипаттау өтінішін ашады. Мәтінді өзгертуге болады, 80 таңбаға дейін.",
  "settings.ib.kind.catalog": "Каталог",
  "settings.ib.kind.orders": "Менің тапсырыстарым",
  "settings.ib.kind.pay": "Қалай төлеуге болады",
  "settings.ib.kind.contact": "Сатушымен байланысу",
  "settings.ib.needsShop":
    "Кеңестер Direct-тегі дүкенге апарады: олар Instagram автожауапкері қосулы болғанда шығады, ал «Каталог» пен «Қалай төлеуге болады» — дүкеннің осы бөліктері қосулы болғанда.",
  "settings.ib.notApplied":
    "Сақталды, бірақ Instagram кеңестерді әзірге қабылдамады — автоматты түрде қайта көреміз.",
  "settings.ch.connectInstagram": "Instagram қосу",
  "settings.ch.connectWhatsapp": "WhatsApp қосу",
  "settings.ch.refresh": "Тізімді жаңарту",
  "settings.ch.disconnect": "Ажырату",
  "settings.ch.disconnectConfirm":
    "{name} аккаунтын ажыратасыз ба? Бот бұл аккаунтта жауап беруді және жазуды тоқтатады, ол Zernio-да да ажыратылады. Хат алмасу, тапсырыстар және сатып алушылар сақталады. Аккаунтты қайтару үшін оны қайта қосыңыз.",
  "settings.ch.disconnected": "Аккаунт ажыратылды.",
  "settings.ch.updatedAt": "Жаңартылды: {date}",
  "settings.ful.title": "Физикалық тауарлар: алу және төлем",
  "settings.ful.pickup": "Өзі алып кету",
  "settings.ful.delivery": "Жеткізу",
  "settings.ful.paymentMode": "Физикалық тапсырыстардың төлемі",
  "settings.ful.full": "Чек бойынша толық алдын ала төлем",
  "settings.ful.deposit": "Чек бойынша кепілақы, қалғаны алғанда",
  "settings.ful.onReceipt": "Алғанда төлеу, чексіз",
  "settings.ful.depositPercent": "Кепілақы, соманың %-ы",
  "settings.ful.slots": "Алу уақытының слоттары",
  "settings.ful.slotsHint":
    "Әр жолға біреу: «10:00–12:00». Сатып алушы күннен кейін уақытты таңдайды. Бос — тек күн.",
  "settings.ful.closedWeekdays": "Демалыс күндері",
  "settings.ful.wd1": "Дс",
  "settings.ful.wd2": "Сс",
  "settings.ful.wd3": "Ср",
  "settings.ful.wd4": "Бс",
  "settings.ful.wd5": "Жм",
  "settings.ful.wd6": "Сб",
  "settings.ful.wd7": "Жс",
  "settings.ful.closedDates": "Демалыс даталары",
  "settings.ful.closedDatesHint":
    "Әр жолға біреу: «31.12.2026» немесе аралық «30.12.2026–03.01.2027». Бұл күндері сатып алушы алуды таңдай алмайды, дайындау мерзімі тек жұмыс күндерімен есептеледі. Бос — күн сайын беріледі.",
  "settings.ful.closedAll": "Жеті күннің бәрін демалыс етуге болмайды.",
  "settings.ful.closedTooMany":
    "Демалыс даталары {max}-тен көп болмауы керек: өткендерін жойыңыз немесе аралыққа біріктіріңіз.",
  "settings.ful.dayLimit": "Күніне тапсырыс саны",
  "settings.ful.slotLimit": "Слотқа тапсырыс саны",
  "settings.ful.limitHint":
    "Бос — шектеусіз. Беру күні бар тапсырыстар саналады, қабылданбаған, бас тартылған және қайтарылғандары есепке алынбайды. Сатып алушының чексіз төленбеген тапсырысы орынды бір тәулік ұстайды (сатушы енгізген және ішінара төленген тапсырыс — мерзімсіз). Толған күн немесе слот сатып алушыға ұсынылмайды; соңғы орынды бір мезгілде алса, екінші тапсырыс жасалмайды. Сатушы өзі енгізген тапсырыстарға шек қойылмайды; слот шегі слоттар берілгенде ғана жұмыс істейді.",
  "settings.ful.slotLimitNoSlots":
    "Слот шегі берілген, бірақ слоттар жоқ — ол жұмыс істемейді. Жоғарыда уақыт слоттарын қосыңыз.",
  "settings.zones.title": "Жеткізу аймақтары",
  "settings.zones.add": "+ Аймақ",
  "settings.zones.intro":
    "Жеткізу кезінде сатып алушы аймақты таңдайды, оның бағасы тапсырысқа қосылады. Аймақтар болмаса, бот жай ғана мекенжайды сұрайды.",
  "settings.zones.empty": "Аймақтар әзірге жоқ.",
  "settings.zones.deleteConfirm": "Аймақты жою керек пе?",
  "settings.zones.namePlaceholder": "Алмалы ауданы",
  "settings.zones.price": "Бағасы",
  "settings.zones.active": "Белсенді",
  "settings.legal.title": "Заңды беттер",
  "settings.legal.intro":
    "Ботта («Ақпарат» түймесі) және витринада{path} көрсетіледі. Мәтін бос болса — бет жасырылады.",
  "settings.legal.offer": "Жария оферта",
  "settings.legal.privacy": "Құпиялылық саясаты",
  "settings.legal.requisites": "Сатушының реквизиттері",
  "settings.legal.templateSchool": "Онлайн-мектепке арналған үлгіні қою (РФ)",
  "settings.legal.templateReplace": "Ағымдағы мәтінді үлгімен ауыстыру керек пе?",
  "settings.legal.templateHint":
    "Үлгі — бастапқы нүкте: [шаршы жақшадағы] деректерді толтырыңыз және жарияламас бұрын мәтінді заңгеріңізге көрсетіңіз. Оферта немесе саясат жарияланғанда, сайттағы сатып алушы келісім белгісін қояды, ал ботта төлем кезінде акцепт туралы жолды көреді.",
  "settings.legal.about": "Сатушы туралы",
  "settings.crm.title": "CRM және Google Кестелер",
  "settings.crm.intro":
    "Тапсырыс оқиғалары сіздің мекенжайыңызға JSON POST-сұраумен жіберіледі: amoCRM немесе Битрикс24 кіріс вебхугы, Google Apps Script веб-қосымшасы, Make, Zapier. Сервер 10 секундта жауап бермесе немесе 5xx қатесімен жауап берсе, оқиға өздігінен қайталанбайды: ол жетіп қалған болуы мүмкін. Төмендегі «Жеткізу журналын» қараңыз да, батырмамен қайталаңыз — оқиға сол event_id-мен кетеді, CRM телнұсқаны қабылдамай тастай алады.",
  "settings.crm.url": "Вебхук мекенжайы",
  "settings.crm.urlHint": "Тек https. Бос — интеграция өшірулі.",
  "settings.crm.secret": "Қолтаңба құпиясы",
  "settings.crm.secretHint":
    "Міндетті емес. Қолтаңба — X-FrogFlow-Signature тақырыбы: дененің sha256=HMAC.",
  "settings.crm.secretSet": "Құпия берілген; ауыстыру үшін жаңасын енгізіңіз.",
  "settings.crm.events": "Қандай оқиғаларды жіберу",
  "settings.push.title": "Осы құрылғыдағы push",
  "settings.push.intro":
    "Тапсырыстар туралы хабарламалар тікелей телефонға немесе компьютерге келеді. Телефонда алдымен әкімшілікті басты экранға қосыңыз («Бөлісу → Басты экранға» немесе «Қолданбаны орнату»), содан кейін push-ты қосыңыз.",
  "settings.push.enable": "Push қосу",
  "settings.push.disable": "Өшіру",
  "settings.push.on": "Бұл құрылғыда push қосулы",
  "settings.push.denied":
    "Хабарламаларға браузерде тыйым салынған — сайт баптауларында рұқсат етіңіз.",
  "settings.push.unsupported":
    "Бұл браузер push-ты қолдамайды. iPhone-да алдымен әкімшілікті «Басты экранға» қосыңыз.",
  "settings.api.title": "Әзірлеушілерге арналған API",
  "settings.api.intro":
    "Кілт сіздің есеп жүйеңізден дүкеннің тапсырыстары мен тауарларына қол жеткізеді. Оны құпиясөз сияқты сақтаңыз: кілті бар адам сатып алушылардың байланыстары бар тапсырыстарды көреді.",
  "settings.api.none": "Кілт әлі жоқ.",
  "settings.api.active": "Кілт жұмыс істейді: …{last4}, {date} жасалған.",
  "settings.api.copyNow": "Кілтті қазір көшіріңіз — оны қайта көрсетпейміз:",
  "settings.api.create": "Кілт жасау",
  "settings.api.rotate": "Жаңа кілт шығару",
  "settings.api.revoke": "Кілтті кері қайтару",
  "settings.api.rotateConfirm": "Бұрынғы кілт бірден жұмысын тоқтатады. Жаңасын шығару керек пе?",
  "settings.api.revokeConfirm":
    "Кілтті кері қайтару керек пе? Онымен интеграциялар жұмысын тоқтатады.",
  "settings.api.webhooks":
    "Тапсырыс оқиғалары вебхукпен келеді — «CRM және Кестелермен интеграция» модулі; оқиғалардың толық тізімі — оның карточкасында.",
  "settings.crm.event.placed": "тапсырыс жасалды",
  "settings.crm.event.proof": "чек келді",
  "settings.crm.event.delivered": "тапсырыс берілді",
  "settings.crm.event.delivery_failed": "беру сәтсіздігі",
  "settings.crm.event.rejected": "тапсырыс қабылданбады",
  "settings.crm.event.status": "мәртебе өзгерді",
  "settings.crm.event.payment": "төлем алынды",
  "settings.crm.event.refund": "қайтару",
  "settings.crm.event.courier": "курьерге берілді",
  "settings.crm.test": "Вебхукті тексеру",
  "settings.crm.testOk": "Мекенжай ping тексеру оқиғасын қабылдады (жауап {status}).",
  "settings.crm.testFail": "Мекенжай қабылдамады: {error}",
  "settings.stars.title": "Telegram Stars",
  "settings.stars.intro":
    "Сатып алушы Telegram жұлдыздарымен бір түртумен төлейді, картасыз және деректемесіз. Жұлдыздар бот балансына түседі; оларды Fragment арқылы шығаруға болады.",
  "settings.stars.rate": "1 ⭐ бағасы, {currency}",
  "settings.stars.rateHint":
    "Тапсырыс сомасы бағамға бөлініп, жоғары қарай дөңгелектенеді. Бос — жұлдызбен төлеу түймесі көрсетілмейді.",
  "settings.rk.title": "Robokassa: картамен төлеу",
  "settings.crypto.title": "Криптовалюта: NOWPayments",
  "settings.crypto.intro":
    "Боттан криптовалютадағы шот-инвойс; желі растағаннан кейін тапсырыс өзі расталады. NOWPayments кабинетінде IPN мекенжайын көрсетіңіз:",
  "settings.crypto.enabled": "Криптовалютамен төлем қабылдау",
  "settings.crypto.apiKey": "API кілті",
  "settings.crypto.ipnSecret": "IPN құпиясы",
  "settings.prodamus.title": "РФ картасы және СБП: Продамус",
  "settings.prodamus.intro":
    "Ресейлік сатушыға (өзін-өзі жұмыспен қамтыған, ЖК, ЖШС) өз Продамус аккаунтымен. Продамус кабинетінен төлем формасының мекенжайы мен құпия кілтті көшіріңіз, ал төлем хабарламаларының мекенжайы ретінде мынаны көрсетіңіз:",
  "settings.prodamus.enabled": "РФ картасымен және СБП арқылы төлем қабылдау",
  "settings.prodamus.formUrl": "Төлем формасының мекенжайы (…payform.ru немесе …proeducation.kz)",
  "settings.prodamus.secretKey": "Құпия кілт",
  "settings.prodamus.currency": "Касса валютасы",
  "settings.prodamus.rate":
    "Бағам: касса валютасының 1 бірлігі неше теңге (касса теңгеде болса — 1 ₽)",
  "settings.prodamus.currencyHint":
    "Касса валютасындағы тапсырыс сол күйінде төленеді. Бағалар теңгеде, ал касса рубльде болса, бағамды көрсетіңіз: теңгедегі сома оған бөлініп, бүтін рубльге дейін жоғары дөңгелектенеді, сатып алушы соманы рубльмен көреді. Бағамсыз теңгедегі тапсырыстарда Продамус түймесі жоқ. Бағам өздігінен жаңармайды — оны осы жерде өзгертіңіз. Мекенжайы .kz болатын форма тек теңгемен есептейді: ол үшін касса валютасы әрқашан теңге. Онда бағам (1 ₽ неше теңге) көрсетілсе, рубльдегі тапсырыс (төлем елі Ресей) осы бағаммен теңгеге шығарылады, теңгеге дейін жоғары дөңгелектенеді, ал сатып алушының банкі Продамус бағамымен рубль шешеді. Биржалық емес, Продамус бағамын қойыңыз, әйтпесе картадан рубльдегі бағадан көп шешіледі. Өз «Ресей үшін бағасы» жоқ тауардың рубльдегі бағасы да осы бағаммен есептеледі (теңгедегі баға бағамға бөлінеді), биржалық бағаммен емес — сатып алушы неше ₽ көрсе, форма соншалық ₸ шешеді.",
  "settings.prodamus.payHint": "Төлем бойынша өз нұсқаулығыңыз (міндетті емес)",
  "settings.prodamus.payHintPlaceholder":
    "Мысалы: 1) Телефон нөміріңізді жазыңыз 2) «Төлеу» батырмасын басыңыз 3) СБП немесе РФ картасын таңдаңыз",
  "settings.prodamus.payHintHelp":
    "Толтырылса, Telegram мен Instagram-дағы бот «Тапсырыс рәсімделді» хабарламасында сомадан кейін біздің кеңестің орнына осы мәтінді жазады. Мәтін сол күйінде, барлық тілде бірдей жіберіледі. Продамус арқылы төлем өзі расталады, чек жіберу міндетті емес.",
  "settings.prodamus.ruOnly": "«РФ картасымен» батырмасы тек Ресейден келген сатып алушыларға",
  "settings.prodamus.ruOnlyHelp":
    "Басқа елдердің (мысалы, Қазақстанның) сатып алушылары оны көрмейді және өз тәсілімен төлейді. Тапсырыста ел таңдалмаса, батырма қалады.",
  "settings.prodamus.ruNoManual":
    "Ресейден келген сатып алушыларға тек «РФ картасымен», деректемелер бойынша аударымсыз",
  "settings.prodamus.ruNoManualHelp":
    "Төлем елі «Ресей» болатын тапсырыстарда қолмен аудару батырмасы жоқ — тек Продамус формасы арқылы төлем. Форма бапталмаса немесе тапсырыс валютасын қабылдамаса, деректемелер бойынша аударым қалады.",
  "settings.prodamus.itemName": "Төлем формасында материал атауы",
  "settings.prodamus.itemNameHelp":
    "«Заказ №N» орнына форма «573 Новогодний фотостенд Заказ №N» көрсетеді: тек әріптер, сандар және бос орындар. Қосқаннан кейін бір төлем сілтемесін ашыңыз: форма «Ошибка подписи» деп жазса, белгіні алып тастаңыз.",
  "settings.stripe.title": "Шетелдік карта: Stripe",
  "settings.stripe.intro":
    "Stripe кабинетінде (Developers → Webhooks) checkout.session.completed және checkout.session.async_payment_succeeded оқиғалары бар вебхук қосыңыз, мекенжайы:",
  "settings.stripe.enabled": "Шетелдік картамен және PayPal арқылы төлем қабылдау",
  "settings.stripe.secretKey": "Құпия кілт (sk_…)",
  "settings.stripe.webhookSecret": "Вебхук құпиясы (whsec_…)",
  "settings.kaspi.title": "Kaspi: ApiPay",
  "settings.kaspi.intro":
    "Ботта, Instagram мен WhatsApp-та «Kaspi арқылы төлеу» батырмасы: сатып алушы Kaspi қосымшасында төлейді, ақша сіздің Kaspi Pay-ға түседі, тапсырыс өзі расталып, беріледі. ApiPay-де кассирі қосылған ұйымыңыз қажет. ApiPay кабинетінде (Баптаулар → API кілттері) вебхук мекенжайын көрсетіңіз:",
  "settings.kaspi.enabled": "Kaspi арқылы төлем қабылдау",
  "settings.kaspi.apiKey": "API кілті (X-API-Key)",
  "settings.kaspi.webhookSecret": "Вебхук құпиясы",
  "settings.kaspi.testMode":
    "Тест режимі (ApiPay құмсалғышы: сілтемелер жалған, тест төлемдері есептеледі)",
  "settings.rk.introResult": "Robokassa жеке кабинетінде Result URL көрсетіңіз:",
  "settings.rk.introSuccess": ", Success URL",
  "settings.rk.introFail": ", Fail URL",
  "settings.rk.introTail": ", POST әдісі, MD5 алгоритмі.",
  "settings.rk.enable": "Картамен төлеуді қосу",
  "settings.rk.test": "Тест режимі",
  "settings.rk.pass1": "Құпиясөз #1 (жұмыс)",
  "settings.rk.pass2": "Құпиясөз #2 (жұмыс)",
  "settings.rk.pass1Test": "Тест құпиясөзі #1",
  "settings.rk.region": "Касса елі",
  "settings.rk.regionKz": "Қазақстан (robokassa.kz, теңге)",
  "settings.rk.regionRu": "Ресей (robokassa.ru, рубль)",
  "settings.rk.regionHint":
    "Касса өз валютасында есептен шығарады: картамен төлем тек теңгедегі (Қазақстан) немесе рубльдегі (Ресей) тапсырыстарға көрсетіледі.",
  "settings.rk.receipt": "54-ФЗ чегін жіберу (Robokassa онлайн-кассасы)",
  "settings.rk.sno": "Салық салу жүйесі",
  "settings.rk.snoAccount": "Жеке кабинеттегідей",
  "settings.rk.tax": "ҚҚС",
  "settings.rk.receiptHint":
    "Чекке тапсырыс позициялары мен жеткізу кіреді; жеңілдік позицияларға бөлінеді, чек сомасы төлем сомасына тең. Курс пен цифрлық тауар — қызмет, физикалық — тауар.",
  "settings.rk.pass2Test": "Тест құпиясөзі #2",
  "settings.ss.title": "Каталог бойынша ақылды іздеу",
  "settings.ss.intro":
    "Боттағы, Instagram мен WhatsApp-тағы және витринадағы мәтіндік іздеу алдымен тілдік модель арқылы мағынасы бойынша тауар таңдайды — мысалы, «бес жасар балаға туған күнге бірдеңе». Іздеу өшірулі, баланс бос, күндік шек таусылған немесе шақыру сәтсіз болса, кәдімгі сөз бойынша іздеу қалады. Әр шақыру ақша тұрады және төменде есепке алынады; шектеу — ботқа күніне 200 шақыру және бір сатып алушыдан 45 секундта бір реттен жиі емес.",
  "settings.ss.noKey":
    "Платформада Anthropic кілті берілмеген — оператор оны қосқанша іздеу жұмыс істемейді.",
  "settings.ss.enable": "Ақылды іздеуді қосу",
  "settings.ss.on": "Қосулы",
  "settings.ss.off": "Өшірулі",
  "settings.ss.todayCalls": "Бүгінгі шақырулар",
  "settings.ss.todaySpend": "Бүгінгі шығын",
  "settings.ss.totalSpend": "Жалпы шығын",
  "settings.ss.spendFor": "{n} шақыруға ${usd}",
  "settings.ss.lastError": "Соңғы қате: {error}",
  "settings.ocr.title": "Чектерді тану",
  "settings.weekly.title": "Апталық есеп",
  "settings.weekly.intro":
    "Дүйсенбі сайын 9:00-де дүкен боты өткен аптаның қорытындысын жібереді: түсім, төлем мен беру жылдамдығы, қайта оралған сатып алушылар, «не өзгерді» деген бір жол, сатып алушы воронкасы, үздік арна және топ тауарлар. Есеп әкімшілік тілінде келеді.",
  "settings.weekly.on": "Қосулы",
  "settings.weekly.off": "Өшірулі",
  "settings.weekly.noSales":
    "Қосулы тауарларыңыз болмаса, есеп жіберілмейді: онда тек нөлдер болар еді.",
  "settings.autoV3.title": "Жаңа автохабарламалар",
  "settings.autoV3.intro":
    "Тапсырыс берілгеннен кейін бірнеше күннен соң баға сұрау, «акция ертең аяқталады» еске салуы және Instagram мен WhatsApp-тағы себет туралы еске салу. Тек дүкен жаза алатын сатып алушыларға жіберіледі және тәулігіне бір маркетингтік хабарлама лимитіне кіреді. Сағат сайын «Тауар пайда болды» хабарламасын да жібереді: күту тізіміндегі, бірақ хабарлама бірден жетпегендерге (уақыт жетпеді немесе тәулік ішінде маркетингтік хабарлама болды). Өшірулі болса, сатып алушыларға жіберілмейді. Әр функция өз модуліне де байланысты.",
  "settings.autoV3.on": "Қосулы",
  "settings.autoV3.off": "Өшірулі",
  "settings.svcNotice.title": "Instagram және WhatsApp қызметтік хабарламалары",
  "settings.svcNotice.intro":
    "Бұл хабарламаларды бот Telegram-ға жібереді. Кедергі келтіретіндерін өшіріңіз: сатып алушыларға ештеңе өзгермейді, бот бұрынғыдай жұмыс істейді. Тапсырыстар, чектер, шағымдар мен сатып алушылардың сұрақтары бұған кірмейді, олар «Хабарламалар» бөлімінде бапталады. Соңғы ауыстырғыш хабарлама емес: ол бот сатып алушының жіберген нөміріне жауап беретінін шешеді.",
  "settings.svcNotice.photo": "Сатып алушы фото жіберді, бірақ төлем күтіп тұрған тапсырыс жоқ",
  "settings.svcNotice.pause": "Диалогта бот үзілісте: сіз сатып алушыға өзіңіз жауап бердіңіз",
  "settings.svcNotice.phone": "Сатып алушы хат алмасуда телефон нөмірін жіберді",
  "settings.svcNotice.phoneReply":
    "Бот нөмірге «Нөміріңізді жазып алдым» деп жауап береді (хат оқылған болып белгіленеді, нөмірді байқамай қалу оңай)",
  "settings.print3d.title": "3D-басып шығару студиясы: тапсырыстар кестесі",
  "settings.print3d.intro":
    "Тапсырыстарды Google Кестеге енгізіңіз. Бот клиент сұрақтарын жұмыс тобына жібереді. Топта хабарламаға жауап берсеңіз, бот жауабыңызды клиентке жібереді.",
  "settings.print3d.sheet": "Google Кестеге сілтеме",
  "settings.print3d.sheetHint":
    "Қолжетімділік: «Сілтемесі бар барлығы», оқырман. Бағандар: Номер, Имя, Телефон, Заказ, Срок, Сумма, Фото, Статус; Номер мен Заказ міндетті. Фото — ашық қолжетімді Google Диск сілтемесі.",
  "settings.print3d.badLink": "https://docs.google.com/spreadsheets/… түріндегі сілтеме керек",
  "settings.print3d.auto": "Тапсырысты телефон нөмірі бойынша автоматты растау",
  "settings.print3d.autoHint":
    "Бот кестені минут сайын тексереді. Клиент Telegram арқылы өз нөмірін бір рет жібереді. Жұмыс тобын көрсетіп, фото сілтемесін қосыңыз. Режимді қосқанда, жіберу белгісі жоқ бұрынғы жолдар да өңделеді.",
  "settings.print3d.ready": "Клиентке «тапсырыс дайын» деп жазу",
  "settings.print3d.readyHint":
    "«Статус» бағанында «готово» пайда болғанда, клиент ботқа бұрын жазған болса, бот оған бір рет жазады.",
  "settings.print3d.group": "Telegram жұмыс тобының ID-і",
  "settings.print3d.groupHint":
    "Ботты жұмыс тобына қосып, топтың ID-ін жазыңыз. Топтың ID-і минустан басталады, мысалы -1001234567890.",
  "settings.print3d.search": "Бөлім немесе баптау…",
  "settings.print3d.overview.title": "Студия тапсырыстары",
  "settings.print3d.overview.hint":
    "Тапсырыстарды Google Кестеге жазыңыз. Фотосы бар карточкалар мен клиент сұрақтары Telegram жұмыс тобына келеді.",
  "settings.print3d.overview.set": "Бапталған",
  "settings.print3d.overview.unset": "Бапталмаған",
  "settings.print3d.overview.openSheet": "Тапсырыстар кестесін ашу",
  "settings.print3d.overview.openBot": "Ботты ашу",
  "settings.payRemind.title": "Төлем туралы еске салу",
  "settings.payRemind.intro":
    "Боттағы, Instagram немесе WhatsApp-тағы тапсырыс төленбесе, бот сатып алушыға соманы мен деректемелерді бір рет еске салады. Instagram мен WhatsApp-та — сатып алушы соңғы тәулікте дүкенге жазған болса ғана.",
  "settings.payRemind.off": "Еске салмау",
  "settings.payRemindHold.label": "Даулы тапсырыстар бойынша еске салмау",
  "settings.payRemindHold.hint":
    "Сатып алушыда ашық өтініш болса (басқа тауар туралы сұраған, чекті сізге тікелей жіберген) немесе осы тапсырыстан кейін басқасын рәсімдесе, бот төлем туралы еске салмайды. Сізге хабар келеді: тапсырысты болдырмаңыз немесе төлемді растаңыз.",
  "settings.payRemind.after": "Рәсімдегеннен кейін {n} сағ",
  "settings.chatExpire.label": "Чаттағы төленбеген тапсырыстарды болдырмау",
  "settings.chatExpire.off": "Болдырмау",
  "settings.chatExpire.after": "Рәсімдегеннен кейін {n} сағ",
  "settings.chatExpire.hint":
    "Боттан, Instagram немесе WhatsApp-тан түскен чексіз әрі төленбеген тапсырыс таңдалған уақыттан кейін болдырылмайды, тауар қоймаға қайтады, ұпайлар мен промокод сатып алушыға қайтарылады. Сатып алушыға хабар жіберілмейді. Қосқанға дейін рәсімделген тапсырыстар болдырылмайды. Әдепкіде өшірулі.",
  "settings.emailAsk.title": "Төлемнен кейін пошта (Instagram)",
  "settings.emailAsk.intro":
    "Материалдар әрдайым хат алмасуға келеді. Қосулы — чектен кейін бот поштаны сұрап, көшірмесін соған жібереді. Өшірулі — сұрамайды; сатып алушы өзі «поштаға» десе, бот мекенжайды сұрап, хат жібереді.",
  "settings.emailAsk.label": "Чектен кейін поштаны сұрау",
  "settings.emailOptional.label": "Пошта қалауы бойынша",
  "settings.emailOptional.hint":
    "Пошта туралы сұраққа сатып алушы «вацап», «осында», «инстаграмға», «керек емес» деп жауап берсе — бот бір рет файлдар чек тексерілгеннен кейін хат алмасуға келетінін жазады да, поштаны қайта сұрамайды. Мекенжайды бәрібір жазса, ол сақталады.",
  "settings.receiptText.title": "Мәтінмен чек",
  "settings.receiptText.intro":
    "Kaspi кейде скриншот жасатпайды, сонда сатып алушы чек мәтінін қояды: «Оплата совершена 800 ₸ … № чека QR…» немесе банк хабарламасы «Покупка: 1 700 ₸, ИП …». Қосулы — бот мұндай мәтінді чек ретінде қабылдайды (бұл «төледім» деген әңгіме емес, чек екенін ЖИ шешеді): «Чекті қабылдадым, тексеруге жіберемін» деп жауап береді, ал тапсырыс сізге чек мәтінімен расталуға келеді, фото сияқты. Автотексеру мәтінді оқымайды: ақшаның түскенін өзіңіз тексеріңіз.",
  "settings.receiptText.label": "Чекті мәтінмен қабылдау",
  "settings.payChat.title": "Хат алмасудағы төлем мен чектер",
  "settings.payChat.intro":
    "Instagram және WhatsApp. Сатып алушының не жазғанын («өтпей жатыр», «скриншот жүктелмейді») сөздер тізімі емес, ЖИ түсінеді. Хабарлама әрдайым «Чатта» қалады. Жауап мәтіндері «Баптаулар → Бот мәтіні → Instagram» ішінде өзгертіледі.",
  "settings.payChat.failedLabel": "Сатып алушы төлем өтпегенін жазса, чекті қабылдамау",
  "settings.payChat.failedHint":
    "«Өтпей жатыр» деген жазуы бар фото немесе фото мен артынша «Өтпей жатыр» — чек емес. Бот «Төлем өтпеген сияқты. Қайта төлеп көріңіз немесе қай банк екенін жазыңыз» деп жауап береді, тапсырыс «төлемді күтуде» күйінде қалады, сұрақ сізге келеді. Чек жазылып үлгерсе (15 минуттан ерте емес), ол алынып тасталады және сізге хабарлама келеді. Кейін сатып алушы қалай төлеуді сұраса немесе банкін атаса, бот төлем қадамын (деректемелер не сілтеме) қайта жібереді — жарты сағатта бір реттен жиі емес.",
  "settings.payChat.offerLabel": "Скриншот жіберілмесе, чекті мәтінмен ұсыну",
  "settings.payChat.offerHint":
    "Сатып алушы «скриншот жүктелмейді», «чекті ватсапқа жіберуге бола ма?» деп жазады — бот бір тапсырысқа бір рет чек мәтінін операция нөмірі мен сомасымен осында көшіріп жіберуді ұсынады. «Чекті мәтінмен қабылдау» қосулы болғанда жұмыс істейді. Келесі осындай хабарламалар сізге келеді.",
  "settings.payChat.numberLabel": "Тапсырыстан кейін бірден тауар нөмірі — алдымен тапсырыс туралы",
  "settings.payChat.numberHint":
    "Төленбеген тапсырыстан кейінгі алғашқы 30 минутта сатып алушы «3» деп жазады — бот 003 тауарын ашпайды, «#N тапсырыс төлемді күтуде. Тоқтату үшін «Отмена» деп жазыңыз. Басқа тауар керек болса — нөмірін тағы жіберіңіз» деп жауап береді. Бір тапсырысқа бір рет.",
  "settings.payChat.resendLabel": "14 күннен асқан тапсырысты қайта жіберер алдында сұрау",
  "settings.payChat.resendHint":
    "Сатып алушы пошта жіберді немесе материалдарды жіберуді сұрайды, ал соңғы тапсырысына 14 күннен асқан. Бот «Соңғы тапсырысыңыз — №N, 10.09 (…). Қайта жіберейін бе? «Иә» деп жауап беріңіз» деп сұрайды және тек «иә» дегеннен кейін жібереді. Басқа жауап сізге келеді.",
  "settings.triage.title": "Сұрақсыз хабарламалар және басқа елдерден төлем",
  "settings.triage.intro":
    "Direct немесе WhatsApp-қа қандай хабарлама келгенін сөздер тізімі емес, ЖИ түсінеді. Хабарлама әрдайым «Чатта» қалады. Талдау дүкеннің ЖИ-балансын жұмсайды (бір хабарламаға центтің бір бөлігі); баланс біткенде хабарламалар бұрынғыдай сізге келеді.",
  "settings.triage.keepUnreadLabel": "Қарапайым хабарламаларға жауап бермеу",
  "settings.triage.keepUnreadHint":
    "Бот тапсырысқа қатысы жоқ хабарламаларға жауап бермейді: басқа елден төлем туралы сұрақтар, «қалай алуға болады?», «бірнеше материал бір чекпен бола ма?», ботта жоқ материалдың атауы. Сұрақ сізге өтініш болып келеді, ал Instagram-дағы диалог оқылмаған болып қалады — боттың кез келген жауабы оны оқылды деп белгілер еді. Батырмаларды, материал кодтарын, тапсырыс пен чекті бот бұрынғыдай жүргізеді. Бұл кезде төмендегі ауыстырғыштар әрекет етпейді.",
  "settings.triage.chatterLabel": "«Рақмет», эмодзи және «+» үшін өтініш ашпау",
  "settings.triage.chatterHint":
    "«Рақмет! 🌹», «Браво!», «🔥», «+», «Жазылдым» сұрақ пен өтінішсіз — бот үндемейді, өтініш ашылмайды. Тапсырыс берілгеннен кейін «рақмет» десе, бот бұрынғыдай «Рақмет сөзіне жауап» мәтінімен бір рет жауап береді. «Рақмет, қашан келеді?» — бұл сұрақ, ол сізге келеді.",
  "settings.triage.foreignLabel": "Басқа елдерден төлем туралы жауап беру",
  "settings.triage.foreignHint":
    "Сатып алушы сізде төлем тәсілі жоқ елден қалай төлеуге болатынын сұрайды («Беларусь рублімен бола ма?», «Өзбекстаннанмын, қалай төлеймін?»). Бот тәулігіне бір рет ол жерден төлем қосылып жатқанын және сіз жазатыныңызды айтады, ал сұрақ сізге өтініш болып келеді. Мәтін — «Баптаулар → Бот мәтіні → Instagram → Басқа елден төлеу». Ресей бұған кірмейді: оның өз төлемі бар.",
  "settings.triage.kaspiForeign":
    "Осындай елдің сатып алушысы Kaspi аударымын таңдап, «Болмайды» деп жазса — бот бір тапсырысқа бір рет Kaspi тек Қазақстан карталарын қабылдайтынын және оның елінен төлем қосылып жатқанын айтады, банкті сұрамайды. Мәтін — «Бот мәтіні → Instagram → Басқа елден Kaspi».",
  "settings.triage.howToBuyLabel":
    "«Купить» түймесінен кейін «қалай алуға болады?» сұрағына жауап беру",
  "settings.triage.howToBuyHint":
    "Сатып алушы «Купить» түймесі бар хабарлама алып, «Қалай алуға болады?», «қалай тапсырыс беремін?» деп сұрайды, ал тапсырыс әлі жоқ. Бот «Материалды алу үшін хабарламадағы «Купить» түймесін басыңыз» деп жауап беріп, түймені қайта жібереді, 30 минутта бір реттен жиі емес. Тапсырыс төлемді күтіп тұрғанда бот бұлай жауап бермейді. Мәтін — «Бот мәтіні → Instagram → Материалды қалай алуға болады».",
  "settings.triage.severalLabel": "«Бірнеше материал бір чекпен бола ма?» сұрағына жауап беру",
  "settings.triage.severalHint":
    "Сатып алушы бірнеше материалды бір тапсырыспен немесе бір чекпен сатып алуға не төлеуге бола ма деп сұрайды («Осы 2 материалды бір чекпен алуға бола ма?»). Бот тәулігіне бір рет сұрақ сізде екенін және сіз жазатыныңызды айтады, ал сұрақ сізге өтініш болып келеді. Мәтін — «Бот мәтіні → Instagram → Бірнеше материал бір чекпен».",
  "settings.triage.requestLabel": "Ботта жоқ материал атауына жауап беру",
  "settings.triage.requestHint":
    "Сатып алушы материал атауын жазады, ал мұндай атаумен ереже не тауар жоқ («Классный уголок», «Материал для доски»). Бұл материал сұрау екенін ЖИ түсінеді. Бот тәулігіне бір рет сұрақ сізде екенін айтып, «Каталог» түймесін жібереді; сұрақ сізге өтініш болып келеді, қайталаулар сол өтінішке жауапсыз түседі. Мәтін — «Бот мәтіні → Instagram → Ботта жоқ материал».",
  "settings.triage.foreignOrder":
    "Сатып алушы осындай елден екенін айтып, «Купить» түймесін басса, бот тапсырысты рәсімдейді, бірақ Kaspi мен РФ картасын көрсетпейді: тапсырыс нөмірін және қалай төлеу керегін сіз жазатыныңызды айтады, сұрақ сізге өтініш болып келеді. Мәтін — «Бот мәтіні → Instagram → Төлемі жоқ елден тапсырыс».",
  "settings.ocr.intro":
    "Ботқа жіберілген чекті ЖИ оқиды: сома, валюта, күні, операция нөмірі, алушы. Бот оны тапсырыспен, деректемелермен және бұрынғы чектермен салыстырып, хабарламада және тапсырыс картасында жазады: «сәйкес», себептерімен «күмәнді» (түзету іздері, «өңделуде», чек тапсырыстан бұрын) немесе «қайталау». Төлемсіз немесе төлем қатесі бар скринді бот қайта жіберуді сұрайды. Чекті банк растамайды — ақшаның түскенін өз банкіңізден қараңыз. Құны — ЖИ балансынан 1000 чекке шамамен $1.",
  "settings.ocr.noKey":
    "Платформада ЖИ кілті берілмеген — оператор оны қосқанша чектер қолмен тексеруге кетеді.",
  "settings.ocr.auto": "Чектерді автотексеру",
  "settings.ocr.on": "Автотексеру қосулы",
  "settings.ocr.off": "Өшірулі — өзіңіз тексересіз",
  "settings.ocr.deliver": "Чек сәйкес келсе, тапсырысты бірден беру",
  "settings.ocr.deliverOn": "Сәйкес чек тапсырысты сіздің батырмаңызсыз өзі береді",
  "settings.ocr.deliverOff": "Өшірулі — сіз батырмамен растайсыз, бот тек кеңес береді",
  "settings.watermark.title": "PDF-ті қайта сатудан қорғау",
  "settings.watermark.intro":
    "Берілетін PDF-тің әр бетіне кім сатып алғаны жазылады: латынша аты, @логин немесе пошта және тапсырыс нөмірі. Каталогтағы түпнұсқа өзгермейді.",
  "settings.watermark.switch": "PDF-тегі су таңбасы",
  "settings.watermark.on": "Қосулы",
  "settings.watermark.off": "Өшірулі",
  "settings.courseInBot.title": "Курс ботта",
  "settings.courseInBot.intro":
    "Оқушы курсты ботпен чатта өтеді: төлемнен кейін «Курс ашылды ✅» хабары «▶️ 1-сабақты бастау» батырмасымен келеді, әр сабақтың астында — «Келесі сабақ →», егер ол ашық болса. Курс бетіне сілтеме «Сайтта ашу» батырмасы болып қалады.",
  "settings.courseInBot.switch": "Курсты ботта өту",
  "settings.courseInBot.on": "Қосулы",
  "settings.courseInBot.off": "Өшірулі — төлемнен кейін курс бетіне сілтеме келеді",
  "settings.lessonsByBot.intro":
    "Сатушы өз ботына жеке хабарламамен бейне (2 ГБ дейін) немесе бейне сілтемесін сабақ атауы жазылған жазумен жібереді, мысалы «1.2 Материалдар», — бот сабақты курстың соңына қосады. Бар сабақтың нөмірі бар жазу («1.1») бейнені сол сабаққа, соңғы сабақтың жазуымен бірдей жазу да соған қосады. Оқушы бейнені тікелей чатта алады, бөлісуге болмайды. Курс бірнешеу болып, нөмір көмектеспесе, бот қайсысына екенін сұрайды. Жауапта «Сабақты көру» және «Бұл бейнені алып тастау» батырмалары бар. Сатып алушылар мұны көрмейді.",
  "settings.lessonsByBot.switch": "Сабақтарды ботқа хабарламамен қосу",
  "settings.lessonsByBot.off": "Өшірулі — сабақтар тек панельде қосылады",
  "settings.proofEta.intro":
    "Оқушы чек жібергенде бот оны кім және қашан тексеретінін жазады: «Айс оны бүгін 20:00 дейін тексереді» — «Бот мәтіндеріндегі» жұмыс уақыты бойынша (жоқ болса — уақытсыз) — және жауап осы чатқа келетінін айтады. Өшірулі — «Сатушының растауын күтіңіз».",
  "settings.proofEta.switch": "Чекті кім және қашан тексеретінін жазу",
  "settings.proofEta.off": "Өшірулі — «Сатушының растауын күтіңіз»",
  "settings.proofEta.checker": "Чекті кім тексереді",
  "settings.proofEta.checkerHint": "Сатып алушыға арналған мәтіндегі есім. Бос болса — «Сатушы».",
  "settings.proofEta.save": "Есімді сақтау",
  "settings.ocr.month": "Осы айда танылды",
  "settings.ocr.total": "Барлығы",
  "settings.team.title": "Команда",
  "settings.team.add": "+ Пайдаланушы",
  "settings.team.intro":
    "Менеджер тапсырыстарды, тауарларды, сатып алушыларды, чат пен хабарламаларды жүргізеді; «қарау» — тек қарайды және жүктеп алады. Баптаулар, төлем, модульдер мен команда — тек иесінде. Кім не істегені тапсырыс тарихында көрінеді.",
  "settings.team.loading": "Жүктелуде…",
  "settings.team.onlyYou": "Әзірге тек сіз.",
  "settings.team.deleteConfirm": "{username} пайдаланушысын жою керек пе? Ол енді кіре алмайды.",
  "settings.team.username": "Логин",
  "settings.team.usernameHint": "латын әріптері, цифрлар, «_», кемінде 3 таңба",
  "settings.team.name": "Аты",
  "settings.team.role": "Рөлі",
  "settings.team.roleManager": "Менеджер — тапсырыстар, тауарлар, чат, хабарламалар",
  "settings.team.roleAdmin":
    "Әкімші — тариф, төлемдер, команда және дүкенді жоюдан басқасының бәрі",
  "settings.team.roleViewer": "Қарау — тек қарау және жүктеп алу",
  "settings.team.roleAccountant":
    "Бухгалтер — тапсырыстар, төлемдер, чектер, түсім және сатып алушы байланыстарынсыз тапсырыстарды жүктеу",
  "settings.team.newPassword": "Жаңа құпиясөз (бос — өзгертпеу)",
  "settings.team.password": "Құпиясөз",
  "settings.team.passwordHint": "кемінде 8 таңба",
  "settings.team.invite": "Сілтеме арқылы шақыру",
  "settings.team.inviteIntro":
    "Адам сіздің сілтемеңіз арқылы логин мен құпиясөзді өзі ойлап табады. Сілтеме бір рет жұмыс істейді және 7 күн әрекет етеді.",
  "settings.team.inviteCreate": "Сілтеме жасау",
  "settings.team.inviteLinkOnce":
    "Сілтеме бір рет көрсетіледі — оны адамға жіберіңіз. Ол бір рет жұмыс істейді және {date} дейін әрекет етеді.",
  "settings.team.inviteCopy": "Көшіру",
  "settings.team.inviteCopied": "Көшірілді",
  "settings.team.invitePending": "Жауап күтуде",
  "settings.team.inviteRevoke": "Кері қайтару",
  "settings.team.inviteRevokeConfirm": "Шақыруды кері қайтару керек пе? Сілтеме жұмыс істемейді.",
  "settings.team.inviteUntil": "{date} дейін",
  "settings.team.journal": "Журнал",
  "staffInvite.title": "Командаға шақыру",
  "staffInvite.intro": "«{shop}» дүкені сізді командаға шақырады, рөлі: {role}.",
  "staffInvite.username": "Логин",
  "staffInvite.name": "Аты",
  "staffInvite.password": "Құпиясөз",
  "staffInvite.passwordHint": "кемінде 8 таңба",
  "staffInvite.submit": "Қабылдап, кіру жасау",
  "staffInvite.invalid":
    "Сілтеме жарамсыз: мерзімі өткен, қолданылған немесе кері қайтарылған. Иесінен жаңасын жіберуін сұраңыз.",
  "staffInvite.done": "Дайын. Енді өз логиніңізбен кіріңіз.",
  "staffInvite.login": "Кіру",
  "settings.api.scope": "Кілт құқықтары",
  "settings.api.scopeWrite": "Тауарларды оқу және өзгерту (қалдық, баға)",
  "settings.api.scopeRead": "Тек оқу",
  "settings.api.scopeReadOn": "Құқықтары: тек оқу.",
  "settings.api.scopeWriteOn": "Құқықтары: оқу және тауарларды өзгерту.",
};

export const en: SectionDict<typeof ru> = {
  "settings.title": "Payment and settings",
  "settings.saved": "Saved",
  "settings.name": "Name",
  "settings.order": "Order",
  "settings.off": "off",
  "settings.shop.title": "Shop",
  "settings.shop.name": "Name in the bot",
  "settings.shop.adminChatId": "Telegram ID for order notifications",
  "settings.shop.adminChatIdHint":
    "Comma-separated. A group ID works too. The owner{owner} always gets them. Find your own ID with the /id command in the bot.",
  "settings.shop.contactLink": "“Contact the seller” link",
  "settings.shop.loyaltyPercent": "Points per purchase, % of order total",
  "settings.shop.loyaltyHint":
    "Credited after delivery; 1 point = 1 currency unit when paying for the next order.",
  "settings.shop.loyaltyMaxRedeem": "Pay with points at most, % of order total",
  "settings.shop.loyaltyMaxRedeemHint":
    "100 means points can cover the whole order. The buyer pays the rest as usual; receipts and Robokassa check the amount after points.",
  "settings.shop.langTiming": "Material language",
  "settings.shop.langTimingHint":
    "Before checkout the customer can take “all languages” — the item costs ×N by the number of product languages. On delivery Telegram asks the language with a button per item; Instagram and WhatsApp receive all languages.",
  "settings.shop.langDuring": "Ask on delivery",
  "settings.shop.langBefore": "Ask before checkout (priced for all languages)",
  "settings.shop.instruction": "Instruction text for the customer",
  "settings.shop.deliveryNote": "Note in the delivery message (Instagram, WhatsApp)",
  "settings.shop.deliveryNoteHint":
    "The last paragraph of the “order delivered” message in Direct and WhatsApp, for example: “If you didn’t download the files in time, resending is paid”. If empty, a default note about checking the Spam folder is added (in Russian).",
  "settings.shop.currency": "Shop currency",
  "settings.shop.currencyHint": "Default for new products, payment details and the storefront.",
  "settings.shop.timezone": "Time zone",
  "settings.shop.timezoneHint": "Fulfillment dates, reminders and exports use this zone.",
  "settings.shop.timezoneDefault": "same as the platform (Almaty)",
  "settings.shop.tagline": "Storefront tagline",
  "settings.shop.taglineHint":
    "One line under the shop name on the storefront; empty — taken from “About the seller”.",
  "settings.shop.accent": "Storefront color",
  "settings.shop.accentHint":
    "Buttons and accents on the /s/… storefront; unchecked — platform color.",
  "settings.shop.webCheckout": "Checkout on the website",
  "settings.shop.tgLogin": "Buyer login with Telegram on the storefront",
  "settings.shop.tgLoginHint":
    "Orders from the website and the bot will meet in one buyer card. First send /setdomain to @BotFather, choose the shop bot and enter the storefront address (for example, www.frogflow.tech). Without it the Telegram button shows “Bot domain invalid”. Works together with website checkout.",
  "settings.shop.webCheckoutHint":
    "Buyers pay for digital goods right on the storefront using the country payment details and upload a receipt; materials open on the order page.",
  "settings.pay.title": "Payment methods by country",
  "settings.pay.addCountry": "+ Country",
  "settings.pay.intro":
    "The customer picks a country, sees the payment details and QR, and sends a receipt. The first country in the list is the home one: prices are calculated by it until the customer's country is known.",
  "settings.pay.deleteConfirm": "Delete this payment method?",
  "settings.pay.empty": "No countries yet — customers won't be able to place an order.",
  "settings.pay.countryCode": "Country code",
  "settings.pay.countryPlaceholder": "Kazakhstan",
  "settings.pay.currency": "Currency",
  "settings.pay.instructions": "Payment details and instructions",
  "settings.pay.instructionsHint": "The customer sees this text after checkout.",
  "settings.pay.qr": "QR code (image)",
  "settings.pay.qrReplace": "Replace",
  "settings.pay.qrUpload": "Upload",
  "settings.pay.qrRemove": "Remove",
  "settings.pay.active": "Active",
  "settings.pay.allPrices": "Prices in all payment currencies",
  "settings.pay.allPricesHint":
    "The product card in Telegram, Instagram and WhatsApp shows the price in each payment currency, e.g. “1500 ₸ / 490 ₽”. The buyer picks the country when paying for a digital order and sees the amount in its currency. Requires the Multi-currency module and 2–3 different payment currencies; otherwise one price is shown.",
  "settings.tg.title": "Telegram bot",
  "settings.tg.connected": "Bot @{username} connected, webhook set.",
  "settings.tg.webhookFailed": "Token accepted, but the webhook was not set: {error}",
  "settings.tg.unknown": "unknown",
  "settings.tg.working": "@{username} is working",
  "settings.tg.checkWebhook": "@{username} · check the webhook",
  "settings.tg.tokenDead": "@{username} · token no longer works",
  "settings.tg.tokenDeadHint":
    "Telegram no longer accepts this token. Get a new one from @BotFather and paste it above.",
  "settings.tg.botFallback": "bot",
  "settings.tg.notConnected": "not connected",
  "settings.tg.step1Before": "In Telegram, open",
  "settings.tg.step1Middle": ", send",
  "settings.tg.step1After": " and pick a name.",
  "settings.tg.step2Before": "Copy the token that looks like",
  "settings.tg.step2After": "and paste it below. The platform handles the rest.",
  "settings.tg.tokenNew": "New token, if you changed the bot",
  "settings.tg.tokenPlaceholder": "Token from BotFather",
  "settings.tg.replace": "Replace",
  "settings.tg.connect": "Connect",
  "settings.tg.webhookNow": "Current webhook: {url}.",
  "settings.tg.webhookNone": "not set",
  "settings.tg.legacy":
    "The shop is served by the old platform — paste the token again to move it here.",
  "settings.tg.reinstall": "Paste the token again to reinstall it.",
  "settings.tg.secondBot.title": "Link button to a second bot",
  "settings.tg.secondBot.hint":
    "Adds a custom button to this bot's bottom menu linking to another bot (e.g. subscriptions) or any URL.",
  "settings.tg.secondBot.label": "Menu button label",
  "settings.tg.secondBot.labelPlaceholder": "📅 Grade subscriptions",
  "settings.tg.secondBot.url": "Second bot or link",
  "settings.tg.secondBot.urlHint": "For example, @aa_teach_sub_bot or https://t.me/...",
  "settings.tg.secondBot.text": "Message shown before opening",
  "settings.tg.secondBot.textPlaceholder":
    "Weekly learning materials by grade — open our subscription bot using the button below:",
  "settings.tg.checkBot": "Check the bot",
  "settings.tg.repair": "Fix it",
  "settings.tg.checkOk": "All good: the bot is ready to receive messages.",
  "settings.tg.skip.not_v2": "The shop is served by the old platform — nothing to check.",
  "settings.tg.skip.no_token": "No bot connected — paste the token first.",
  "settings.tg.repairFailed.telegram": "Telegram did not accept the installation: {reason}",
  "settings.tg.repairFailed.unknown": "Installation failed — try again later.",
  "settings.tg.check.token.ok": "The token works: @{username}.",
  "settings.tg.check.token.dead":
    "The token is invalid: Telegram rejects it. Paste a new token from BotFather.",
  "settings.tg.check.token.noReply": "Telegram did not answer — try the check again later.",
  "settings.tg.check.webhook.ok":
    "The webhook points to our address, updates in the queue: {pending}.",
  "settings.tg.check.webhook.none":
    "No webhook is set, so the bot gets no messages. Press “Fix it”.",
  "settings.tg.check.webhook.foreign":
    "The webhook points to another address ({host}), so messages do not come to us. “Fix it” will point it back to our address.",
  "settings.tg.check.webhook.error":
    "Telegram could not deliver an update: {error}. In the queue: {pending}.",
  "settings.tg.check.webhook.noReply":
    "Telegram did not answer about the webhook — try the check again later.",
  "settings.tg.check.updates.ok": "The required update types are enabled.",
  "settings.tg.check.updates.missing":
    "These update types are not enabled: {list}. “Fix it” will enable them.",
  "settings.tg.check.updates.needWebhook": "We will check once the webhook points to our address.",
  "settings.tg.check.updates.noReply":
    "Telegram did not answer about update types — try the check again later.",
  "settings.tg.check.commands.ok": "The bot command menu is set.",
  "settings.tg.check.commands.none": "The command menu is not set. “Fix it” will set it.",
  "settings.tg.check.commands.stale": "The command menu is out of date. “Fix it” will update it.",
  "settings.tg.check.commands.noReply":
    "Telegram did not answer about the command menu — try the check again later.",
  "settings.tg.check.late": "The check did not finish in time — run it again.",
  "settings.ch.title": "Instagram and WhatsApp",
  "settings.ch.syncedCount": "Accounts connected: {n}.",
  "settings.ch.syncedNone": "No accounts connected yet — finish authorisation and click “Refresh”.",
  "settings.ch.liveOne": "{n} account connected",
  "settings.ch.liveMany": "{n} accounts connected",
  "settings.ch.notConnected": "not connected",
  "settings.ch.intro":
    "The bot replies in Direct and WhatsApp, runs the catalog and orders, and hands complex questions to you in “Chat”. Click “Connect”, sign in to the account and grant permissions — the platform does the rest.",
  "settings.ch.notConfigured":
    "Messenger connection is not configured on the platform — once the operator adds it, the buttons will work.",
  "settings.ch.expired": "needs reconnecting",
  "settings.ch.working": "working",
  "settings.ch.account": "Account {id}",
  "settings.ch.byOperator": "connected by operator",
  "settings.dbot.title": "Autoresponder · {channel}",
  "settings.dbot.enabled": "on",
  "settings.dbot.intro":
    "How the bot behaves in this channel's conversations. Same settings as in the previous panel.",
  "settings.dbot.scope": "What to reply to",
  "settings.dbot.scope.purchases": "Orders only",
  "settings.dbot.scope.purchasesHint":
    "The bot replies only when it is addressed: “start”, “catalog” or your trigger word, a material code (#245 or a word from the product keywords, e.g. #kpp), buttons, a receipt for an order — and while the buyer is talking to it. It stays silent on ordinary messages, so the conversation stays unread and you can see in the app who needs a reply. Exception — replies from the “Messages without a question and payment from other countries” card: to keep the bot silent on those too, turn on “Don’t reply to ordinary messages” there.",
  "settings.dbot.scope.all": "All messages",
  "settings.dbot.scope.allHint": "The bot answers every message and forwards questions to you.",
  "settings.dbot.triggers": "Words customers use to call the bot",
  "settings.dbot.triggersHint":
    "Comma-separated. Built-in “catalog”, “cart” and “buy” always work.",
  "settings.dbot.triggersPlaceholder": "order, price list, want to buy",
  "settings.dbot.script": "Reply to a short or unclear message",
  "settings.dbot.scriptHint": "This text does not replace product search, cart or checkout.",
  "settings.dbot.scriptPlaceholder": "Leave empty to use the default reply.",
  "settings.dbot.features": "Available in chat",
  "settings.dbot.feature.catalog": "catalog",
  "settings.dbot.feature.search": "search by number",
  "settings.dbot.feature.cart": "cart",
  "settings.dbot.feature.checkout": "checkout",
  "settings.dbot.feature.express": "quick purchase from automation",
  "settings.dbot.feature.expressHint":
    "A «+» or the keyword under a reel places the order for the rule’s product right away: one message with the amount and payment buttons, no cart.",
  "settings.dbot.feature.buyButton": "«Buy» button in the AI consultant’s reply",
  "settings.dbot.feature.buyButtonHint":
    "When a buyer asks about a specific product, the consultant replies with a «Buy» button: tapping it places the order and sends payment right away.",
  "settings.dbot.feature.buyButtonPhoto": "product photo above the «Buy» button",
  "settings.dbot.feature.buyButtonPhotoHint":
    "The consultant’s first reply about a product arrives as one message: product photo, text and the «Buy» button. No suitable photo — no photo. Off by default.",
  "settings.dbot.feature.buyReminder": "reminder with the «Buy» button",
  "settings.dbot.feature.buyReminderHint":
    "Got the «Buy» button and silent for 3 hours — the bot sends the button once more, in the daytime and within a day of the buyer’s last message. Off by default.",
  "settings.dbot.feature.proofLock": "hide the catalog and cart after a receipt",
  "settings.dbot.feature.proofLockHint":
    "The buyer sent a receipt — until you confirm or reject the order (no longer than 7 days after the order), the bot here doesn’t open the catalog, cart or checkout and gives links to the shop’s Telegram bot and website instead, if there are any. Off by default.",
  "settings.dbot.ignoreExcluded":
    "Do not reply to numbers on the exclusion list (Broadcasts section)",
  "settings.dbot.notifyTemplate": "Template for messages outside the 24-hour window",
  "settings.dbot.sellerPause": "Bot pause after you reply by hand",
  "settings.dbot.sellerPauseHint":
    "You answered the buyer yourself in the Instagram or WhatsApp app — the bot stays quiet in that dialogue for this long. The “menu” and “cart” commands and button taps always work. The bot still accepts a receipt at the payment step during a pause.",
  "settings.dbot.introConsultant":
    "The AI consultant answers buyers in this channel. The switch, “What to answer”, commands and the in-chat shop do not affect it: its switch and its pause after a manager reply (in hours) are on the consultant page.",
  "settings.dbot.sellerPauseHintConsultant":
    "You replied to the buyer yourself from the Instagram or WhatsApp app — the bot stays silent in this dialogue for this long. The consultant also has its own pause in hours; while either is running, it stays silent.",
  "settings.dbot.openConsultant": "Open the consultant page",
  "settings.dbot.sellerPause.15": "15 minutes",
  "settings.dbot.sellerPause.30": "30 minutes",
  "settings.dbot.sellerPause.60": "1 hour",
  "settings.dbot.sellerPause.day": "Until the end of the day",
  "settings.dbot.notifyTemplateHint":
    "Name of an approved Meta template with one {{1}} parameter and the language after a colon. Without it the bot tries a utility send without a template.",
  "settings.notify.title": "Notifications",
  "settings.notify.intro":
    "What reaches you and where. Telegram goes to every recipient in “Telegram ID for notifications”; e-mail goes to the address below.",
  "settings.notify.col.event": "Event",
  "settings.notify.col.email": "E-mail",
  "settings.notify.kind.new_order": "New order and receipt",
  "settings.notify.kind.delivery_failure": "Material delivery failure",
  "settings.notify.kind.complaint": "Payment complaint",
  "settings.notify.kind.question": "Customer question, consultant lead",
  "settings.notify.kind.native_cart": "WhatsApp catalog cart",
  "settings.notify.kind.account": "Instagram or WhatsApp disconnected",
  "settings.notify.kind.fulfillment": "Pickup or delivery tomorrow",
  "settings.notify.kind.system": "Everything else (service)",
  "settings.notify.urgent": "urgent — arrives even in quiet hours, always in Telegram",
  "settings.notify.col.emailOff": "platform email not configured",
  "settings.notify.email": "E-mail for notifications",
  "settings.notify.emailHint": "Sent from the platform address.",
  "settings.notify.noMail": "E-mail sending is not configured on the platform — Telegram only.",
  "settings.notify.quiet": "Quiet hours",
  "settings.notify.quietHint":
    "Non-urgent items accumulate and arrive in the morning digest. Zone: {tz}.",
  "settings.notify.digest": "Morning digest",
  "settings.notify.digestHint":
    "Daily summary: orders, awaiting confirmation, undelivered and everything deferred overnight.",
  "settings.notify.digestAt": "send at",
  "settings.notify.check": "Check notifications",
  "settings.notify.checking": "Sending…",
  "settings.notify.checkHint":
    "Sends a test message to every recipient on every enabled channel and shows whether it arrived. These are real messages: check your phone.",
  "settings.notify.check.ok": "delivered",
  "settings.notify.check.blocked": "the recipient blocked the bot",
  "settings.notify.check.deactivated": "the Telegram account was deleted",
  "settings.notify.check.chat_not_found":
    "wrong chat: the recipient has not sent /start to the bot or the id is mistyped",
  "settings.notify.check.is_bot": "this is another bot's id, not a person's",
  "settings.notify.check.no_rights": "the bot has no right to write to this chat",
  "settings.notify.check.unauthorized": "the bot token is invalid",
  "settings.notify.check.rate_limit": "Telegram asks to wait — try again later",
  "settings.notify.check.no_answer":
    "Telegram did not answer: the message may have arrived, check your phone",
  "settings.notify.check.other": "not delivered",
  "settings.notify.check.no_recipients": "no recipients: add a Telegram ID in the shop settings",
  "settings.notify.check.no_bot": "the Telegram bot is not connected",
  "settings.notify.check.mail_off": "platform email is not configured — emails are not sent",
  "settings.notify.check.mail_no_address": "no email address set",
  "settings.notify.check.mail_failed": "the email was not sent",
  "settings.notify.check.push_none": "no devices with push enabled, or it did not arrive",
  "settings.notify.check.pushOk": "devices: {n}",
  "settings.notify.check.chTelegram": "Telegram",
  "settings.notify.check.chEmail": "Email",
  "settings.notify.check.chPush": "Admin push",
  "settings.dbot.nativeCatalogHint":
    "Meta catalog cart: for the bot to place such an order itself, set the product id, its number or the exact name from this panel as the Content ID in the Meta catalog.",
  "settings.ib.title": "Instagram quick questions",
  "settings.ib.enabled": "on",
  "settings.ib.intro":
    "Prompts a buyer sees when they first message you in Direct. A tap opens the catalog, orders, payment or a request to describe the question. Texts can be changed, up to 80 characters.",
  "settings.ib.kind.catalog": "Catalog",
  "settings.ib.kind.orders": "My orders",
  "settings.ib.kind.pay": "How to pay",
  "settings.ib.kind.contact": "Contact the seller",
  "settings.ib.needsShop":
    "The prompts lead into the Direct shop: they appear while the Instagram auto-reply is on, and «Catalog» and «How to pay» only while those parts of the shop are on.",
  "settings.ib.notApplied":
    "Saved, but Instagram has not accepted the prompts yet — we will retry automatically.",
  "settings.ch.connectInstagram": "Connect Instagram",
  "settings.ch.connectWhatsapp": "Connect WhatsApp",
  "settings.ch.refresh": "Refresh list",
  "settings.ch.disconnect": "Disconnect",
  "settings.ch.disconnectConfirm":
    "Disconnect {name}? The bot will stop replying and sending in this account, and it will be disconnected in Zernio too. Conversations, orders and customers stay. To bring the account back, connect it again.",
  "settings.ch.disconnected": "Account disconnected.",
  "settings.ch.updatedAt": "Updated {date}",
  "settings.ful.title": "Physical goods: fulfilment and payment",
  "settings.ful.pickup": "Pickup",
  "settings.ful.delivery": "Delivery",
  "settings.ful.paymentMode": "Payment for physical orders",
  "settings.ful.full": "Full prepayment by receipt",
  "settings.ful.deposit": "Deposit by receipt, balance on pickup",
  "settings.ful.onReceipt": "Payment on pickup, no receipt",
  "settings.ful.depositPercent": "Deposit, % of total",
  "settings.ful.slots": "Time slots",
  "settings.ful.slotsHint":
    "One per line: “10:00–12:00”. The customer picks a time after the date. Empty — date only.",
  "settings.ful.closedWeekdays": "Closed weekdays",
  "settings.ful.wd1": "Mon",
  "settings.ful.wd2": "Tue",
  "settings.ful.wd3": "Wed",
  "settings.ful.wd4": "Thu",
  "settings.ful.wd5": "Fri",
  "settings.ful.wd6": "Sat",
  "settings.ful.wd7": "Sun",
  "settings.ful.closedDates": "Closed dates",
  "settings.ful.closedDatesHint":
    "One per line: “31.12.2026” or a range “30.12.2026–03.01.2027”. The customer cannot pick these days, and production time counts working days only. Empty — handover every day.",
  "settings.ful.closedAll": "You cannot mark all seven days as closed.",
  "settings.ful.closedTooMany":
    "No more than {max} closed dates: delete past ones or merge them into ranges.",
  "settings.ful.dayLimit": "Orders per day",
  "settings.ful.slotLimit": "Orders per slot",
  "settings.ful.limitHint":
    "Empty — no limit. Orders with a handover date count, except rejected, cancelled and refunded ones. A customer's unpaid order without a receipt holds its spot for one day (an order entered by the seller and a partly paid one hold it without a deadline). A full date or slot is not offered to the customer; if the last spot is taken at the same moment, the second order is not created. Orders the seller enters by hand are not limited; the slot limit works when slots are set.",
  "settings.ful.slotLimitNoSlots":
    "A slot limit is set but there are no slots — it has no effect. Add time slots above.",
  "settings.zones.title": "Delivery zones",
  "settings.zones.add": "+ Zone",
  "settings.zones.intro":
    "The customer picks a zone for delivery and its price is added to the order. Without zones the bot simply asks for an address.",
  "settings.zones.empty": "No zones yet.",
  "settings.zones.deleteConfirm": "Delete this zone?",
  "settings.zones.namePlaceholder": "City centre",
  "settings.zones.price": "Price",
  "settings.zones.active": "Active",
  "settings.legal.title": "Legal pages",
  "settings.legal.intro":
    "Shown in the bot (“Info” button) and on the storefront{path}. Empty text hides the page.",
  "settings.legal.offer": "Public offer",
  "settings.legal.privacy": "Privacy policy",
  "settings.legal.requisites": "Seller details",
  "settings.legal.templateSchool": "Insert the online school template (Russia)",
  "settings.legal.templateReplace": "Replace the current text with the template?",
  "settings.legal.templateHint":
    "The template is a starting point: fill in the data in [square brackets] and have your lawyer review it before publishing. Once the offer or policy is published, buyers tick a consent box on the website and see an acceptance line at payment in the bot.",
  "settings.legal.about": "About the seller",
  "settings.crm.title": "CRM and Google Sheets",
  "settings.crm.intro":
    "Order events are sent as a JSON POST to your address: an amoCRM or Bitrix24 incoming webhook, a Google Apps Script web app, Make, Zapier. If your server does not reply within 10 seconds or answers with a 5xx error, the event is not retried automatically: it may have arrived. See the Delivery log below and retry with the button — the event goes out with the same event_id, so your CRM can drop the duplicate.",
  "settings.crm.url": "Webhook URL",
  "settings.crm.urlHint": "https only. Empty — integration off.",
  "settings.crm.secret": "Signing secret",
  "settings.crm.secretHint":
    "Optional. Signature header X-FrogFlow-Signature: sha256=HMAC of the body.",
  "settings.crm.secretSet": "A secret is set; enter a new one to replace it.",
  "settings.crm.events": "Events to send",
  "settings.push.title": "Push on this device",
  "settings.push.intro":
    "Order notifications arrive right on your phone or computer. On a phone, first add the admin panel to the home screen (“Share → Add to Home Screen” or “Install app”), then enable push.",
  "settings.push.enable": "Enable push",
  "settings.push.disable": "Turn off",
  "settings.push.on": "Push is on for this device",
  "settings.push.denied":
    "Notifications are blocked in the browser — allow them in the site settings.",
  "settings.push.unsupported":
    "This browser does not support push. On iPhone, add the admin panel to the Home Screen first.",
  "settings.api.title": "Developer API",
  "settings.api.intro":
    "The key gives your accounting system access to the shop's orders and products. Keep it like a password: whoever has the key sees orders with customer contacts.",
  "settings.api.none": "No key yet.",
  "settings.api.active": "Key active: …{last4}, created {date}.",
  "settings.api.copyNow": "Copy the key now — it won't be shown again:",
  "settings.api.create": "Create key",
  "settings.api.rotate": "Issue a new key",
  "settings.api.revoke": "Revoke key",
  "settings.api.rotateConfirm": "The old key will stop working immediately. Issue a new one?",
  "settings.api.revokeConfirm": "Revoke the key? Integrations using it will stop working.",
  "settings.api.webhooks":
    "Order events arrive by webhook — the “CRM and Sheets integration” module; the full list of events is in its card.",
  "settings.crm.event.placed": "order placed",
  "settings.crm.event.proof": "receipt received",
  "settings.crm.event.delivered": "order delivered",
  "settings.crm.event.delivery_failed": "delivery failed",
  "settings.crm.event.rejected": "order rejected",
  "settings.crm.event.status": "status changed",
  "settings.crm.event.payment": "payment received",
  "settings.crm.event.refund": "refund",
  "settings.crm.event.courier": "handed to courier",
  "settings.crm.test": "Check webhook",
  "settings.crm.testOk": "The address accepted the ping check event (reply {status}).",
  "settings.crm.testFail": "The address rejected it: {error}",
  "settings.stars.title": "Telegram Stars",
  "settings.stars.intro":
    "Customers pay with Telegram Stars in one tap, with no cards or bank details. Stars land on the bot balance; you can withdraw them via Fragment.",
  "settings.stars.rate": "Price of 1 ⭐, {currency}",
  "settings.stars.rateHint":
    "The order total is divided by the rate and rounded up. Empty — the Stars payment button is hidden.",
  "settings.rk.title": "Robokassa: card payments",
  "settings.crypto.title": "Crypto: NOWPayments",
  "settings.crypto.intro":
    "A crypto invoice from the bot; the order is confirmed automatically once the network confirms. In your NOWPayments account set the IPN URL:",
  "settings.crypto.enabled": "Accept crypto payments",
  "settings.crypto.apiKey": "API key",
  "settings.crypto.ipnSecret": "IPN secret",
  "settings.prodamus.title": "Russian cards and SBP: Prodamus",
  "settings.prodamus.intro":
    "For a seller from Russia (self-employed, sole proprietor, LLC) with their own Prodamus account. Copy the payment form address and the secret key from the Prodamus dashboard, and set the payment notification URL there to:",
  "settings.prodamus.enabled": "Accept Russian cards and SBP",
  "settings.prodamus.formUrl": "Payment form address (…payform.ru or …proeducation.kz)",
  "settings.prodamus.secretKey": "Secret key",
  "settings.prodamus.currency": "Checkout currency",
  "settings.prodamus.rate":
    "Rate: tenge per 1 unit of the checkout currency (for a tenge checkout, per 1 ₽)",
  "settings.prodamus.currencyHint":
    "Orders in the checkout currency are paid as is. If prices are in tenge and the checkout is in rubles, set the rate: the tenge amount is divided by it and rounded up to a whole ruble, and the buyer sees the ruble amount. Without a rate, orders in tenge get no Prodamus button. The rate does not update itself — change it here. A form on a .kz address charges only in tenge: for it the checkout currency is always tenge. If it has a rate (tenge per 1 ₽), an order in rubles (payment country Russia) is billed in tenge at that rate, rounded up to a whole tenge, and the buyer's bank charges rubles at Prodamus's rate. Use Prodamus's rate, not the exchange rate, or the card is charged more than the ruble price. The ruble price of a product without its own “Price for Russia” is calculated at this same rate (tenge price divided by the rate), not the exchange rate, so the form charges exactly the tenge equivalent of the rubles the buyer sees.",
  "settings.prodamus.payHint": "Your own payment instructions (optional)",
  "settings.prodamus.payHintPlaceholder":
    "For example: 1) Enter your phone number 2) Tap “Pay” 3) Choose SBP or a Russian card",
  "settings.prodamus.payHintHelp":
    "If filled in, the bot in Telegram and Instagram shows this text under the amount in the “Order placed” message instead of our hint. It is sent as is, the same in every language. Prodamus payments are confirmed automatically; a receipt is not required.",
  "settings.prodamus.ruOnly": "Show «Russian card» only to buyers from Russia",
  "settings.prodamus.ruOnlyHelp":
    "Buyers from other countries (e.g. Kazakhstan) don't see it and pay their own way. If the order has no country, the button stays.",
  "settings.prodamus.ruNoManual":
    "Buyers from Russia: only «Russian card», no bank-details transfer",
  "settings.prodamus.ruNoManualHelp":
    "Orders with payment country Russia get no manual transfer button — only the Prodamus form. If the form isn't set up or doesn't accept the order currency, the transfer stays.",
  "settings.prodamus.itemName": "Item name in the payment form",
  "settings.prodamus.itemNameHelp":
    "Instead of «Заказ №N» the form shows «573 New Year photo stand Заказ №N»: letters, digits and spaces only. After turning it on, open one payment link: if the form says «Ошибка подписи» (signature error), turn it off.",
  "settings.stripe.title": "Foreign cards: Stripe",
  "settings.stripe.intro":
    "In your Stripe dashboard (Developers → Webhooks) add a webhook with the checkout.session.completed and checkout.session.async_payment_succeeded events pointing to:",
  "settings.stripe.enabled": "Accept foreign cards and PayPal",
  "settings.stripe.secretKey": "Secret key (sk_…)",
  "settings.stripe.webhookSecret": "Webhook signing secret (whsec_…)",
  "settings.kaspi.title": "Kaspi: ApiPay",
  "settings.kaspi.intro":
    "A “Pay with Kaspi” button in the bot, Instagram and WhatsApp: the buyer pays in the Kaspi app, the money goes to your Kaspi Pay, and the order is confirmed and delivered automatically. You need your own ApiPay organization with a connected cashier. In the ApiPay dashboard (Settings → API keys) set the webhook URL to:",
  "settings.kaspi.enabled": "Accept Kaspi payments",
  "settings.kaspi.apiKey": "API key (X-API-Key)",
  "settings.kaspi.webhookSecret": "Webhook secret",
  "settings.kaspi.testMode": "Test mode (ApiPay sandbox: links are not real, test payments count)",
  "settings.rk.introResult": "In your Robokassa account set Result URL",
  "settings.rk.introSuccess": ", Success URL",
  "settings.rk.introFail": ", Fail URL",
  "settings.rk.introTail": ", method POST, algorithm MD5.",
  "settings.rk.enable": "Enable card payments",
  "settings.rk.test": "Test mode",
  "settings.rk.pass1": "Password #1 (live)",
  "settings.rk.pass2": "Password #2 (live)",
  "settings.rk.pass1Test": "Test password #1",
  "settings.rk.region": "Merchant country",
  "settings.rk.regionKz": "Kazakhstan (robokassa.kz, tenge)",
  "settings.rk.regionRu": "Russia (robokassa.ru, roubles)",
  "settings.rk.regionHint":
    "The merchant charges in its own currency: card payment is offered only for orders in tenge (Kazakhstan) or roubles (Russia).",
  "settings.rk.receipt": "Send a 54-FZ receipt (Robokassa online cash register)",
  "settings.rk.sno": "Taxation system",
  "settings.rk.snoAccount": "As in the merchant account",
  "settings.rk.tax": "VAT",
  "settings.rk.receiptHint":
    "The receipt lists order items and delivery; discounts are spread across items so the receipt total equals the payment. Courses and digital goods are services, physical ones are goods.",
  "settings.rk.pass2Test": "Test password #2",
  "settings.ss.title": "Smart catalog search",
  "settings.ss.intro":
    "Text search in the bot, in Instagram and WhatsApp, and on the storefront first matches products by meaning with a language model — for example, “something for a five-year-old's birthday”. If search is off, the balance is empty, the daily limit is used up, or the call fails, the usual word search remains. Each call costs money and is counted below; the limit is 200 calls per bot per day and no more than once per 45 seconds per customer.",
  "settings.ss.noKey":
    "No Anthropic key is set on the platform — search won't work until the operator adds it.",
  "settings.ss.enable": "Enable smart search",
  "settings.ss.on": "On",
  "settings.ss.off": "Off",
  "settings.ss.todayCalls": "Calls today",
  "settings.ss.todaySpend": "Spend today",
  "settings.ss.totalSpend": "Total spend",
  "settings.ss.spendFor": "${usd} for {n} calls",
  "settings.ss.lastError": "Last error: {error}",
  "settings.ocr.title": "Receipt recognition",
  "settings.weekly.title": "Weekly report",
  "settings.weekly.intro":
    "Every Monday at 9:00 the shop bot sends last week’s results: revenue, payment and delivery speed, returning customers, one “what changed” line, the buyer funnel, the best channel and top products. The report comes in the admin language.",
  "settings.weekly.on": "On",
  "settings.weekly.off": "Off",
  "settings.weekly.noSales":
    "While you have no active products, the report is not sent: it would be all zeros.",
  "settings.autoV3.title": "New automatic messages",
  "settings.autoV3.intro":
    "A request for a rating a few days after an order is handed over, the “sale ends tomorrow” reminder, and the cart reminder in Instagram and WhatsApp. They go only to buyers the shop can message and count toward the “one marketing message per day” cap. Once an hour it also sends “Back in stock” to people on the waiting list who did not get it right away (time ran out or they had a marketing message within a day). While off, buyers receive none of them. Each one also depends on its own module.",
  "settings.autoV3.on": "On",
  "settings.autoV3.off": "Off",
  "settings.svcNotice.title": "Service notices from Instagram and WhatsApp",
  "settings.svcNotice.intro":
    "The bot sends these to you in Telegram. Turn off the ones that get in the way: buyers see no difference and the bot works as before. Orders, receipts, complaints and buyer questions are not included; they are set in “Notifications”. The last switch is not a notice: it decides whether the bot answers a buyer who sends a phone number.",
  "settings.svcNotice.photo": "A buyer sent a photo and no order is waiting for payment",
  "settings.svcNotice.pause": "Bot paused in a dialogue: you replied to the buyer yourself",
  "settings.svcNotice.phone": "A buyer sent a phone number in the chat",
  "settings.svcNotice.phoneReply":
    "The bot replies “Got your number” (the chat becomes read, so the number is easy to miss)",
  "settings.print3d.title": "3D printing studio: order sheet",
  "settings.print3d.intro":
    "Enter orders in Google Sheets. The bot forwards customer questions to your work group. Reply to a message in the group and the bot sends your answer back to the customer.",
  "settings.print3d.sheet": "Google Sheet link",
  "settings.print3d.sheetHint":
    "Access: anyone with the link, viewer. Columns: Номер, Имя, Телефон, Заказ, Срок, Сумма, Фото, Статус (or Order, Name, Phone, Item, Due, Price, Photo, Status); Order number and Item are required. Photo is a public Google Drive link.",
  "settings.print3d.badLink": "Use a link like https://docs.google.com/spreadsheets/…",
  "settings.print3d.auto": "Automatically confirm orders by phone",
  "settings.print3d.autoHint":
    "The bot checks the sheet every minute. Customers share their own number once in Telegram. Set a work group and add photo links. Enabling also processes existing orders without a send record.",
  "settings.print3d.ready": "Message the customer “order ready”",
  "settings.print3d.readyHint":
    "When the Status column says “ready”, the bot messages the customer once, if they have already written to the bot.",
  "settings.print3d.group": "Telegram work group ID",
  "settings.print3d.groupHint":
    "Add the bot to the work group and enter its group ID. Group IDs are negative, for example -1001234567890.",
  "settings.print3d.search": "Section or setting…",
  "settings.print3d.overview.title": "Studio orders",
  "settings.print3d.overview.hint":
    "Enter orders in Google Sheets. Order cards with photos and customer questions go to the Telegram work group.",
  "settings.print3d.overview.set": "Configured",
  "settings.print3d.overview.unset": "Not configured",
  "settings.print3d.overview.openSheet": "Open order sheet",
  "settings.print3d.overview.openBot": "Open bot",
  "settings.payRemind.title": "Payment reminder",
  "settings.payRemind.intro":
    "If an order from the bot, Instagram or WhatsApp is not paid, the bot reminds the buyer once of the amount and payment details. In Instagram and WhatsApp only if the buyer wrote to the shop within the last day.",
  "settings.payRemind.off": "Don't remind",
  "settings.payRemindHold.label": "Don't remind for doubtful orders",
  "settings.payRemindHold.hint":
    "If the customer has an open request (asked about another product, sent the receipt to you directly) or placed another order after this one, the bot does not send the payment reminder. You get a message: cancel the order or confirm the payment.",
  "settings.payRemind.after": "{n} h after checkout",
  "settings.chatExpire.label": "Cancel unpaid chat orders",
  "settings.chatExpire.off": "Don’t cancel",
  "settings.chatExpire.after": "{n} h after checkout",
  "settings.chatExpire.hint":
    "An order from the bot, Instagram or WhatsApp with no receipt and no payment is cancelled after the chosen time; the items go back to stock and points and promo code back to the buyer. The buyer gets no message. Orders placed before you turn this on are not cancelled. Off by default.",
  "settings.emailAsk.title": "Email after payment (Instagram)",
  "settings.emailAsk.intro":
    "Materials always arrive in the chat. On — after the receipt the bot asks for an email and sends a copy there. Off — it does not ask; if the buyer asks for email, the bot asks for the address and sends it.",
  "settings.emailAsk.label": "Ask for email after the receipt",
  "settings.emailOptional.label": "Email is optional",
  "settings.emailOptional.hint":
    "When the buyer answers the email question with “WhatsApp”, “here”, “to Instagram” or “no need”, the bot says once that the files will come to this chat after the receipt is checked, and stops asking for an email. If they still send an address, it is saved.",
  "settings.receiptText.title": "Receipt as text",
  "settings.receiptText.intro":
    "Kaspi sometimes blocks screenshots, so the buyer pastes the receipt text: “Оплата совершена 800 ₸ … № чека QR…”, or the bank notification “Покупка: 1 700 ₸, ИП …”. On: the bot accepts such text as a receipt (AI decides it is a receipt and not just “I paid”), replies “Got the receipt, passing it on for checking”, and the order comes to you for confirmation with the receipt text, just like a photo. Automatic checking does not read text: check the payment yourself.",
  "settings.receiptText.label": "Accept receipts as text",
  "settings.payChat.title": "Payment and receipts in chat",
  "settings.payChat.intro":
    "Instagram and WhatsApp. AI, not a word list, understands what the buyer wrote (“it doesn't go through”, “the screenshot won't upload”). The message always stays in “Chat”. Reply texts are edited in “Settings → Bot texts → Instagram”.",
  "settings.payChat.failedLabel": "Don't accept a receipt if the buyer says the payment failed",
  "settings.payChat.failedHint":
    "A photo captioned “doesn't go through”, or a photo followed by “doesn't go through”, is not a receipt. The bot replies “It looks like the payment didn't go through. Please try again or tell us which bank you use”, the order stays “awaiting payment” and the question comes to you. If the receipt was already recorded (no more than 15 minutes earlier), it is withdrawn and you get a notification. If the buyer then asks how to pay or names their bank, the bot sends the payment step again (details or link), at most once every half hour.",
  "settings.payChat.offerLabel": "Offer a text receipt if the screenshot won't send",
  "settings.payChat.offerHint":
    "The buyer writes “the screenshot won't upload”, “can I send the receipt on WhatsApp?” — once per order the bot offers to paste the receipt text here with the transaction number and amount. Works when “Accept receipts as text” is on. Further such messages come to you.",
  "settings.payChat.numberLabel": "Product number right after an order — about the order first",
  "settings.payChat.numberHint":
    "Within 30 minutes of an unpaid order the buyer types “3” — the bot doesn't open product 003 but replies: “Order #N is waiting for payment. To cancel the order, type “Отмена”. Need another product? Send its number again”. Once per order.",
  "settings.payChat.resendLabel": "Ask before resending an order older than 14 days",
  "settings.payChat.resendHint":
    "The buyer sent an email or asks for the materials, but their last order is older than 14 days. The bot asks “Your last order is #N from 10.09 (…). Send it again? Reply “yes”” and sends only after “yes”. Any other reply comes to you.",
  "settings.triage.title": "Messages without a question and payment from other countries",
  "settings.triage.intro":
    "AI, not a word list, decides what kind of message arrived in Direct or WhatsApp. The message always stays in “Chat”. Triage spends the shop’s AI balance (a fraction of a cent per message); when the balance runs out, messages go to you as before.",
  "settings.triage.keepUnreadLabel": "Don’t reply to ordinary messages",
  "settings.triage.keepUnreadHint":
    "The bot doesn’t reply to messages that aren’t part of an order: questions about paying from other countries, “how do I get it?”, “several materials with one receipt?”, the name of a material the bot doesn’t have. The question comes to you as a ticket and the Instagram conversation stays unread — any bot reply would mark it as read. Buttons, material codes, orders and receipts work as before. The switches below have no effect while this is on.",
  "settings.triage.chatterLabel": "Don’t open a ticket for “thank you”, emoji and “+”",
  "settings.triage.chatterHint":
    "“Thank you! 🌹”, “Bravo!”, “🔥”, “+”, “I’ve subscribed” with no question or request: the bot stays silent and no ticket is opened. After a delivered order the bot still replies once to “thank you” with the “Reply to thank you” text. “Thanks, when will it arrive?” is a question and comes to you.",
  "settings.triage.foreignLabel": "Reply about payment from other countries",
  "settings.triage.foreignHint":
    "The buyer asks how to pay from a country you have no payment method for (“Can I pay in Belarusian rubles?”, “I’m from Uzbekistan, how do I pay?”). Once a day the bot replies that payments from there are being set up and you will write, and the question comes to you as a ticket. Text: “Settings → Bot texts → Instagram → Payment from another country”. Russia is not included: it has its own payment.",
  "settings.triage.kaspiForeign":
    "If a buyer from such a country chose a Kaspi transfer and writes “It won't work”, once per order the bot replies that Kaspi only accepts cards from Kazakhstan and payments from their country are being set up; it doesn't ask for the bank. Text: “Bot texts → Instagram → Kaspi from another country”.",
  "settings.triage.howToBuyLabel": "Answer “how do I get it?” after the “Buy” button",
  "settings.triage.howToBuyHint":
    "The buyer got a message with the “Buy” button and asks “How can I get it?” or “how do I order?”, with no order yet. The bot replies “To get the material, tap “Buy” under the message” and sends the button again, at most once every 30 minutes. While an order awaits payment, the bot doesn't reply this way. Text: “Bot texts → Instagram → How to get the material”.",
  "settings.triage.severalLabel": "Answer “several materials with one receipt?”",
  "settings.triage.severalHint":
    "The buyer asks whether several materials can be bought or paid for in one order or with one receipt (“Can I pay for these 2 materials with one receipt?”). Once a day the bot replies that the question is with you and you will write, and the question comes to you as a ticket. Text: “Bot texts → Instagram → Several materials with one receipt”.",
  "settings.triage.requestLabel": "Answer a material name the bot doesn't have",
  "settings.triage.requestHint":
    "The buyer writes the name of a material, and there is no rule or product with that name (“Классный уголок”, “Материал для доски”). AI understands that this is a request for a material. Once a day the bot replies that the question is with you and sends the “Catalog” button; the question comes to you as a ticket, repeats go to the same ticket without a reply. Text: “Bot texts → Instagram → Material the bot doesn't have”.",
  "settings.triage.foreignOrder":
    "If the buyer has already said they are from such a country and taps “Buy”, the bot places the order but doesn't show Kaspi or the Russian card: it gives the order number and says you will write how to pay, and the question comes to you as a ticket. Text: “Bot texts → Instagram → Order from a country without payment”.",
  "settings.ocr.intro":
    "AI reads every receipt sent to the bot: amount, currency, date, operation number, recipient. The bot checks it against the order, your payment details and earlier receipts and tells you in the notification and on the order card: “matched”, “suspicious” with the reasons (signs of editing, “processing”, a receipt dated before the order) or “repeat”. A screenshot without a payment or with a failed payment is asked to be resent. The bank does not confirm the receipt — check that the money arrived in your bank. Cost — about $1 per 1,000 receipts from the AI balance.",
  "settings.ocr.noKey":
    "No AI key is set on the platform — receipts go to manual review until the operator adds it.",
  "settings.ocr.auto": "Auto-check receipts",
  "settings.ocr.on": "Auto-check is on",
  "settings.ocr.off": "Off — you check them yourself",
  "settings.ocr.deliver": "Deliver the order right away if the receipt matches",
  "settings.ocr.deliverOn": "A matching receipt delivers the order without your button",
  "settings.ocr.deliverOff": "Off — you confirm with the button, the bot only hints",
  "settings.watermark.title": "Protect PDFs from resale",
  "settings.watermark.intro":
    "Every page of a delivered PDF shows who bought it: name in Latin letters, @username or email, and the order number. The original in the catalogue stays unchanged.",
  "settings.watermark.switch": "Watermark on PDFs",
  "settings.watermark.on": "On",
  "settings.watermark.off": "Off",
  "settings.courseInBot.title": "Course in the bot",
  "settings.courseInBot.intro":
    "Students take the course right in the bot chat: after payment they get «Your course is open ✅» with a «▶️ Start lesson 1» button, and every lesson ends with «Next lesson →» once it is open. The course page link stays as an «Open on the website» button.",
  "settings.courseInBot.switch": "Take the course in the bot",
  "settings.courseInBot.on": "On",
  "settings.courseInBot.off": "Off — after payment the student gets a link to the course page",
  "settings.lessonsByBot.intro":
    "The seller sends their bot a private message with a video (up to 2 GB) or a video link, captioned with the lesson title, e.g. “1.2 Materials”, and the bot adds the lesson to the end of the course. A caption with the number of an existing lesson (“1.1”) puts the video into that lesson, and so does the same caption as the last lesson. The student gets the video right in the chat, without forwarding. With several courses, unless the number tells, the bot asks which one. The reply has the buttons “View lesson” and “Remove this video”. Buyers don’t see this.",
  "settings.lessonsByBot.switch": "Add lessons by messaging the bot",
  "settings.lessonsByBot.off": "Off — lessons are added only in the panel",
  "settings.proofEta.intro":
    "When a student sends a receipt, the bot says who will check it and when: “Ais will check it today before 20:00” — based on working hours from “Bot texts” (none — no time) — and that the answer will come to this chat. Off — “Please wait for the seller’s confirmation”.",
  "settings.proofEta.switch": "Say who checks the receipt and when",
  "settings.proofEta.off": "Off — “Please wait for the seller’s confirmation”",
  "settings.proofEta.checker": "Who checks receipts",
  "settings.proofEta.checkerHint": "Name in the buyer’s message. Empty — “The seller”.",
  "settings.proofEta.save": "Save name",
  "settings.ocr.month": "Recognised this month",
  "settings.ocr.total": "Total",
  "settings.team.title": "Team",
  "settings.team.add": "+ User",
  "settings.team.intro":
    "A manager handles orders, products, customers, chat and broadcasts; a “viewer” only looks and exports. Settings, payment, modules and the team are owner-only. Who did what is visible in the order history.",
  "settings.team.loading": "Loading…",
  "settings.team.onlyYou": "Just you so far.",
  "settings.team.deleteConfirm": "Delete user {username}? They will no longer be able to sign in.",
  "settings.team.username": "Username",
  "settings.team.usernameHint": "Latin letters, digits, “_”, at least 3 characters",
  "settings.team.name": "Name",
  "settings.team.role": "Role",
  "settings.team.roleManager": "Manager — orders, products, chat, broadcasts",
  "settings.team.roleAdmin":
    "Administrator — everything except the plan, payments, the team and deleting the shop",
  "settings.team.roleViewer": "Viewer — view and export only",
  "settings.team.roleAccountant":
    "Accountant — orders, payments, receipts, revenue and order export without customer contacts",
  "settings.team.newPassword": "New password (leave empty to keep)",
  "settings.team.password": "Password",
  "settings.team.passwordHint": "at least 8 characters",
  "settings.team.invite": "Invite by link",
  "settings.team.inviteIntro":
    "The person picks their own login and password through your link. The link works once and lasts 7 days.",
  "settings.team.inviteCreate": "Create link",
  "settings.team.inviteLinkOnce":
    "The link is shown only once — send it to the person. It works once and is valid until {date}.",
  "settings.team.inviteCopy": "Copy",
  "settings.team.inviteCopied": "Copied",
  "settings.team.invitePending": "Waiting for a reply",
  "settings.team.inviteRevoke": "Revoke",
  "settings.team.inviteRevokeConfirm": "Revoke this invite? The link will stop working.",
  "settings.team.inviteUntil": "until {date}",
  "settings.team.journal": "Journal",
  "staffInvite.title": "Team invitation",
  "staffInvite.intro": "The shop “{shop}” invites you to its team, role: {role}.",
  "staffInvite.username": "Login",
  "staffInvite.name": "Name",
  "staffInvite.password": "Password",
  "staffInvite.passwordHint": "at least 8 characters",
  "staffInvite.submit": "Accept and create my login",
  "staffInvite.invalid":
    "This link is no longer valid: it has expired, was already used or was revoked. Ask the owner for a new one.",
  "staffInvite.done": "Done. Now sign in with your login.",
  "staffInvite.login": "Sign in",
  "settings.api.scope": "Key permissions",
  "settings.api.scopeWrite": "Read and edit products (stock, prices)",
  "settings.api.scopeRead": "Read only",
  "settings.api.scopeReadOn": "Permissions: read only.",
  "settings.api.scopeWriteOn": "Permissions: read and edit products.",
};

export const uz: SectionDict<typeof ru> = {
  "settings.title": "To‘lov va sozlamalar",
  "settings.saved": "Saqlandi",
  "settings.name": "Nomi",
  "settings.order": "Tartib",
  "settings.off": "o‘chirilgan",
  "settings.shop.title": "Do‘kon",
  "settings.shop.name": "Botdagi nomi",
  "settings.shop.adminChatId": "Buyurtma bildirishnomalari uchun Telegram ID",
  "settings.shop.adminChatIdHint":
    "Vergul bilan. Guruh ID-sini ham ko‘rsatish mumkin. Egasi{owner} har doim oladi. O‘z ID-ingizni botdagi /id buyrug‘i orqali bilib olasiz.",
  "settings.shop.contactLink": "«Sotuvchi bilan bog‘lanish» havolasi",
  "settings.shop.loyaltyPercent": "Xarid uchun ballar, buyurtma summasining %",
  "settings.shop.loyaltyHint":
    "Topshirilgandan keyin hisoblanadi; 1 ball = keyingi buyurtmani to‘lashda 1 valyuta birligi.",
  "settings.shop.loyaltyMaxRedeem": "Ballar bilan ko‘pi bilan, buyurtma summasining %",
  "settings.shop.loyaltyMaxRedeemHint":
    "100 — butun buyurtmani ballar bilan to‘lash mumkin. Qolganini xaridor odatdagidek to‘laydi; chek va Robokassa summani ballar yechilgandan keyin tekshiradi.",
  "settings.shop.langTiming": "Materiallar tili",
  "settings.shop.langTimingHint":
    "Rasmiylashtirishdan oldin xaridor «barcha tillar»ni olishi mumkin — pozitsiya mahsulot tillari soniga ko‘ra ×N turadi. Topshirishda Telegram har bir pozitsiya uchun tilni tugma bilan so‘raydi, Instagram va WhatsApp barcha tillarni oladi.",
  "settings.shop.langDuring": "Topshirishda so‘rash",
  "settings.shop.langBefore": "Rasmiylashtirishdan oldin so‘rash (barcha tillar narxi bilan)",
  "settings.shop.instruction": "Xaridor uchun ko‘rsatma matni",
  "settings.shop.deliveryNote": "Topshirish xabariga qo‘shimcha (Instagram, WhatsApp)",
  "settings.shop.deliveryNoteHint":
    "Direct va WhatsApp’dagi «buyurtma topshirildi» xabarining oxirgi xatboshisi, masalan: «Fayllarni o‘z vaqtida yuklab olmasangiz, qayta yuborish pullik». Bo‘sh bo‘lsa — «Spam» jildini tekshirish haqidagi standart matn (ruscha).",
  "settings.shop.currency": "Do‘kon valyutasi",
  "settings.shop.currencyHint": "Yangi mahsulotlar, rekvizitlar va vitrina uchun standart.",
  "settings.shop.timezone": "Vaqt mintaqasi",
  "settings.shop.timezoneHint": "Yetkazish sanalari, eslatmalar va eksport — shu mintaqada.",
  "settings.shop.timezoneDefault": "platformadagidek (Almati)",
  "settings.shop.tagline": "Vitrina sarlavhasi",
  "settings.shop.taglineHint":
    "Vitrinada do‘kon nomi ostidagi bir qator; bo‘sh — «Sotuvchi haqida» bo‘limidan.",
  "settings.shop.accent": "Vitrina rangi",
  "settings.shop.accentHint":
    "/s/… vitrinasidagi tugmalar va aksentlar; belgi olib tashlansa — platforma rangi.",
  "settings.shop.webCheckout": "Saytda buyurtma rasmiylashtirish",
  "settings.shop.tgLogin": "Vitrinada xaridorlarning Telegram orqali kirishi",
  "settings.shop.tgLoginHint":
    "Saytdagi va botdagi buyurtmalar xaridorning bitta kartochkasida bo‘ladi. Avval @BotFather’ga /setdomain yuboring, do‘kon botini tanlang va vitrina manzilini kiriting (masalan, www.frogflow.tech). Busiz Telegram tugmasi «Bot domain invalid» xatosini ko‘rsatadi. Saytda rasmiylashtirish bilan birga ishlaydi.",
  "settings.shop.webCheckoutHint":
    "Xaridor raqamli tovarlarni vitrinada mamlakat rekvizitlari bo‘yicha to‘laydi va chekni yuklaydi; materiallar buyurtma sahifasida ochiladi.",
  "settings.pay.title": "Mamlakatlar bo‘yicha to‘lov usullari",
  "settings.pay.addCountry": "+ Mamlakat",
  "settings.pay.intro":
    "Xaridor mamlakatni tanlaydi, rekvizitlar va QR-ni ko‘radi, chek yuboradi. Ro‘yxatdagi birinchi mamlakat — asosiy: xaridor mamlakati noma’lum bo‘lguncha narx shu bo‘yicha hisoblanadi.",
  "settings.pay.deleteConfirm": "To‘lov usulini o‘chirasizmi?",
  "settings.pay.empty": "Hali birorta mamlakat yo‘q — xaridorlar buyurtma bera olmaydi.",
  "settings.pay.countryCode": "Mamlakat kodi",
  "settings.pay.countryPlaceholder": "Qozog‘iston",
  "settings.pay.currency": "Valyuta",
  "settings.pay.instructions": "Rekvizitlar va ko‘rsatma",
  "settings.pay.instructionsHint":
    "Bu matnni xaridor buyurtmani rasmiylashtirgandan keyin ko‘radi.",
  "settings.pay.qr": "QR-kod (rasm)",
  "settings.pay.qrReplace": "Almashtirish",
  "settings.pay.qrUpload": "Yuklash",
  "settings.pay.qrRemove": "Olib tashlash",
  "settings.pay.active": "Faol",
  "settings.pay.allPrices": "Barcha to‘lov valyutalaridagi narxlar",
  "settings.pay.allPricesHint":
    "Telegram, Instagram va WhatsApp’dagi mahsulot kartochkasi narxni har bir to‘lov valyutasida ko‘rsatadi, masalan «1500 ₸ / 490 ₽». Xaridor raqamli buyurtmani to‘layotganda davlatni tanlaydi va summani o‘sha valyutada ko‘radi. «Ko‘p valyutalilik» moduli va 2–3 xil to‘lov valyutasi kerak, aks holda bitta narx ko‘rsatiladi.",
  "settings.tg.title": "Telegram-bot",
  "settings.tg.connected": "@{username} boti ulandi, vebhuk o‘rnatildi.",
  "settings.tg.webhookFailed": "Token qabul qilindi, lekin vebhuk o‘rnatilmadi: {error}",
  "settings.tg.unknown": "noma’lum",
  "settings.tg.working": "@{username} ishlayapti",
  "settings.tg.checkWebhook": "@{username} · vebhukni tekshiring",
  "settings.tg.tokenDead": "@{username} · token ishlamayapti",
  "settings.tg.tokenDeadHint":
    "Telegram bu tokenni endi qabul qilmayapti. @BotFather’dan yangisini oling va yuqoriga kiriting.",
  "settings.tg.botFallback": "bot",
  "settings.tg.notConnected": "ulanmagan",
  "settings.tg.step1Before": "Telegramda",
  "settings.tg.step1Middle": " botini oching,",
  "settings.tg.step1After": " buyrug‘ini yuboring va nom o‘ylab toping.",
  "settings.tg.step2Before": "Quyidagi ko‘rinishdagi tokenni nusxalang:",
  "settings.tg.step2After": "va pastga joylashtiring. Qolganini platforma o‘zi bajaradi.",
  "settings.tg.tokenNew": "Botni almashtirgan bo‘lsangiz — yangi token",
  "settings.tg.tokenPlaceholder": "BotFatherdan olingan token",
  "settings.tg.replace": "Almashtirish",
  "settings.tg.connect": "Ulash",
  "settings.tg.webhookNow": "Hozirgi vebhuk: {url}.",
  "settings.tg.webhookNone": "o‘rnatilmagan",
  "settings.tg.legacy":
    "Do‘konga eski platforma xizmat ko‘rsatmoqda — bu yerga o‘tkazish uchun tokenni qayta kiriting.",
  "settings.tg.reinstall": "Qayta o‘rnatish uchun tokenni yana bir bor kiriting.",
  "settings.tg.secondBot.title": "Ikkinchi botga o‘tish tugmasi",
  "settings.tg.secondBot.hint":
    "Ushbu botning pastki menyusiga ikkinchi botga (masalan, obuna botiga) yoki istalgan havolaga tugma qo‘shadi.",
  "settings.tg.secondBot.label": "Menyudagi tugma nomi",
  "settings.tg.secondBot.labelPlaceholder": "📅 Sinflar bo‘yicha obuna",
  "settings.tg.secondBot.url": "Ikkinchi bot yoki havola",
  "settings.tg.secondBot.urlHint": "Masalan, @aa_teach_sub_bot yoki https://t.me/...",
  "settings.tg.secondBot.text": "O‘tishdan oldingi matn",
  "settings.tg.secondBot.textPlaceholder":
    "Sinflar va haftalar bo‘yicha o‘quv materiallari — quyidagi tugma orqali botga o‘ting:",
  "settings.tg.checkBot": "Botni tekshirish",
  "settings.tg.repair": "Tuzatish",
  "settings.tg.checkOk": "Hammasi joyida: bot xabarlarni qabul qilishga tayyor.",
  "settings.tg.skip.not_v2":
    "Do‘konga eski platforma xizmat ko‘rsatadi — tekshiradigan narsa yo‘q.",
  "settings.tg.skip.no_token": "Bot ulanmagan — avval tokenni kiriting.",
  "settings.tg.repairFailed.telegram": "Telegram o‘rnatishni qabul qilmadi: {reason}",
  "settings.tg.repairFailed.unknown": "O‘rnatish amalga oshmadi — keyinroq qayta urinib ko‘ring.",
  "settings.tg.check.token.ok": "Token ishlayapti: @{username}.",
  "settings.tg.check.token.dead":
    "Token yaroqsiz: Telegram uni qabul qilmayapti. BotFather’dan yangi token kiriting.",
  "settings.tg.check.token.noReply": "Telegram javob bermadi — tekshirishni keyinroq takrorlang.",
  "settings.tg.check.webhook.ok":
    "Vebhuk bizning manzilda turibdi, yangilanishlar navbatida: {pending}.",
  "settings.tg.check.webhook.none":
    "Vebhuk o‘rnatilmagan, bot xabarlarni olmayapti. «Tuzatish» tugmasini bosing.",
  "settings.tg.check.webhook.foreign":
    "Vebhuk boshqa manzilga qaraydi ({host}), xabarlar bizga kelmayapti. «Tuzatish» uni bizning manzilga qaytaradi.",
  "settings.tg.check.webhook.error":
    "Telegram yangilanishni yetkaza olmadi: {error}. Navbatda: {pending}.",
  "settings.tg.check.webhook.noReply":
    "Telegram vebhuk haqida javob bermadi — tekshirishni keyinroq takrorlang.",
  "settings.tg.check.updates.ok": "Kerakli yangilanish turlari yoqilgan.",
  "settings.tg.check.updates.missing":
    "Yangilanish turlari yoqilmagan: {list}. «Tuzatish» ularni yoqadi.",
  "settings.tg.check.updates.needWebhook": "Vebhuk bizning manzilga o‘rnatilgach tekshiramiz.",
  "settings.tg.check.updates.noReply":
    "Telegram yangilanish turlari haqida javob bermadi — tekshirishni keyinroq takrorlang.",
  "settings.tg.check.commands.ok": "Bot buyruqlari menyusi o‘rnatilgan.",
  "settings.tg.check.commands.none": "Buyruqlar menyusi o‘rnatilmagan. «Tuzatish» uni o‘rnatadi.",
  "settings.tg.check.commands.stale": "Buyruqlar menyusi eskirgan. «Tuzatish» uni yangilaydi.",
  "settings.tg.check.commands.noReply":
    "Telegram buyruqlar menyusi haqida javob bermadi — tekshirishni keyinroq takrorlang.",
  "settings.tg.check.late": "Tekshirish belgilangan vaqtda tugamadi — qayta urinib ko‘ring.",
  "settings.ch.title": "Instagram va WhatsApp",
  "settings.ch.syncedCount": "Ulangan akkauntlar: {n}.",
  "settings.ch.syncedNone":
    "Ulangan akkauntlar hali yo‘q — avtorizatsiyani yakunlab, «Yangilash» tugmasini bosing.",
  "settings.ch.liveOne": "{n} akkaunt ulangan",
  "settings.ch.liveMany": "{n} akkaunt ulangan",
  "settings.ch.notConnected": "ulanmagan",
  "settings.ch.intro":
    "Bot Direct va WhatsApp’da javob beradi, katalog va buyurtmalarni yuritadi, murakkab savollarni sizga «Chat»ga uzatadi. «Ulash» tugmasini bosing, akkauntga kiring va ruxsat bering — qolganini platforma o‘zi bajaradi.",
  "settings.ch.notConfigured":
    "Platformada messenjerlarni ulash sozlanmagan — operator qo‘shgach, tugmalar ishlaydi.",
  "settings.ch.expired": "qayta ulash kerak",
  "settings.ch.working": "ishlayapti",
  "settings.ch.account": "Akkaunt {id}",
  "settings.ch.byOperator": "operator ulagan",
  "settings.dbot.title": "Avtojavob · {channel}",
  "settings.dbot.enabled": "yoqilgan",
  "settings.dbot.intro":
    "Bot bu kanaldagi yozishmalarda o‘zini qanday tutadi. Sozlamalar avvalgi paneldagi bilan bir xil.",
  "settings.dbot.scope": "Nimaga javob berish",
  "settings.dbot.scope.purchases": "Faqat buyurtmalar bo‘yicha",
  "settings.dbot.scope.purchasesHint":
    "Bot faqat unga murojaat qilinganda javob beradi: «start», «katalog» yoki sizning chaqiruv soʻzingiz, material kodi (#245 yoki mahsulot kalit soʻzi, masalan #kpp), tugmalar, buyurtma cheki — va xaridor u bilan yozishayotgan paytda. Oddiy xabarlarga javob bermaydi: dialog oʻqilmagan qoladi va ilovada kimga javob berish kerakligini koʻrasiz. Istisno — «Savolsiz xabarlar va boshqa davlatlardan to‘lov» kartasidagi javoblar: bot ularga ham javob bermasligi uchun u yerda «Oddiy xabarlarga javob bermaslik»ni yoqing.",
  "settings.dbot.scope.all": "Barcha xabarlarga",
  "settings.dbot.scope.allHint": "Bot har qanday xabarga javob beradi, savollarni sizga uzatadi.",
  "settings.dbot.triggers": "Xaridor botni chaqiradigan buyruqlar",
  "settings.dbot.triggersHint":
    "Vergul orqali. O‘rnatilgan «каталог», «корзина», «купить» har doim ishlaydi.",
  "settings.dbot.triggersPlaceholder": "buyurtma, prays, sotib olmoqchiman",
  "settings.dbot.script": "Qisqa yoki tushunarsiz xabarga javob",
  "settings.dbot.scriptHint":
    "Bu matn mahsulot qidiruvi, savat va buyurtmani rasmiylashtirishni almashtirmaydi.",
  "settings.dbot.scriptPlaceholder": "Standart javobdan foydalanish uchun bo‘sh qoldiring.",
  "settings.dbot.features": "Yozishmada nima mavjud",
  "settings.dbot.feature.catalog": "katalog",
  "settings.dbot.feature.search": "raqam bo‘yicha qidiruv",
  "settings.dbot.feature.cart": "savat",
  "settings.dbot.feature.checkout": "buyurtmani rasmiylashtirish",
  "settings.dbot.feature.express": "avtomatlashtirish orqali tezkor xarid",
  "settings.dbot.feature.expressHint":
    "Rils ostidagi «+» yoki kalit soʻz qoida mahsulotiga darhol buyurtma beradi: summa va toʻlov tugmalari bilan bitta xabar, savatsiz.",
  "settings.dbot.feature.buyButton": "AI maslahatchi javobidagi «Sotib olish» tugmasi",
  "settings.dbot.feature.buyButtonHint":
    "Xaridor aniq mahsulot haqida so‘raganda, maslahatchi «Sotib olish» tugmasi bilan javob beradi: bosilganda buyurtma darhol rasmiylashtiriladi va to‘lov yuboriladi.",
  "settings.dbot.feature.buyButtonPhoto": "«Sotib olish» tugmasi ustida mahsulot rasmi",
  "settings.dbot.feature.buyButtonPhotoHint":
    "Maslahatchining mahsulot haqidagi birinchi javobi bitta xabarda keladi: mahsulot rasmi, matn va «Sotib olish» tugmasi. Mos rasm bo‘lmasa — rasmsiz. Odatda o‘chirilgan.",
  "settings.dbot.feature.buyReminder": "«Sotib olish» tugmasi bilan eslatma",
  "settings.dbot.feature.buyReminderHint":
    "«Sotib olish» tugmasini olib, 3 soat jim tursa — bot bir marta, kunduzi va xaridorning oxirgi xabaridan keyin bir sutka ichida tugmani yana yuboradi. Odatda o‘chirilgan.",
  "settings.dbot.feature.proofLock": "chekdan keyin katalog va savatni yashirish",
  "settings.dbot.feature.proofLockHint":
    "Xaridor chek yubordi — buyurtmani tasdiqlamaguningizcha yoki rad etmaguningizcha (buyurtmadan keyin 7 kundan oshmay), bot bu yerda katalog, savat va rasmiylashtirishni ochmaydi, o‘rniga do‘konning Telegram-boti va saytiga havola beradi (bor bo‘lsa). Odatda o‘chirilgan.",
  "settings.dbot.ignoreExcluded":
    "Istisno ro‘yxatidagi raqamlarga javob bermaslik («Xabarlar» bo‘limi)",
  "settings.dbot.notifyTemplate": "24 soatlik oynadan tashqari xabarlar uchun shablon",
  "settings.dbot.sellerPause": "Qo‘lda javob bergandan keyin botning pauzasi",
  "settings.dbot.sellerPauseHint":
    "Siz xaridorga Instagram yoki WhatsApp ilovasidan o‘zingiz javob berdingiz — bu vaqt davomida bot ushbu suhbatda jim turadi. «Menyu», «savat» buyruqlari va tugmalar doim ishlaydi. To‘lov bosqichidagi chekni bot pauzada ham qabul qiladi.",
  "settings.dbot.introConsultant":
    "Bu kanalda xaridorlarga SI-maslahatchi javob beradi. Kalit, «Nimaga javob berish», buyruqlar va yozishmadagi do‘kon unga ta’sir qilmaydi: uning kaliti va menejer javobidan keyingi pauzasi (soatlarda) — maslahatchi sahifasida.",
  "settings.dbot.sellerPauseHintConsultant":
    "Siz xaridorga Instagram yoki WhatsApp ilovasidan o‘zingiz javob berdingiz — bot bu suhbatda shu vaqt jim turadi. Maslahatchining soatlarda o‘z pauzasi ham bor; ikkalasidan biri davom etayotganda u jim turadi.",
  "settings.dbot.openConsultant": "Maslahatchi sahifasini ochish",
  "settings.dbot.sellerPause.15": "15 daqiqa",
  "settings.dbot.sellerPause.30": "30 daqiqa",
  "settings.dbot.sellerPause.60": "1 soat",
  "settings.dbot.sellerPause.day": "Kun oxirigacha",
  "settings.dbot.notifyTemplateHint":
    "Bitta {{1}} parametrli Meta tasdiqlagan shablon nomi va ikki nuqtadan keyin til. Usiz bot shablonsiz xizmat yuborishni sinab ko‘radi.",
  "settings.notify.title": "Bildirishnomalar",
  "settings.notify.intro":
    "Sizga nima va qayerga keladi. Telegram — «Bildirishnomalar uchun Telegram ID» dagi barcha qabul qiluvchilarga; pochta — quyidagi manzilga.",
  "settings.notify.col.event": "Hodisa",
  "settings.notify.col.email": "Pochta",
  "settings.notify.kind.new_order": "Yangi buyurtma va chek",
  "settings.notify.kind.delivery_failure": "Materiallarni yetkazish xatosi",
  "settings.notify.kind.complaint": "To‘lovga shikoyat",
  "settings.notify.kind.question": "Xaridor savoli, konsultant so‘rovi",
  "settings.notify.kind.native_cart": "WhatsApp katalogidan savat",
  "settings.notify.kind.account": "Instagram yoki WhatsApp uzildi",
  "settings.notify.kind.fulfillment": "Ertaga berish yoki yetkazish",
  "settings.notify.kind.system": "Qolganlari (xizmat)",
  "settings.notify.urgent": "shoshilinch — sokin soatlarda ham keladi, doim Telegram'ga",
  "settings.notify.col.emailOff": "platforma pochtasi sozlanmagan",
  "settings.notify.email": "Bildirishnomalar uchun pochta",
  "settings.notify.emailHint": "Xatlar platforma manzilidan ketadi.",
  "settings.notify.noMail": "Platformada pochta yuborish sozlanmagan — faqat Telegram.",
  "settings.notify.quiet": "Sokin soatlar",
  "settings.notify.quietHint":
    "Shoshilinch bo‘lmaganlar to‘planib, ertalabki dayjest bilan keladi. Mintaqa: {tz}.",
  "settings.notify.digest": "Ertalabki dayjest",
  "settings.notify.digestHint":
    "Kunlik xulosa: buyurtmalar, tasdiqni kutayotganlar, yetkazilmaganlar va tunda kechiktirilganlarning hammasi.",
  "settings.notify.digestAt": "yuborish vaqti",
  "settings.notify.check": "Bildirishnomalarni tekshirish",
  "settings.notify.checking": "Yuborilmoqda…",
  "settings.notify.checkHint":
    "Yoqilgan har bir kanal boʼyicha har bir qabul qiluvchiga sinov xabarini yuboradi va yetib borganini koʼrsatadi. Bu haqiqiy xabarlar: telefoningizni tekshiring.",
  "settings.notify.check.ok": "yetib bordi",
  "settings.notify.check.blocked": "qabul qiluvchi botni bloklagan",
  "settings.notify.check.deactivated": "Telegram akkaunti oʼchirilgan",
  "settings.notify.check.chat_not_found":
    "chat notoʼgʻri: qabul qiluvchi botga /start yozmagan yoki id xato",
  "settings.notify.check.is_bot": "bu odamniki emas, boshqa botning idʼi",
  "settings.notify.check.no_rights": "botda bu chatga yozish huquqi yoʼq",
  "settings.notify.check.unauthorized": "bot tokeni yaroqsiz",
  "settings.notify.check.rate_limit":
    "Telegram kutishni soʼrayapti — keyinroq qayta urinib koʼring",
  "settings.notify.check.no_answer":
    "Telegram javob bermadi: xabar yetib borgan boʼlishi mumkin, telefoningizni tekshiring",
  "settings.notify.check.other": "yetib bormadi",
  "settings.notify.check.no_recipients":
    "qabul qiluvchilar yoʼq: doʼkon sozlamalarida Telegram ID kiriting",
  "settings.notify.check.no_bot": "Telegram boti ulanmagan",
  "settings.notify.check.mail_off": "platforma pochtasi sozlanmagan — xatlar yuborilmaydi",
  "settings.notify.check.mail_no_address": "pochta manzili koʼrsatilmagan",
  "settings.notify.check.mail_failed": "xat yuborilmadi",
  "settings.notify.check.push_none": "push yoqilgan qurilma yoʼq yoki yetib bormadi",
  "settings.notify.check.pushOk": "qurilmalar: {n}",
  "settings.notify.check.chTelegram": "Telegram",
  "settings.notify.check.chEmail": "Pochta",
  "settings.notify.check.chPush": "Admin push",
  "settings.dbot.nativeCatalogHint":
    "Meta katalogidan savat: bot bunday buyurtmani o‘zi rasmiylashtirishi uchun Meta katalogida artikul (Content ID) sifatida mahsulot id-si, raqami yoki paneldagi aniq nomini ko‘rsating.",
  "settings.ib.title": "Instagramdagi tezkor savollar",
  "settings.ib.enabled": "yoqilgan",
  "settings.ib.intro":
    "Xaridor Directda sizga birinchi marta yozganda ko‘radigan maslahatlar. Bosish katalog, buyurtmalar, to‘lov yoki savolni yozish so‘rovini ochadi. Matnlarni o‘zgartirish mumkin, 80 belgigacha.",
  "settings.ib.kind.catalog": "Katalog",
  "settings.ib.kind.orders": "Buyurtmalarim",
  "settings.ib.kind.pay": "Qanday to‘lash",
  "settings.ib.kind.contact": "Sotuvchi bilan bog‘lanish",
  "settings.ib.needsShop":
    "Maslahatlar Directdagi do‘konga olib boradi: ular Instagram avtojavobchisi yoqilganda, «Katalog» va «Qanday to‘lash» esa do‘konning shu qismlari yoqilganda chiqadi.",
  "settings.ib.notApplied":
    "Saqlandi, lekin Instagram maslahatlarni hali qabul qilmadi — avtomatik qayta urinamiz.",
  "settings.ch.connectInstagram": "Instagramni ulash",
  "settings.ch.connectWhatsapp": "WhatsAppni ulash",
  "settings.ch.refresh": "Ro‘yxatni yangilash",
  "settings.ch.disconnect": "Uzish",
  "settings.ch.disconnectConfirm":
    "{name} akkauntini uzasizmi? Bot bu akkauntda javob berishni va yozishni to‘xtatadi, u Zernio’da ham uziladi. Yozishmalar, buyurtmalar va xaridorlar saqlanadi. Akkauntni qaytarish uchun uni qayta ulang.",
  "settings.ch.disconnected": "Akkaunt uzildi.",
  "settings.ch.updatedAt": "Yangilandi: {date}",
  "settings.ful.title": "Jismoniy mahsulotlar: olish va to‘lov",
  "settings.ful.pickup": "Olib ketish",
  "settings.ful.delivery": "Yetkazib berish",
  "settings.ful.paymentMode": "Jismoniy buyurtmalar to‘lovi",
  "settings.ful.full": "Chek bo‘yicha to‘liq oldindan to‘lov",
  "settings.ful.deposit": "Chek bo‘yicha zaklad, qolgani olishda",
  "settings.ful.onReceipt": "Olishda to‘lash, cheksiz",
  "settings.ful.depositPercent": "Zaklad, summaning %",
  "settings.ful.slots": "Olish vaqti slotlari",
  "settings.ful.slotsHint":
    "Har qatorga bittadan: «10:00–12:00». Xaridor sanadan keyin vaqtni tanlaydi. Boʻsh — faqat sana.",
  "settings.ful.closedWeekdays": "Dam olish kunlari",
  "settings.ful.wd1": "Du",
  "settings.ful.wd2": "Se",
  "settings.ful.wd3": "Chor",
  "settings.ful.wd4": "Pay",
  "settings.ful.wd5": "Ju",
  "settings.ful.wd6": "Sha",
  "settings.ful.wd7": "Yak",
  "settings.ful.closedDates": "Dam olish sanalari",
  "settings.ful.closedDatesHint":
    "Har qatorga bittadan: «31.12.2026» yoki oraliq «30.12.2026–03.01.2027». Bu kunlari xaridor olishni tanlay olmaydi, tayyorlash muddati faqat ish kunlari bilan hisoblanadi. Boʻsh — har kuni topshiriladi.",
  "settings.ful.closedAll": "Yetti kunning hammasini dam olish kuni qilib bo‘lmaydi.",
  "settings.ful.closedTooMany":
    "Dam olish sanalari {max} tadan oshmasligi kerak: o‘tganlarini o‘chiring yoki oraliqqa birlashtiring.",
  "settings.ful.dayLimit": "Kuniga buyurtmalar soni",
  "settings.ful.slotLimit": "Slotga buyurtmalar soni",
  "settings.ful.limitHint":
    "Boʻsh — cheklovsiz. Topshirish sanasi bor buyurtmalar hisoblanadi, rad etilgan, bekor qilingan va qaytarilganlari hisobga olinmaydi. Xaridorning cheksiz toʻlanmagan buyurtmasi joyni bir sutka ushlab turadi (sotuvchi kiritgan va qisman toʻlangan buyurtma — muddatsiz). Band sana yoki slot xaridorga taklif qilinmaydi; oxirgi joyni bir vaqtda olishsa, ikkinchi buyurtma yaratilmaydi. Sotuvchi qoʻlda kiritgan buyurtmalar cheklanmaydi; slot chegarasi slotlar berilganda ishlaydi.",
  "settings.ful.slotLimitNoSlots":
    "Slot chegarasi berilgan, lekin slotlar yoʻq — u ishlamaydi. Yuqorida vaqt slotlarini qoʻshing.",
  "settings.zones.title": "Yetkazib berish hududlari",
  "settings.zones.add": "+ Hudud",
  "settings.zones.intro":
    "Yetkazib berishda xaridor hududni tanlaydi, uning narxi buyurtmaga qo‘shiladi. Hududlar bo‘lmasa, bot shunchaki manzilni so‘raydi.",
  "settings.zones.empty": "Hududlar hali yo‘q.",
  "settings.zones.deleteConfirm": "Hududni o‘chirasizmi?",
  "settings.zones.namePlaceholder": "Yunusobod tumani",
  "settings.zones.price": "Narxi",
  "settings.zones.active": "Faol",
  "settings.legal.title": "Huquqiy sahifalar",
  "settings.legal.intro":
    "Botda («Ma’lumot» tugmasi) va vitrinada{path} ko‘rsatiladi. Matn bo‘sh bo‘lsa — sahifa yashiriladi.",
  "settings.legal.offer": "Ommaviy oferta",
  "settings.legal.privacy": "Maxfiylik siyosati",
  "settings.legal.requisites": "Sotuvchi rekvizitlari",
  "settings.legal.templateSchool": "Onlayn maktab uchun shablonni qo‘yish (RF)",
  "settings.legal.templateReplace": "Joriy matn shablon bilan almashtirilsinmi?",
  "settings.legal.templateHint":
    "Shablon — boshlang‘ich nuqta: [kvadrat qavslardagi] ma’lumotlarni to‘ldiring va e’lon qilishdan oldin matnni yuristingizga ko‘rsating. Oferta yoki siyosat e’lon qilinganda, saytdagi xaridor rozilik belgisini qo‘yadi, botda esa to‘lovda aksept haqidagi qatorni ko‘radi.",
  "settings.legal.about": "Sotuvchi haqida",
  "settings.crm.title": "CRM va Google Jadvallar",
  "settings.crm.intro":
    "Buyurtma hodisalari manzilingizga JSON POST-so‘rov bilan yuboriladi: amoCRM yoki Bitrix24 kiruvchi vebxuki, Google Apps Script veb-ilovasi, Make, Zapier. Server 10 soniyada javob bermasa yoki 5xx xatosi bilan javob bersa, hodisa o‘zi qayta yuborilmaydi: u yetib borgan bo‘lishi mumkin. Quyidagi «Yetkazish jurnali»ni ko‘ring va tugma bilan qayta yuboring — hodisa o‘sha event_id bilan ketadi, CRM dublikatni tashlab yuborishi mumkin.",
  "settings.crm.url": "Vebxuk manzili",
  "settings.crm.urlHint": "Faqat https. Bo‘sh — integratsiya o‘chirilgan.",
  "settings.crm.secret": "Imzo siri",
  "settings.crm.secretHint":
    "Ixtiyoriy. Imzo — X-FrogFlow-Signature sarlavhasi: tananing sha256=HMAC.",
  "settings.crm.secretSet": "Sir berilgan; almashtirish uchun yangisini kiriting.",
  "settings.crm.events": "Qaysi hodisalarni yuborish",
  "settings.push.title": "Ushbu qurilmada push",
  "settings.push.intro":
    "Buyurtmalar haqida bildirishnomalar toʻgʻridan-toʻgʻri telefon yoki kompyuterga keladi. Telefonda avval admin panelni bosh ekranga qoʻshing («Ulashish → Bosh ekranga» yoki «Ilovani oʻrnatish»), soʻng push-ni yoqing.",
  "settings.push.enable": "Push-ni yoqish",
  "settings.push.disable": "Oʻchirish",
  "settings.push.on": "Ushbu qurilmada push yoqilgan",
  "settings.push.denied":
    "Bildirishnomalar brauzerda taqiqlangan — sayt sozlamalarida ruxsat bering.",
  "settings.push.unsupported":
    "Bu brauzer push-ni qoʻllab-quvvatlamaydi. iPhone-da avval admin panelni «Bosh ekran»ga qoʻshing.",
  "settings.api.title": "Dasturchilar uchun API",
  "settings.api.intro":
    "Kalit hisob tizimingizga doʻkon buyurtmalari va tovarlariga kirish beradi. Uni parol kabi saqlang: kaliti bor odam xaridorlar kontaktlari bilan buyurtmalarni koʻradi.",
  "settings.api.none": "Hali kalit yoʻq.",
  "settings.api.active": "Kalit amal qilmoqda: …{last4}, {date} yaratilgan.",
  "settings.api.copyNow": "Kalitni hozir nusxalang — uni qayta koʻrsatmaymiz:",
  "settings.api.create": "Kalit yaratish",
  "settings.api.rotate": "Yangi kalit chiqarish",
  "settings.api.revoke": "Kalitni bekor qilish",
  "settings.api.rotateConfirm": "Eski kalit darhol ishlamay qoladi. Yangisini chiqarasizmi?",
  "settings.api.revokeConfirm": "Kalitni bekor qilasizmi? U bilan integratsiyalar ishlamay qoladi.",
  "settings.api.webhooks":
    "Buyurtma hodisalari vebhuk orqali keladi — «CRM va Jadvallar bilan integratsiya» moduli; hodisalarning to‘liq ro‘yxati — uning kartochkasida.",
  "settings.crm.event.placed": "buyurtma yaratildi",
  "settings.crm.event.proof": "chek keldi",
  "settings.crm.event.delivered": "buyurtma yetkazildi",
  "settings.crm.event.delivery_failed": "yetkazish xatosi",
  "settings.crm.event.rejected": "buyurtma rad etildi",
  "settings.crm.event.status": "holat o‘zgardi",
  "settings.crm.event.payment": "toʻlov olindi",
  "settings.crm.event.refund": "qaytarish",
  "settings.crm.event.courier": "kuryerga topshirildi",
  "settings.crm.test": "Vebhukni tekshirish",
  "settings.crm.testOk": "Manzil ping tekshiruv hodisasini qabul qildi (javob {status}).",
  "settings.crm.testFail": "Manzil qabul qilmadi: {error}",
  "settings.stars.title": "Telegram Stars",
  "settings.stars.intro":
    "Xaridor Telegram yulduzlari bilan bir bosishda, kartasiz va rekvizitlarsiz to‘laydi. Yulduzlar bot balansiga tushadi; ularni Fragment orqali yechib olish mumkin.",
  "settings.stars.rate": "1 ⭐ narxi, {currency}",
  "settings.stars.rateHint":
    "Buyurtma summasi kursga bo‘linadi va yuqoriga yaxlitlanadi. Bo‘sh — yulduzlar bilan to‘lov tugmasi ko‘rsatilmaydi.",
  "settings.rk.title": "Robokassa: karta orqali to‘lov",
  "settings.crypto.title": "Kriptovalyuta: NOWPayments",
  "settings.crypto.intro":
    "Botdan kriptovalyutadagi hisob-invoys; tarmoq tasdiqlagach buyurtma oʻzi tasdiqlanadi. NOWPayments kabinetida IPN manzilini koʻrsating:",
  "settings.crypto.enabled": "Kriptovalyutada toʻlov qabul qilish",
  "settings.crypto.apiKey": "API kaliti",
  "settings.crypto.ipnSecret": "IPN siri",
  "settings.prodamus.title": "Rossiya kartasi va SBP: Prodamus",
  "settings.prodamus.intro":
    "Oʻz Prodamus akkaunti boʻlgan Rossiyalik sotuvchi uchun (oʻzini oʻzi band qilgan, YaTT, MChJ). Prodamus kabinetidan toʻlov formasi manzili va maxfiy kalitni nusxalang, toʻlov xabarnomalari manzili sifatida esa buni koʻrsating:",
  "settings.prodamus.enabled": "Rossiya kartasi va SBP orqali toʻlov qabul qilish",
  "settings.prodamus.formUrl": "Toʻlov formasi manzili (…payform.ru yoki …proeducation.kz)",
  "settings.prodamus.secretKey": "Maxfiy kalit",
  "settings.prodamus.currency": "Kassa valyutasi",
  "settings.prodamus.rate":
    "Kurs: kassa valyutasining 1 birligi necha tenge (kassa tengeda boʻlsa — 1 ₽)",
  "settings.prodamus.currencyHint":
    "Kassa valyutasidagi buyurtma oʻz holicha toʻlanadi. Narxlar tengeda, kassa esa rublda boʻlsa, kursni koʻrsating: tengedagi summa unga boʻlinadi va butun rublgacha yuqoriga yaxlitlanadi, xaridor summani rublda koʻradi. Kurssiz tengedagi buyurtmalarda Prodamus tugmasi yoʻq. Kurs oʻzi yangilanmaydi — uni shu yerda oʻzgartiring. Manzili .kz boʻlgan forma faqat tengeda hisoblaydi: u uchun kassa valyutasi doim tenge. Unda kurs (1 ₽ necha tenge) koʻrsatilsa, rubldagi buyurtma (toʻlov mamlakati Rossiya) shu kurs boʻyicha tengeda chiqariladi, butun tengegacha yuqoriga yaxlitlanadi, xaridorning banki esa Prodamus kursi boʻyicha rubl yechadi. Birja kursini emas, Prodamus kursini qoʻying, aks holda kartadan rubldagi narxdan koʻp yechiladi. Oʻz «Rossiya uchun narxi» boʻlmagan mahsulotning rubldagi narxi ham shu kurs boʻyicha hisoblanadi (tengedagi narx kursga boʻlinadi), birja kursi boʻyicha emas — xaridor necha ₽ koʻrsa, forma shuncha ₸ yechadi.",
  "settings.prodamus.payHint": "Toʻlov boʻyicha oʻz yoʻriqnomangiz (ixtiyoriy)",
  "settings.prodamus.payHintPlaceholder":
    "Masalan: 1) Telefon raqamingizni kiriting 2) «Toʻlash» tugmasini bosing 3) SBP yoki RF kartasini tanlang",
  "settings.prodamus.payHintHelp":
    "Toʻldirilsa, Telegram va Instagramdagi bot «Buyurtma rasmiylashtirildi» xabarida summadan keyin bizning maslahat oʻrniga shu matnni yozadi. Matn oʻz holicha, barcha tillarda bir xil yuboriladi. Prodamus orqali toʻlov oʻzi tasdiqlanadi, chek yuborish shart emas.",
  "settings.prodamus.ruOnly": "«Rossiya kartasi» tugmasi faqat Rossiyadan xaridorlarga",
  "settings.prodamus.ruOnlyHelp":
    "Boshqa mamlakatlar (masalan, Qozogʻiston) xaridorlari uni koʻrmaydi va oʻz usulida toʻlaydi. Buyurtmada mamlakat tanlanmagan boʻlsa, tugma qoladi.",
  "settings.prodamus.ruNoManual":
    "Rossiyadan xaridorlarga faqat «Rossiya kartasi», rekvizitlar boʻyicha oʻtkazmasiz",
  "settings.prodamus.ruNoManualHelp":
    "Toʻlov mamlakati «Rossiya» boʻlgan buyurtmalarda qoʻlda oʻtkazma tugmasi yoʻq — faqat Prodamus formasi. Forma sozlanmagan yoki buyurtma valyutasini qabul qilmasa, rekvizitlar boʻyicha oʻtkazma qoladi.",
  "settings.prodamus.itemName": "Toʻlov formasida material nomi",
  "settings.prodamus.itemNameHelp":
    "«Заказ №N» oʻrniga forma «573 Новогодний фотостенд Заказ №N» koʻrsatadi: faqat harflar, raqamlar va boʻshliqlar. Yoqqandan keyin bitta toʻlov havolasini oching: forma «Ошибка подписи» desa, belgini oʻchiring.",
  "settings.stripe.title": "Xorijiy karta: Stripe",
  "settings.stripe.intro":
    "Stripe kabinetida (Developers → Webhooks) checkout.session.completed va checkout.session.async_payment_succeeded hodisalari bilan vebhuk qoʻshing, manzil:",
  "settings.stripe.enabled": "Xorijiy karta va PayPal orqali toʻlov qabul qilish",
  "settings.stripe.secretKey": "Maxfiy kalit (sk_…)",
  "settings.stripe.webhookSecret": "Vebhuk siri (whsec_…)",
  "settings.kaspi.title": "Kaspi: ApiPay",
  "settings.kaspi.intro":
    "Bot, Instagram va WhatsApp’da «Kaspi orqali toʻlash» tugmasi: xaridor Kaspi ilovasida toʻlaydi, pul sizning Kaspi Pay’ga tushadi, buyurtma oʻzi tasdiqlanadi va beriladi. ApiPay’da kassiri ulangan tashkilotingiz kerak. ApiPay kabinetida (Sozlamalar → API kalitlari) vebhuk manzilini koʻrsating:",
  "settings.kaspi.enabled": "Kaspi orqali toʻlov qabul qilish",
  "settings.kaspi.apiKey": "API kaliti (X-API-Key)",
  "settings.kaspi.webhookSecret": "Vebhuk siri",
  "settings.kaspi.testMode":
    "Test rejimi (ApiPay qumdoni: havolalar haqiqiy emas, test toʻlovlari hisobga olinadi)",
  "settings.rk.introResult": "Robokassa shaxsiy kabinetida Result URL ko‘rsating:",
  "settings.rk.introSuccess": ", Success URL",
  "settings.rk.introFail": ", Fail URL",
  "settings.rk.introTail": ", POST usuli, MD5 algoritmi.",
  "settings.rk.enable": "Karta orqali to‘lovni yoqish",
  "settings.rk.test": "Test rejimi",
  "settings.rk.pass1": "Parol #1 (ishchi)",
  "settings.rk.pass2": "Parol #2 (ishchi)",
  "settings.rk.pass1Test": "Test paroli #1",
  "settings.rk.region": "Kassa mamlakati",
  "settings.rk.regionKz": "Qozog‘iston (robokassa.kz, tenge)",
  "settings.rk.regionRu": "Rossiya (robokassa.ru, rubl)",
  "settings.rk.regionHint":
    "Kassa o‘z valyutasida yechadi: karta orqali to‘lov faqat tengedagi (Qozog‘iston) yoki rubldagi (Rossiya) buyurtmalar uchun ko‘rsatiladi.",
  "settings.rk.receipt": "54-FZ chekini yuborish (Robokassa onlayn-kassasi)",
  "settings.rk.sno": "Soliq tizimi",
  "settings.rk.snoAccount": "Shaxsiy kabinetdagidek",
  "settings.rk.tax": "QQS",
  "settings.rk.receiptHint":
    "Chekka buyurtma pozitsiyalari va yetkazib berish kiradi; chegirma pozitsiyalarga taqsimlanadi, chek summasi to‘lov summasiga teng. Kurs va raqamli mahsulot — xizmat, jismoniy — tovar.",
  "settings.rk.pass2Test": "Test paroli #2",
  "settings.ss.title": "Katalog bo‘yicha aqlli qidiruv",
  "settings.ss.intro":
    "Botdagi, Instagram va WhatsAppdagi hamda vitrinadagi matnli qidiruv avval til modeli orqali ma’nosi bo‘yicha mahsulot tanlaydi — masalan, «besh yoshli bolaga tug‘ilgan kun uchun nimadir». Qidiruv o‘chiq, balans bo‘sh, kunlik cheklov tugagan yoki chaqiruv muvaffaqiyatsiz bo‘lsa, oddiy so‘z bo‘yicha qidiruv qoladi. Har bir chaqiruv pul turadi va quyida hisobga olinadi; cheklov — botga kuniga 200 chaqiruv va bir xaridordan 45 soniyada bir martadan ko‘p emas.",
  "settings.ss.noKey":
    "Platformada Anthropic kaliti berilmagan — operator qo‘shmaguncha qidiruv ishlamaydi.",
  "settings.ss.enable": "Aqlli qidiruvni yoqish",
  "settings.ss.on": "Yoqilgan",
  "settings.ss.off": "O‘chirilgan",
  "settings.ss.todayCalls": "Bugungi chaqiruvlar",
  "settings.ss.todaySpend": "Bugungi xarajat",
  "settings.ss.totalSpend": "Jami xarajat",
  "settings.ss.spendFor": "{n} chaqiruv uchun ${usd}",
  "settings.ss.lastError": "Oxirgi xato: {error}",
  "settings.ocr.title": "Cheklarni aniqlash",
  "settings.weekly.title": "Haftalik hisobot",
  "settings.weekly.intro":
    "Har dushanba 9:00 da do‘kon boti o‘tgan hafta natijalarini yuboradi: tushum, to‘lov va topshirish tezligi, qaytgan xaridorlar, «nima o‘zgardi» degan bitta qator, xaridor voronkasi, eng yaxshi kanal va top mahsulotlar. Hisobot admin tilida keladi.",
  "settings.weekly.on": "Yoqilgan",
  "settings.weekly.off": "O‘chirilgan",
  "settings.weekly.noSales":
    "Faol mahsulotlaringiz bo‘lmaguncha hisobot yuborilmaydi: unda faqat nollar bo‘lardi.",
  "settings.autoV3.title": "Yangi avtomatik xabarlar",
  "settings.autoV3.intro":
    "Buyurtma topshirilgandan bir necha kun keyin baho so‘rash, «aksiya ertaga tugaydi» eslatmasi va Instagram hamda WhatsApp’dagi savat eslatmasi. Faqat do‘kon yoza oladigan xaridorlarga yuboriladi va kuniga bitta marketing xabari chegarasiga kiradi. Har soatda kutish ro‘yxatidagi, lekin xabar darhol yetib bormagan xaridorlarga («Mahsulot paydo bo‘ldi») ham yuboradi (vaqt yetmadi yoki sutka ichida marketing xabari bo‘lgan). O‘chiq bo‘lsa, xaridorlarga yuborilmaydi. Har bir funksiya o‘z moduliga ham bog‘liq.",
  "settings.autoV3.on": "Yoqilgan",
  "settings.autoV3.off": "O‘chirilgan",
  "settings.svcNotice.title": "Instagram va WhatsApp xizmat xabarlari",
  "settings.svcNotice.intro":
    "Bu xabarlarni bot sizga Telegram’da yuboradi. Xalaqit berayotganlarini o‘chiring: xaridorlar uchun hech narsa o‘zgarmaydi, bot avvalgidek ishlaydi. Buyurtmalar, cheklar, shikoyatlar va xaridorlar savollari bunga kirmaydi, ular «Xabarnomalar»da sozlanadi. Oxirgi kalit xabarnoma emas: u bot xaridor yuborgan raqamga javob berish-bermasligini hal qiladi.",
  "settings.svcNotice.photo": "Xaridor rasm yubordi, lekin to‘lov kutayotgan buyurtma yo‘q",
  "settings.svcNotice.pause": "Suhbatda bot pauzada: siz xaridorga o‘zingiz javob berdingiz",
  "settings.svcNotice.phone": "Xaridor yozishmada telefon raqamini yubordi",
  "settings.svcNotice.phoneReply":
    "Bot raqamga «Raqamingizni yozib oldim» deb javob beradi (yozishma o‘qilgan bo‘ladi va raqamni o‘tkazib yuborish oson)",
  "settings.print3d.title": "3D bosma studiyasi: buyurtmalar jadvali",
  "settings.print3d.intro":
    "Buyurtmalarni Google Jadvalga kiriting. Bot mijoz savollarini ishchi guruhga yuboradi. Guruhdagi xabarga javob bersangiz, bot javobingizni mijozga yuboradi.",
  "settings.print3d.sheet": "Google Jadvalga havola",
  "settings.print3d.sheetHint":
    "Kirish: «Havolaga ega barcha», o‘quvchi. Ustunlar: Номер, Имя, Телефон, Заказ, Срок, Сумма, Фото, Статус; Номер va Заказ majburiy. Rasm — ochiq Google Disk havolasi.",
  "settings.print3d.badLink": "https://docs.google.com/spreadsheets/… ko‘rinishidagi havola kerak",
  "settings.print3d.auto": "Buyurtmalarni telefon raqami orqali avtomatik tasdiqlash",
  "settings.print3d.autoHint":
    "Bot jadvalni har daqiqada tekshiradi. Mijoz Telegram orqali o‘z raqamini bir marta yuboradi. Ishchi guruhni belgilang va rasm havolasini kiriting. Funksiya yoqilganda yuborilganlik belgisi yo‘q eski qatorlar ham qayta ishlanadi.",
  "settings.print3d.ready": "Mijozga «buyurtma tayyor» deb yozish",
  "settings.print3d.readyHint":
    "«Статус» ustunida «готово» paydo bo‘lganda, mijoz botga oldin yozgan bo‘lsa, bot unga bir marta yozadi.",
  "settings.print3d.group": "Telegram ishchi guruhi ID raqami",
  "settings.print3d.groupHint":
    "Botni ishchi guruhga qo‘shing va guruh ID raqamini kiriting. Guruh ID raqami minus bilan boshlanadi, masalan -1001234567890.",
  "settings.print3d.search": "Bo‘lim yoki sozlama…",
  "settings.print3d.overview.title": "Studiya buyurtmalari",
  "settings.print3d.overview.hint":
    "Buyurtmalarni Google Jadvalga yozing. Rasmli buyurtma kartochkalari va mijoz savollari Telegram ishchi guruhiga keladi.",
  "settings.print3d.overview.set": "Sozlangan",
  "settings.print3d.overview.unset": "Sozlanmagan",
  "settings.print3d.overview.openSheet": "Buyurtmalar jadvalini ochish",
  "settings.print3d.overview.openBot": "Botni ochish",
  "settings.payRemind.title": "To‘lov haqida eslatma",
  "settings.payRemind.intro":
    "Botdagi, Instagram yoki WhatsApp’dagi buyurtma to‘lanmasa, bot xaridorga summa va rekvizitlarni bir marta eslatadi. Instagram va WhatsApp’da — faqat xaridor so‘nggi sutkada do‘konga yozgan bo‘lsa.",
  "settings.payRemind.off": "Eslatmaslik",
  "settings.payRemindHold.label": "Shubhali buyurtmalar bo‘yicha eslatmaslik",
  "settings.payRemindHold.hint":
    "Agar xaridorda ochiq murojaat bo‘lsa (boshqa mahsulot haqida so‘ragan, chekni sizga to‘g‘ridan-to‘g‘ri yuborgan) yoki bu buyurtmadan keyin boshqasini rasmiylashtirgan bo‘lsa, bot to‘lov haqida eslatmaydi. Sizga xabar keladi: buyurtmani bekor qiling yoki to‘lovni tasdiqlang.",
  "settings.payRemind.after": "Rasmiylashtirilgandan {n} soat keyin",
  "settings.chatExpire.label": "Chatdagi to‘lanmagan buyurtmalarni bekor qilish",
  "settings.chatExpire.off": "Bekor qilmaslik",
  "settings.chatExpire.after": "Rasmiylashtirilgandan {n} soat keyin",
  "settings.chatExpire.hint":
    "Bot, Instagram yoki WhatsApp’dan kelgan chek va to‘lovsiz buyurtma tanlangan vaqtdan keyin bekor qilinadi, mahsulot omborga qaytadi, ballar va promokod xaridorga qaytariladi. Xaridorga xabar yuborilmaydi. Yoqishdan oldin rasmiylashtirilgan buyurtmalar bekor qilinmaydi. Odatda o‘chirilgan.",
  "settings.emailAsk.title": "To‘lovdan keyin pochta (Instagram)",
  "settings.emailAsk.intro":
    "Materiallar har doim yozishmaga keladi. Yoqilgan — chekdan keyin bot pochtani so‘raydi va nusxasini yuboradi. O‘chirilgan — so‘ramaydi; xaridor o‘zi «pochtaga» desa, bot manzilni so‘rab, xat yuboradi.",
  "settings.emailAsk.label": "Chekdan keyin pochtani so‘rash",
  "settings.emailOptional.label": "Pochta ixtiyoriy",
  "settings.emailOptional.hint":
    "Pochta haqidagi savolga xaridor «vatsap», «shu yerga», «instagramga», «kerak emas» deb javob bersa — bot bir marta fayllar chek tekshirilgach yozishmaga kelishini yozadi va pochtani boshqa so‘ramaydi. Manzilni baribir yozsa, u saqlanadi.",
  "settings.receiptText.title": "Chek matn bilan",
  "settings.receiptText.intro":
    "Kaspi ba’zan skrinshot qilishga ruxsat bermaydi va xaridor chek matnini qo‘yadi: «Оплата совершена 800 ₸ … № чека QR…» yoki bank xabarnomasi «Покупка: 1 700 ₸, ИП …». Yoqilgan — bot bunday matnni chek sifatida qabul qiladi (bu «to‘ladim» degan gap emas, chek ekanini SI hal qiladi): «Chekni qabul qildim, tekshiruvga yuboraman» deb javob beradi, buyurtma esa sizga chek matni bilan tasdiqlash uchun keladi, xuddi rasm kabi. Avtotekshiruv matnni o‘qimaydi: pul tushganini o‘zingiz tekshiring.",
  "settings.receiptText.label": "Chekni matn bilan qabul qilish",
  "settings.payChat.title": "Yozishmadagi to‘lov va cheklar",
  "settings.payChat.intro":
    "Instagram va WhatsApp. Xaridor nima yozganini («o‘tmayapti», «skrinshot yuklanmayapti») so‘zlar ro‘yxati emas, SI tushunadi. Xabar har doim «Chat»da qoladi. Javob matnlari «Sozlamalar → Bot matni → Instagram» bo‘limida o‘zgartiriladi.",
  "settings.payChat.failedLabel": "Xaridor to‘lov o‘tmaganini yozsa, chekni qabul qilmaslik",
  "settings.payChat.failedHint":
    "«O‘tmayapti» yozuvli rasm yoki rasm va ketidan «O‘tmayapti» — chek emas. Bot «To‘lov o‘tmaganga o‘xshaydi. Qayta to‘lab ko‘ring yoki qaysi bank ekanini yozing» deb javob beradi, buyurtma «to‘lovni kutmoqda» holatida qoladi, savol sizga keladi. Agar chek yozilib ulgurgan bo‘lsa (15 daqiqadan oldin emas), u olib tashlanadi va sizga xabar keladi. Keyin xaridor qanday to‘lashni so‘rasa yoki bankini aytsa, bot to‘lov qadamini (rekvizitlar yoki havola) qayta yuboradi — yarim soatda bir martadan ko‘p emas.",
  "settings.payChat.offerLabel": "Skrinshot yuborilmasa, chekni matn bilan taklif qilish",
  "settings.payChat.offerHint":
    "Xaridor «skrinshot yuklanmayapti», «chekni WhatsApp’ga yuborsam bo‘ladimi?» deb yozadi — bot bir buyurtmaga bir marta chek matnini operatsiya raqami va summasi bilan shu yerga nusxalashni taklif qiladi. «Chekni matn bilan qabul qilish» yoqilganda ishlaydi. Keyingi shunday xabarlar sizga keladi.",
  "settings.payChat.numberLabel":
    "Buyurtmadan keyin darhol mahsulot raqami — avval buyurtma haqida",
  "settings.payChat.numberHint":
    "To‘lanmagan buyurtmadan keyingi dastlabki 30 daqiqada xaridor «3» deb yozadi — bot 003 mahsulotni ochmaydi, «#N buyurtma to‘lovni kutmoqda. Bekor qilish uchun «Отмена» deb yozing. Boshqa mahsulot kerak bo‘lsa — raqamini yana yuboring» deb javob beradi. Bir buyurtmaga bir marta.",
  "settings.payChat.resendLabel": "14 kundan eski buyurtmani qayta yuborishdan oldin so‘rash",
  "settings.payChat.resendHint":
    "Xaridor pochta yubordi yoki materiallarni so‘raydi, lekin oxirgi buyurtmasiga 14 kundan oshgan. Bot «Oxirgi buyurtmangiz — №N, 10.09 (…). Qayta yuboraymi? «Ha» deb javob bering» deb so‘raydi va faqat «ha» deganidan keyin yuboradi. Boshqa javob sizga keladi.",
  "settings.triage.title": "Savolsiz xabarlar va boshqa davlatlardan to‘lov",
  "settings.triage.intro":
    "Direct yoki WhatsApp’ga qanday xabar kelganini so‘zlar ro‘yxati emas, SI tushunadi. Xabar har doim «Chat»da qoladi. Saralash do‘konning SI-balansini sarflaydi (har xabarga sentning bir qismi); balans tugasa, xabarlar avvalgidek sizga keladi.",
  "settings.triage.keepUnreadLabel": "Oddiy xabarlarga javob bermaslik",
  "settings.triage.keepUnreadHint":
    "Bot buyurtmaga aloqasi yo‘q xabarlarga javob bermaydi: boshqa davlatdan to‘lov haqidagi savollar, «qanday olsam bo‘ladi?», «bir nechta material bitta chek bilan mumkinmi?», botda yo‘q material nomi. Savol sizga murojaat bo‘lib keladi, Instagram’dagi dialog esa o‘qilmagan qoladi — botning har qanday javobi uni o‘qilgan deb belgilagan bo‘lardi. Tugmalar, material kodlari, buyurtma va chekni bot avvalgidek yuritadi. Bu yoqilganda quyidagi kalitlar ishlamaydi.",
  "settings.triage.chatterLabel": "«Rahmat», emoji va «+» uchun murojaat ochmaslik",
  "settings.triage.chatterHint":
    "«Rahmat! 🌹», «Barakalla!», «🔥», «+», «Obuna bo‘ldim» savol va iltimossiz — bot jim turadi, murojaat ochilmaydi. Buyurtma topshirilgach «rahmat» deyilsa, bot avvalgidek «Rahmat»ga javob» matni bilan bir marta javob beradi. «Rahmat, qachon keladi?» — bu savol, u sizga keladi.",
  "settings.triage.foreignLabel": "Boshqa davlatlardan to‘lov haqida javob berish",
  "settings.triage.foreignHint":
    "Xaridor sizda to‘lov usuli yo‘q davlatdan qanday to‘lashni so‘raydi («Belarus rublida bo‘ladimi?», «O‘zbekistondanman, qanday to‘layman?»). Bot sutkada bir marta u yerdan to‘lov ulanayotganini va siz yozishingizni aytadi, savol esa sizga murojaat bo‘lib keladi. Matn — «Sozlamalar → Bot matni → Instagram → Boshqa davlatdan to‘lov». Rossiya bunga kirmaydi: uning o‘z to‘lovi bor.",
  "settings.triage.kaspiForeign":
    "Shunday davlatdan xaridor Kaspi o‘tkazmasini tanlab, «Bo‘lmaydi» deb yozsa — bot bir buyurtmaga bir marta Kaspi faqat Qozog‘iston kartalarini qabul qilishini va uning davlatidan to‘lov ulanayotganini aytadi, bankni so‘ramaydi. Matn — «Bot matni → Instagram → Boshqa davlatdan Kaspi».",
  "settings.triage.howToBuyLabel":
    "«Купить» tugmasidan keyin «qanday olaman?» savoliga javob berish",
  "settings.triage.howToBuyHint":
    "Xaridor «Купить» tugmali xabarni oldi va «Qanday olsa bo‘ladi?», «qanday buyurtma beraman?» deb so‘raydi, buyurtma esa hali yo‘q. Bot «Materialni olish uchun xabar ostidagi «Купить» tugmasini bosing» deb javob beradi va tugmani qayta yuboradi, 30 daqiqada bir martadan ko‘p emas. Buyurtma to‘lovni kutayotganda bot bunday javob bermaydi. Matn — «Bot matni → Instagram → Materialni qanday olish mumkin».",
  "settings.triage.severalLabel":
    "«Bir nechta material bitta chek bilan bo‘ladimi?» savoliga javob berish",
  "settings.triage.severalHint":
    "Xaridor bir nechta materialni bitta buyurtma yoki bitta chek bilan sotib olish yoki to‘lash mumkinmi, deb so‘raydi («Shu 2 ta materialni bitta chek bilan olsa bo‘ladimi?»). Bot sutkada bir marta savol sizda ekanini va siz yozishingizni aytadi, savol esa sizga murojaat bo‘lib keladi. Matn — «Bot matni → Instagram → Bir nechta material bitta chek bilan».",
  "settings.triage.requestLabel": "Botda yo‘q material nomiga javob berish",
  "settings.triage.requestHint":
    "Xaridor material nomini yozadi, bunday nomli qoida yoki mahsulot esa yo‘q («Классный уголок», «Материал для доски»). Bu material so‘rovi ekanini SI tushunadi. Bot sutkada bir marta savol sizda ekanini aytadi va «Katalog» tugmasini yuboradi; savol sizga murojaat bo‘lib keladi, takrorlar o‘sha murojaatga javobsiz tushadi. Matn — «Bot matni → Instagram → Botda yo‘q material».",
  "settings.triage.foreignOrder":
    "Xaridor shunday davlatdan ekanini aytib, «Купить» tugmasini bossa, bot buyurtmani rasmiylashtiradi, lekin Kaspi va RF kartasini ko‘rsatmaydi: buyurtma raqamini va qanday to‘lashni siz yozishingizni aytadi, savol sizga murojaat bo‘lib keladi. Matn — «Bot matni → Instagram → To‘lovsiz davlatdan buyurtma».",
  "settings.ocr.intro":
    "Botga yuborilgan chekni SI o‘qiydi: summa, valyuta, sana, operatsiya raqami, qabul qiluvchi. Bot uni buyurtma, rekvizitlaringiz va oldingi cheklar bilan solishtiradi va xabarnomada hamda buyurtma kartasida yozadi: «mos keldi», sabablari bilan «shubhali» (tahrir izlari, «ishlov berilmoqda», chek buyurtmadan oldin) yoki «takror». To‘lovsiz yoki to‘lov xatosi bor skrinni bot qayta yuborishni so‘raydi. Chekni bank tasdiqlamaydi — pul tushganini o‘z bankingizda tekshiring. Narxi — SI balansidan 1000 ta chek uchun taxminan $1.",
  "settings.ocr.noKey":
    "Platformada SI kaliti berilmagan — operator qo‘shmaguncha cheklar qo‘lda tekshiruvga ketadi.",
  "settings.ocr.auto": "Cheklarni avtotekshirish",
  "settings.ocr.on": "Avtotekshirish yoqilgan",
  "settings.ocr.off": "O‘chirilgan — o‘zingiz tekshirasiz",
  "settings.ocr.deliver": "Chek mos kelsa, buyurtmani darhol berish",
  "settings.ocr.deliverOn": "Mos chek buyurtmani sizning tugmangizsiz o‘zi beradi",
  "settings.ocr.deliverOff":
    "O‘chirilgan — siz tugma bilan tasdiqlaysiz, bot faqat maslahat beradi",
  "settings.watermark.title": "PDF’ni qayta sotishdan himoya",
  "settings.watermark.intro":
    "Beriladigan PDF’ning har bir sahifasiga kim sotib olgani yoziladi: lotincha ism, @login yoki pochta va buyurtma raqami. Katalogdagi asl fayl o‘zgarmaydi.",
  "settings.watermark.switch": "PDF’dagi suv belgisi",
  "settings.watermark.on": "Yoqilgan",
  "settings.watermark.off": "O‘chirilgan",
  "settings.courseInBot.title": "Kurs botda",
  "settings.courseInBot.intro":
    "Oʻquvchi kursni bot bilan chatda oʻtadi: toʻlovdan keyin «Kurs ochildi ✅» xabari «▶️ 1-darsni boshlash» tugmasi bilan keladi, har bir dars ostida esa — «Keyingi dars →», agar u ochiq boʻlsa. Kurs sahifasiga havola «Saytda ochish» tugmasi boʻlib qoladi.",
  "settings.courseInBot.switch": "Kursni botda oʻtish",
  "settings.courseInBot.on": "Yoqilgan",
  "settings.courseInBot.off": "Oʻchirilgan — toʻlovdan keyin kurs sahifasiga havola keladi",
  "settings.lessonsByBot.intro":
    "Sotuvchi o‘z botiga shaxsiy xabarda video (2 GB gacha) yoki video havolasini dars nomi yozilgan izoh bilan yuboradi, masalan «1.2 Materiallar», — bot darsni kurs oxiriga qo‘shadi. Mavjud dars raqamli izoh («1.1») videoni shu darsga, oxirgi dars izohi bilan bir xil izoh ham unga qo‘shadi. O‘quvchi videoni to‘g‘ridan-to‘g‘ri chatda oladi, ulashib bo‘lmaydi. Kurslar bir nechta bo‘lsa va raqam yordam bermasa, bot qaysi biriga ekanini so‘raydi. Javobda «Darsni ko‘rish» va «Bu videoni olib tashlash» tugmalari bor. Xaridorlar buni ko‘rmaydi.",
  "settings.lessonsByBot.switch": "Darslarni botga xabar orqali qo‘shish",
  "settings.lessonsByBot.off": "O‘chirilgan — darslar faqat panelda qo‘shiladi",
  "settings.proofEta.intro":
    "O‘quvchi chek yuborganda bot uni kim va qachon tekshirishini yozadi: «Ais uni bugun 20:00 gacha tekshiradi» — «Bot matnlari»dagi ish vaqti bo‘yicha (bo‘lmasa — vaqtsiz) — va javob shu chatga kelishini aytadi. O‘chirilgan — «Sotuvchi tasdig‘ini kuting».",
  "settings.proofEta.switch": "Chekni kim va qachon tekshirishini yozish",
  "settings.proofEta.off": "O‘chirilgan — «Sotuvchi tasdig‘ini kuting»",
  "settings.proofEta.checker": "Chekni kim tekshiradi",
  "settings.proofEta.checkerHint": "Xaridor uchun matndagi ism. Bo‘sh bo‘lsa — «Sotuvchi».",
  "settings.proofEta.save": "Ismni saqlash",
  "settings.ocr.month": "Shu oyda aniqlandi",
  "settings.ocr.total": "Jami",
  "settings.team.title": "Jamoa",
  "settings.team.add": "+ Foydalanuvchi",
  "settings.team.intro":
    "Menejer buyurtmalar, mahsulotlar, xaridorlar, chat va xabarnomalarni yuritadi; «faqat ko‘rish» — faqat ko‘radi va yuklab oladi. Sozlamalar, to‘lov, modullar va jamoa — faqat egasida. Kim nima qilgani buyurtma tarixida ko‘rinadi.",
  "settings.team.loading": "Yuklanmoqda…",
  "settings.team.onlyYou": "Hozircha faqat siz.",
  "settings.team.deleteConfirm": "{username} foydalanuvchisini o‘chirasizmi? U endi kira olmaydi.",
  "settings.team.username": "Login",
  "settings.team.usernameHint": "lotin harflari, raqamlar, «_», kamida 3 belgi",
  "settings.team.name": "Ism",
  "settings.team.role": "Rol",
  "settings.team.roleManager": "Menejer — buyurtmalar, mahsulotlar, chat, xabarnomalar",
  "settings.team.roleAdmin":
    "Administrator — tarif, to‘lovlar, jamoa va do‘konni o‘chirishdan tashqari hammasi",
  "settings.team.roleViewer": "Faqat ko‘rish — faqat ko‘rish va yuklab olish",
  "settings.team.roleAccountant":
    "Buxgalter — buyurtmalar, to‘lovlar, cheklar, tushum va xaridor kontaktlarisiz buyurtmalarni yuklab olish",
  "settings.team.newPassword": "Yangi parol (bo‘sh — o‘zgartirmaslik)",
  "settings.team.password": "Parol",
  "settings.team.passwordHint": "kamida 8 belgi",
  "settings.team.invite": "Havola orqali taklif qilish",
  "settings.team.inviteIntro":
    "Odam sizning havolangiz orqali login va parolni oʻzi oʻylab topadi. Havola bir marta ishlaydi va 7 kun amal qiladi.",
  "settings.team.inviteCreate": "Havola yaratish",
  "settings.team.inviteLinkOnce":
    "Havola faqat bir marta koʻrsatiladi — uni odamga yuboring. U bir marta ishlaydi va {date} gacha amal qiladi.",
  "settings.team.inviteCopy": "Nusxalash",
  "settings.team.inviteCopied": "Nusxalandi",
  "settings.team.invitePending": "Javob kutilmoqda",
  "settings.team.inviteRevoke": "Bekor qilish",
  "settings.team.inviteRevokeConfirm": "Taklif bekor qilinsinmi? Havola ishlamay qoladi.",
  "settings.team.inviteUntil": "{date} gacha",
  "settings.team.journal": "Jurnal",
  "staffInvite.title": "Jamoaga taklif",
  "staffInvite.intro": "«{shop}» doʻkoni sizni jamoasiga taklif qiladi, roli: {role}.",
  "staffInvite.username": "Login",
  "staffInvite.name": "Ism",
  "staffInvite.password": "Parol",
  "staffInvite.passwordHint": "kamida 8 belgi",
  "staffInvite.submit": "Qabul qilish va kirish yaratish",
  "staffInvite.invalid":
    "Havola yaroqsiz: muddati tugagan, ishlatilgan yoki bekor qilingan. Egasidan yangisini yuborishni soʻrang.",
  "staffInvite.done": "Tayyor. Endi oʻz loginingiz bilan kiring.",
  "staffInvite.login": "Kirish",
  "settings.api.scope": "Kalit huquqlari",
  "settings.api.scopeWrite": "Tovarlarni oʻqish va tahrirlash (qoldiq, narx)",
  "settings.api.scopeRead": "Faqat oʻqish",
  "settings.api.scopeReadOn": "Huquqlar: faqat oʻqish.",
  "settings.api.scopeWriteOn": "Huquqlar: oʻqish va tovarlarni tahrirlash.",
};
