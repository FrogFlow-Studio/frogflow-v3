// Создано scripts/assistant-catalog.ts — не править руками.
// Пересобрать: node scripts/assistant-catalog.ts
import type { CatalogEntry } from "@/core/assistant/agent/catalog-types";

export const ADMIN_CATALOG: CatalogEntry[] = [
 {
  "name": "storeAboutFn",
  "file": "admin/about.functions",
  "method": "GET",
  "doc": "Страница «О магазине» (core/storefront/about): читают все сотрудники, меняет владелец.",
  "hint": "Страница: /admin/settings. Зовёт core/storefront/about.server (aboutView)",
  "input": ""
 },
 {
  "name": "saveStoreAboutFn",
  "file": "admin/about.functions",
  "method": "POST",
  "doc": "Сохранить «О магазине»: описание, телефон и прочие контакты витрины.",
  "hint": "Страница: /admin/settings. Роль admin. Зовёт core/storefront/about.server (saveAbout)",
  "input": "z .object({ description: z.string().max(ABOUT_LIMITS.description), phone: z.string().max(ABOUT_LIMITS.phone), address: z.string().max(ABOUT_LIMITS.address), hours: z.string().max(ABOUT_LIMITS.hours), delivery: z.string().max(ABOUT_LIMITS.delivery), payment: z.string().max(ABOUT_LIMITS.payment), })"
 },
 {
  "name": "adminLogin",
  "file": "admin/admin-auth.functions",
  "method": "POST",
  "doc": "Админка продавца: вход и выход продавца (пароль, Telegram). Каждая серверная функция начинается с гварда (requireAdmin…): контекст арендатора берётся из сессии, подключение к базе — под его ролью.",
  "hint": "Страница: /admin/login. Зовёт app/admin/admin.server (resolveAdminLogin, checkAdminPassword); app/auth/session.server (appSession); app/auth/session-id (issueSession, operatorSessionMark)",
  "input": "z.object({ username: z.string().min(1), password: z.string().min(1) })"
 },
 {
  "name": "adminTgLoginRequest",
  "file": "admin/admin-auth.functions",
  "method": "POST",
  "doc": "Вход владельца через Telegram (app/auth/tg-login.server): бот магазина присылает владельцу одноразовую ссылку. Ответ всегда один и тот же — по нему не узнать, есть ли логин и привязан ли Telegram.",
  "hint": "Страница: /admin/login. Зовёт app/admin/admin.server (resolveAdminLogin); app/auth/login-guard.server (clientIp, loginDelay); core/tenant/directory (servedByV2)",
  "input": "z.object({ username: z.string().min(1).max(100) })"
 },
 {
  "name": "adminTgLoginConsume",
  "file": "admin/admin-auth.functions",
  "method": "POST",
  "doc": "Служебная: вход в админку по ссылке из Telegram. Помощнику не нужна.",
  "hint": "Страница: /admin/tg-login. Зовёт core/tenant/resolve.server (resolveTenant, tenantContext); core/tenant/directory (servedByV2); app/auth/tg-login.server (consumeLoginToken)",
  "input": "z.object({ b: z.string().uuid(), t: z.string().min(1).max(100) })"
 },
 {
  "name": "adminLogout",
  "file": "admin/admin-auth.functions",
  "method": "POST",
  "doc": "Служебная: выйти из админки. Помощнику не нужна.",
  "hint": "Страница: /admin. Зовёт app/auth/session.server (appSession); app/auth/revocation.server (revokeSession)",
  "input": ""
 },
 {
  "name": "aiBalanceFn",
  "file": "admin/ai-balance.functions",
  "method": "GET",
  "doc": "ИИ-баланс магазина: остаток в долларах и история списаний.",
  "hint": "Страница: /admin/ai-balance «ИИ-баланс». Зовёт core/ai/balance (aiBalancePeek, aiJournal); core/ai/pure (AI_START_USD); core/pricing/pricing (convertForTenant)",
  "input": ""
 },
 {
  "name": "aiBalanceCardFn",
  "file": "admin/ai-balance.functions",
  "method": "GET",
  "doc": "Карточка баланса на главной: только владельцу, без журнала и курса.",
  "hint": "Страница: /admin «Обзор». Зовёт core/ai/balance (aiBalancePeek); core/ai/pure (AI_START_USD)",
  "input": ""
 },
 {
  "name": "aiTopupFn",
  "file": "admin/ai-balance.functions",
  "method": "POST",
  "doc": "Пополнить ИИ-баланс на сумму в долларах (выставляет оплату).",
  "hint": "Страница: /admin/ai-balance «ИИ-баланс». Зовёт app/operator/ai-topup.server (createAiTopup); core/billing/pay/kaspi-link (qrSvg)",
  "input": "z.object({ usd: z.number().min(AI_TOPUP_MIN_USD).max(AI_TOPUP_MAX_USD) })"
 },
 {
  "name": "explainSalesFn",
  "file": "admin/analytics.functions",
  "method": "POST",
  "doc": "ИИ-разбор «Аналитики»: тратит ИИ-баланс клиента, поэтому — не ниже менеджера (бухгалтеру закрыто). Ничего не сохраняет: текст показывается на странице.",
  "hint": "Страница: /admin/analytics «Аналитика». Роль manager. Зовёт core/assistant/assistant.server (explainSales); core/assistant/sales-digest.server (salesDigest); lib/preview (previewReadonly, PREVIEW_AI_OFF)",
  "input": "z .object({ days: z.union([z.literal(7), z.literal(30), z.literal(90)]), lang: z.enum([\"ru\", \"kk\", \"en\", \"uz\"]).optional(), })"
 },
 {
  "name": "apiKeyStatusFn",
  "file": "admin/api-key.functions",
  "method": "GET",
  "doc": "Есть ли у магазина ключ API и когда создан.",
  "hint": "Страница: /admin/settings. Зовёт core/api/public-api (loadApiKeyMeta, loadApiKeyUse)",
  "input": ""
 },
 {
  "name": "createApiKeyFn",
  "file": "admin/api-key.functions",
  "method": "POST",
  "doc": "Новый ключ взамен прежнего: прежний перестаёт работать сразу, новый виден один раз.",
  "hint": "Страница: /admin/settings. Зовёт core/api/public-api (createApiKey)",
  "input": "z.object({ scope: z.enum([\"read\", \"write\"]) })"
 },
 {
  "name": "revokeApiKeyFn",
  "file": "admin/api-key.functions",
  "method": "POST",
  "doc": "Отозвать ключ API магазина: внешние интеграции перестанут работать.",
  "hint": "Страница: /admin/settings. Зовёт core/api/public-api (revokeApiKey)",
  "input": ""
 },
 {
  "name": "assistDescriptionFn",
  "file": "admin/assistant.functions",
  "method": "POST",
  "doc": "Черновик описания товара от ИИ по названию и ключевым словам (не сохраняет).",
  "hint": "Страница: /admin/products_/$id. Роль manager. Зовёт core/assistant/assistant.server (assistText)",
  "input": "z .object({ name: z.string().max(200), description: z.string().max(4000).default(\"\"), keywords: z.string().max(500).default(\"\"), price: z.number().nonnegative().max(1e9).nullable().optional(), currency: z.string().max(8).nullable().optional(), kind: z.enum([\"digital\", \"physical\"]).nullable().optional(), lang, }); где lang = z.enum([\"ru\", \"kk\", \"en\", \"uz\"]).optional()"
 },
 {
  "name": "assistPostFn",
  "file": "admin/assistant.functions",
  "method": "POST",
  "doc": "Черновик поста в Instagram о товаре от ИИ (не публикует).",
  "hint": "Страница: /admin/posts «Пост, Reels или сторис в Instagram магазина — сразу или по расписанию. Публикует Zernio, тот же, что отвечает в Direct.». Модуль instagram, роль manager. Зовёт core/assistant/assistant.server (assistText); core/assistant/product-input.server (productForPost)",
  "input": "z.object({ productId: z.string().uuid(), lang }); где lang = z.enum([\"ru\", \"kk\", \"en\", \"uz\"]).optional()"
 },
 {
  "name": "shopAuditFn",
  "file": "admin/audit.functions",
  "method": "GET",
  "doc": "Журнал действий команды магазина — только владельцу; `who` — действия одного человека.",
  "hint": "Страница: /admin/log «Журнал действий». Роль admin. Зовёт app/admin/audit.server (listShopActions); core/auth/roles (normalizeLogin)",
  "input": "z.object({ who: z.string().max(40).optional() }).parse(d ?? {})"
 },
 {
  "name": "previewAutoMessageFn",
  "file": "admin/automsg-preview.functions",
  "method": "POST",
  "doc": "Как будет выглядеть автосообщение (брошенная корзина, возврат, похожие товары) с текущими правками.",
  "hint": "Зовёт app/admin/automsg-preview.server (buildPreview)",
  "input": "input; где input = z.object({ kind: z.enum([\"cart\", \"winback\", \"similar\"]), /** Несохранённые правки формы: разбираются теми же parse*, что и сохранение. */ draft: z.record(z.string(), z.unknown()).optional(), })"
 },
 {
  "name": "sendAutoPreviewFn",
  "file": "admin/automsg-preview.functions",
  "method": "POST",
  "doc": "Прислать пробное автосообщение (корзина, возврат, похожие) продавцу в Telegram.",
  "hint": "Зовёт app/admin/automsg-preview.server (buildPreview, sendPreviewToSeller); app/admin/locale.server (adminTFor)",
  "input": "input; где input = z.object({ kind: z.enum([\"cart\", \"winback\", \"similar\"]), /** Несохранённые правки формы: разбираются теми же parse*, что и сохранение. */ draft: z.record(z.string(), z.unknown()).optional(), })"
 },
 {
  "name": "orderBatchCountFn",
  "file": "admin/batch.functions",
  "method": "GET",
  "doc": "Сколько заказов по фильтру: кнопка «Выбрать все N». Постранично, без тихого предела.",
  "hint": "Страница: /admin/orders «Заказы». Зовёт core/orders/admin (orderIdsForFilter)",
  "input": "filterSchema.parse(d ?? {}); где filterSchema = z.object({ status: z.string().optional(), q: z.string().optional(), pickup: z.enum([\"today\", \"tomorrow\", \"overdue\", \"nodate\"]).optional(), unpaid: z.boolean().optional(), assembly: z.literal(\"today\").optional(), })"
 },
 {
  "name": "packingBatchFn",
  "file": "admin/batch.functions",
  "method": "GET",
  "doc": "Листы сборки для печати по выбранным заказам (номера заказов или фильтр).",
  "hint": "Страница: /admin/print-batch. Зовёт core/orders/batch (packingSlips)",
  "input": "printable; где printable = z .object({ ids: z.array(z.number().int().positive()).max(BATCH_MAX).optional(), filter: filterSchema.optional(), }) .refine((s) => Boolean(s.ids) !== Boolean(s.filter), \"ids или filter\")"
 },
 {
  "name": "deliveryLabelsFn",
  "file": "admin/batch.functions",
  "method": "GET",
  "doc": "Наклейки доставки для печати по выбранным заказам.",
  "hint": "Страница: /admin/print-batch. Зовёт core/orders/batch (deliveryLabels)",
  "input": "printable; где printable = z .object({ ids: z.array(z.number().int().positive()).max(BATCH_MAX).optional(), filter: filterSchema.optional(), }) .refine((s) => Boolean(s.ids) !== Boolean(s.filter), \"ids или filter\")"
 },
 {
  "name": "assembleOrdersFn",
  "file": "admin/batch.functions",
  "method": "POST",
  "doc": "Перевести выбранные заказы (номера или фильтр) в «Собран» разом.",
  "hint": "Страница: /admin/orders «Заказы». Зовёт app/admin/admin.server (assembleOrdersAndNotify)",
  "input": "selection; где selection = z .object({ ids: z.array(z.number().int().positive()).max(5000).optional(), filter: filterSchema.optional(), }) .refine((s) => Boolean(s.ids) !== Boolean(s.filter), \"ids или filter\")"
 },
 {
  "name": "botLookFn",
  "file": "admin/bot-look.functions",
  "method": "GET",
  "doc": "Внешний вид бота в Telegram: языки, приветствие, кнопки меню.",
  "hint": "Страница: /admin/bot-look «Внешний вид бота». Зовёт app/admin/bot-look.server (botLook)",
  "input": ""
 },
 {
  "name": "saveBotLookFn",
  "file": "admin/bot-look.functions",
  "method": "POST",
  "doc": "Изменить внешний вид бота: языки, приветствие и кнопки меню (порядок, названия, скрытые, свои).",
  "hint": "Страница: /admin/bot-look «Внешний вид бота». Зовёт app/admin/bot-look.server (saveBotLook)",
  "input": "z .object({ languages: z.array(z.enum(SUPPORTED_LOCALES)).max(4), menu, welcome: words(BOT_TEXT_MAX * 2), }); где menu = z.object({ rows: z .array(z.array(z.union([z.enum(MENU_KEYS), own])).max(20)) .max(40) .optional(), hidden: z.array(z.enum(MENU_KEYS)).optional(), labels: z.record(z.enum(MENU_KEYS), words(LABEL_MAX * 2)).optional(), own: z .array( z.object({ id: z.string().regex(/^[a-z0-9]{1,16}$/), label: words(LABEL_MAX * 2), text: words(BOT_TEXT_MAX * 2), url: z.string().max(500).optional(), }), ) .max(OWN_MAX) .optional(), })"
 },
 {
  "name": "botPreviewFn",
  "file": "admin/bot-preview.functions",
  "method": "GET",
  "doc": "Как бот покажет приветствие или товар покупателю (предпросмотр, язык на выбор).",
  "hint": "Страница: /admin/bot-preview «Предпросмотр бота». Зовёт app/admin/bot-preview.server (botPreview)",
  "input": "z .object({ locale: z.enum(SUPPORTED_LOCALES).optional(), productId: z.string().uuid().optional(), }) .parse(d ?? {}),"
 },
 {
  "name": "botPreviewProductsFn",
  "file": "admin/bot-preview.functions",
  "method": "GET",
  "doc": "Поиск товаров для предпросмотра бота по словам.",
  "hint": "Страница: /admin/bot-preview «Предпросмотр бота». Зовёт app/admin/bot-preview.server (botPreviewProducts)",
  "input": "z.object({ q: z.string().trim().min(1).max(100) })"
 },
 {
  "name": "botTextsFn",
  "file": "admin/bot-texts.functions",
  "method": "GET",
  "doc": "Тексты бота (приветствие, ответы, часы работы) по каналам и языкам.",
  "hint": "Страница: /admin/bot-texts «Тексты бота». Зовёт app/admin/bot-texts.server (botTexts)",
  "input": ""
 },
 {
  "name": "saveBotTextFn",
  "file": "admin/bot-texts.functions",
  "method": "POST",
  "doc": "Изменить текст бота по ключу и каналу, на всех языках сразу.",
  "hint": "Страница: /admin/bot-texts «Тексты бота». Зовёт app/admin/bot-texts.server (saveBotText)",
  "input": "z .object({ key: z.enum(BOT_TEXT_KEYS), channel: z.enum(BOT_TEXT_CHANNELS), texts: z.object( Object.fromEntries(SUPPORTED_LOCALES.map((l) => [l, text.optional()])) as Record< (typeof SUPPORTED_LOCALES)[number], z.ZodOptional<typeof text> >, ), }); где text = z .string() .max(BOT_TEXT_MAX * 2) .nullable()"
 },
 {
  "name": "saveWorkHoursFn",
  "file": "admin/bot-texts.functions",
  "method": "POST",
  "doc": "Часы работы магазина (с какого по какой час, по дням).",
  "hint": "Страница: /admin/bot-texts «Тексты бота». Зовёт app/admin/bot-texts.server (saveWorkHours)",
  "input": "z .object({ hours: z .object({ open: z.number().int().min(0).max(24), close: z.number().int().min(0).max(24) }) .nullable(), })"
 },
 {
  "name": "moreBroadcastsFn",
  "file": "admin/broadcasts.functions",
  "method": "GET",
  "doc": "Следующая страница истории рассылок («Показать ещё»).",
  "hint": "Страница: /admin/broadcasts «Рассылки». Зовёт core/broadcasts/broadcasts (listBroadcasts)",
  "input": "z.object({ offset: z.number().int().min(0).max(100000) })"
 },
 {
  "name": "broadcastsFn",
  "file": "admin/broadcasts.functions",
  "method": "GET",
  "doc": "Рассылки магазина: прошедшие и запланированные, со статистикой.",
  "hint": "Страница: /admin/broadcasts «Рассылки». Зовёт core/broadcasts/broadcasts (listBroadcasts, audienceCountries); core/settings/settings (getSettings); core/db/page (pageAll)",
  "input": ""
 },
 {
  "name": "audienceCountFn",
  "file": "admin/broadcasts.functions",
  "method": "GET",
  "doc": "Сколько покупателей получит рассылку при такой аудитории и канале.",
  "hint": "Модуль wa_broadcasts. Зовёт core/broadcasts/segments (parseSegment); core/broadcasts/broadcasts (resolveWhatsAppAudience, resolveAudience)",
  "input": "z .object({ audience: audienceSchema, countryCode: z.string().max(3).optional(), channel: channelSchema, segment: segmentSchema, }); где audienceSchema = z.enum([\"all\", \"buyers\", \"non_buyers\", \"country\", \"test\"]); channelSchema = z.enum([\"telegram\", \"whatsapp\"]).default(\"telegram\"); segmentSchema = z.record(z.string(), z.unknown()).optional()"
 },
 {
  "name": "createBroadcastFn",
  "file": "admin/broadcasts.functions",
  "method": "POST",
  "doc": "Создать рассылку покупателям: текст, канал, аудитория, время.",
  "hint": "Страница: /admin/broadcasts «Рассылки». Зовёт core/broadcasts/broadcasts (createBroadcast, cancelBroadcast); channels/zernio/templates.server (ownsWhatsAppAccount); core/whatsapp/templates (templateParamCount)",
  "input": "z .object({ channel: channelSchema, text: z.string().max(4000).default(\"\"), /** A/B-тест: второй текст — половине аудитории (core/broadcasts/ab). */ textB: z.string().max(4000).optional(), photoKeys: z.array(z.string().min(1).max(300)).max(10).default([]), productIds: z.array(uuid).max(8).default([]), showCatalog: z.boolean().default(false), /** Кнопка «Участвовать» под сообщением (модуль giveaways). */ giveawayId: z .string() .regex(/^[a-z0-9]{8}$/) .optional(), audience: audienceSchema, countryCode: z.string().max(3).optional(), segment: segmentSchema, sendAt: z.string().datetime().optional(), whatsapp: z .object({ accountId: z.string().min(1).max(100), templateName: z.string().min(1).max(512), templateLanguage: z.string().min(2).max(16), templateParams: z.array(z.string().max(1024)).max(20).default([]), }) .optional(), }); где uuid = z.string().uuid(); audienceSchema = z.enum([\"all\", \"buyers\", \"non_buyers\", \"country\", \"test\"]); channelSchema = z.enum([\"telegram\", \"whatsapp\"]).default(\"telegram\"); segmentSchema = z.record(z.string(), z.unknown()).optional()"
 },
 {
  "name": "syncWhatsAppTemplatesFn",
  "file": "admin/broadcasts.functions",
  "method": "POST",
  "doc": "Обновить список шаблонов WhatsApp из аккаунта.",
  "hint": "Страница: /admin/broadcasts «Рассылки». Модуль wa_broadcasts, роль manager. Зовёт channels/zernio/templates.server (syncWhatsAppTemplates)",
  "input": "z.object({ accountId: z.string().min(1).max(100) })"
 },
 {
  "name": "createWhatsAppTemplateFn",
  "file": "admin/broadcasts.functions",
  "method": "POST",
  "doc": "Отправить новый шаблон WhatsApp на проверку Meta.",
  "hint": "Страница: /admin/broadcasts «Рассылки». Модуль wa_broadcasts, роль manager. Зовёт channels/zernio/templates.server (submitWhatsAppTemplate)",
  "input": "z .object({ accountId: z.string().min(1).max(100), name: z.string().min(1).max(512), language: z.string().min(2).max(16), category: z.enum([\"UTILITY\", \"MARKETING\"]), body: z.string().min(1).max(1024), buttons: z .array( z.discriminatedUnion(\"type\", [ z.object({ type: z.literal(\"QUICK_REPLY\"), text: z.string().min(1).max(25) }), z.object({ type: z.literal(\"URL\"), text: z.string().min(1).max(25), url: z.string().url().max(2000), }), z.object({ type: z.literal(\"PHONE_NUMBER\"), text: z.string().min(1).max(25), phone: z.string().min(5).max(20), }), ]), ) .max(3) .optional(), })"
 },
 {
  "name": "setExcludedPhonesFn",
  "file": "admin/broadcasts.functions",
  "method": "POST",
  "doc": "Номера, которым WhatsApp-рассылки не отправляются (через запятую или с новой строки).",
  "hint": "Страница: /admin/broadcasts «Рассылки». Модуль wa_broadcasts, роль manager. Зовёт core/broadcasts/broadcasts (parseExcludedPhones); core/settings/settings (setSetting)",
  "input": "z.object({ phones: z.string().max(20000) })"
 },
 {
  "name": "cancelBroadcastFn",
  "file": "admin/broadcasts.functions",
  "method": "POST",
  "doc": "Отменить запланированную рассылку.",
  "hint": "Страница: /admin/broadcasts «Рассылки». Модуль broadcasts, роль manager. Зовёт core/broadcasts/broadcasts (cancelBroadcast)",
  "input": "z.object({ id: uuid }); где uuid = z.string().uuid()"
 },
 {
  "name": "translateTextsFn",
  "file": "admin/builder-ai.functions",
  "method": "POST",
  "doc": "Служебная: перевести пачку текстов своего бота. Экран сам кладёт переводы в схему.",
  "hint": "Зовёт app/admin/builder-ai.server (translateTexts)",
  "input": "z .object({ from: lang, to: z.array(lang).min(1).max(4), texts: z .array(z.object({ id: z.string().max(300), text: z.string().min(1).max(4096) })) .min(1) .max(BATCH_TEXTS) .refine( (xs) => xs.length === 1 || xs.reduce((n, x) => n + x.text.length, 0) <= BATCH_CHARS, ), }); где lang = z.enum(LANGUAGES)"
 },
 {
  "name": "changeToneFn",
  "file": "admin/builder-ai.functions",
  "method": "POST",
  "doc": "Служебная: переписать один текст своего бота короче, теплее или строже.",
  "hint": "Зовёт app/admin/builder-ai.server (changeTone)",
  "input": "z.object({ text: z.string().trim().min(2).max(4096), tone: z.enum(TONES) })"
 },
 {
  "name": "adviseReportFn",
  "file": "admin/builder-ai.functions",
  "method": "POST",
  "doc": "Служебная: совет, что поправить в шагах, где клиенты уходят.",
  "hint": "Зовёт app/admin/builder-ai.server (adviseReport)",
  "input": "z .object({ days: z.number().int().min(1).max(366).nullable(), locale: z.enum(SUPPORTED_LOCALES), })"
 },
 {
  "name": "builderClientsFn",
  "file": "admin/builder-clients.functions",
  "method": "GET",
  "doc": "Клиенты своего бота: поиск, отбор по метке, покупке, языку и давности.",
  "hint": "Зовёт app/admin/builder-scope.server (staffScope); app/admin/builder-clients.server (builderClients)",
  "input": "MailFilter.extend({ q: z.string().max(100).optional(), waiting: z.boolean().optional(), mine: z.boolean().optional(), offset: z.number().int().min(0).max(1_000_000), })"
 },
 {
  "name": "builderClientFn",
  "file": "admin/builder-clients.functions",
  "method": "GET",
  "doc": "Карточка клиента своего бота: ответы, метки, заявки и переписка.",
  "hint": "Зовёт app/admin/builder-clients.server (builderClient)",
  "input": "z.object({ chat, locale: z.string().max(5) }); где chat = z.string().regex(CHAT_ID)"
 },
 {
  "name": "builderChatLogFn",
  "file": "admin/builder-clients.functions",
  "method": "GET",
  "doc": "Служебная: прежние сообщения переписки с клиентом своего бота.",
  "hint": "Зовёт app/admin/builder-clients.server (builderChatLog)",
  "input": "z.object({ chat, before: z.number().int().positive() }); где chat = z.string().regex(CHAT_ID)"
 },
 {
  "name": "replyToBotClientFn",
  "file": "admin/builder-clients.functions",
  "method": "POST",
  "doc": "Ответить клиенту своего бота. Бот после этого молчит, пока клиента ему не вернут.",
  "hint": "Зовёт app/admin/builder-clients.server (replyToClient)",
  "input": "z .object({ chat, text: z.string().trim().max(4096), media: Media.optional() }) .refine((v) => (v.media ? v.text.length <= 1024 : v.text.length > 0)); где chat = z.string().regex(CHAT_ID)"
 },
 {
  "name": "returnBotClientFn",
  "file": "admin/builder-clients.functions",
  "method": "POST",
  "doc": "Вернуть клиента своего бота боту: дальше ему отвечает бот.",
  "hint": "Зовёт app/admin/builder-clients.server (returnClient)",
  "input": "z.object({ chat }); где chat = z.string().regex(CHAT_ID)"
 },
 {
  "name": "changeBotClientFn",
  "file": "admin/builder-clients.functions",
  "method": "POST",
  "doc": "",
  "hint": "Зовёт app/admin/builder-clients.server (changeClient)",
  "input": "z .object({ chat, change: z.discriminatedUnion(\"kind\", [ z.object({ kind: z.literal(\"assign\"), to: who.nullable() }), z.object({ kind: z.literal(\"tag\"), tag: Id, on: z.boolean() }), z.object({ kind: z.literal(\"mail\"), on: z.boolean() }), ]), }); где chat = z.string().regex(CHAT_ID); who = z.string().min(1).max(100)"
 },
 {
  "name": "eraseBotClientFn",
  "file": "admin/builder-clients.functions",
  "method": "POST",
  "doc": "Стереть клиента своего бота по его просьбе: ответы, заявки, переписку. Вернуть нельзя.",
  "hint": "Зовёт app/admin/builder-clients.server (eraseBotClient)",
  "input": "z.object({ chat }); где chat = z.string().regex(CHAT_ID)"
 },
 {
  "name": "builderMailsFn",
  "file": "admin/builder-clients.functions",
  "method": "GET",
  "doc": "Рассылки своего бота с итогами: дошло, не дошло, остановили бота, нажали кнопку.",
  "hint": "Зовёт app/admin/builder-clients.server (builderMails)",
  "input": "z.object({ before: z.number().int().positive().optional() })"
 },
 {
  "name": "builderSourcesFn",
  "file": "admin/builder-clients.functions",
  "method": "GET",
  "doc": "Служебная: коды ссылок, по которым приходили клиенты своего бота.",
  "hint": "Зовёт app/admin/builder-clients.server (builderSources)",
  "input": ""
 },
 {
  "name": "mailAudienceFn",
  "file": "admin/builder-clients.functions",
  "method": "GET",
  "doc": "Сколько клиентов своего бота получит рассылка с таким отбором.",
  "hint": "Зовёт app/admin/builder-clients.server (audience)",
  "input": "MailFilter"
 },
 {
  "name": "saveBotMailFn",
  "file": "admin/builder-clients.functions",
  "method": "POST",
  "doc": "Сохранить черновик рассылки своего бота. Клиентам ничего не уходит.",
  "hint": "Зовёт app/admin/builder-clients.server (saveBotMail)",
  "input": "z.object({ id: mailId.nullable(), body: MailBody }); где mailId = z.string().regex(/^[a-z0-9]{6,20}$/)"
 },
 {
  "name": "removeBotMailFn",
  "file": "admin/builder-clients.functions",
  "method": "POST",
  "doc": "Удалить черновик рассылки своего бота.",
  "hint": "Зовёт app/admin/builder-clients.server (removeBotMail)",
  "input": "z.object({ id: mailId }); где mailId = z.string().regex(/^[a-z0-9]{6,20}$/)"
 },
 {
  "name": "testBotMailFn",
  "file": "admin/builder-clients.functions",
  "method": "POST",
  "doc": "Прислать рассылку своего бота на пробу администраторам магазина.",
  "hint": "Зовёт app/admin/builder-clients.server (testBotMail)",
  "input": "z.object({ id: mailId }); где mailId = z.string().regex(/^[a-z0-9]{6,20}$/)"
 },
 {
  "name": "startBotMailFn",
  "file": "admin/builder-clients.functions",
  "method": "POST",
  "doc": "Отправить рассылку своего бота клиентам сейчас или в назначенное время.",
  "hint": "Зовёт app/admin/builder-clients.server (startBotMail)",
  "input": "z.object({ id: mailId }); где mailId = z.string().regex(/^[a-z0-9]{6,20}$/)"
 },
 {
  "name": "cancelBotMailFn",
  "file": "admin/builder-clients.functions",
  "method": "POST",
  "doc": "Остановить рассылку своего бота: кому не успели, тем не уйдёт.",
  "hint": "Зовёт app/admin/builder-clients.server (cancelBotMail)",
  "input": "z.object({ id: mailId }); где mailId = z.string().regex(/^[a-z0-9]{6,20}$/)"
 },
 {
  "name": "builderMoneyFn",
  "file": "admin/builder-clients.functions",
  "method": "GET",
  "doc": "Деньги своего бота: сколько пришло и сколько вернули, за месяц по дням или за год по месяцам.",
  "hint": "Зовёт app/admin/builder-money.server (moneyReport)",
  "input": "z.object({ period: z.string().regex(/^20\\d\\d(-(0[1-9]|1[0-2]))?$/) })"
 },
 {
  "name": "refundBotPaymentFn",
  "file": "admin/builder-clients.functions",
  "method": "POST",
  "doc": "Вернуть деньги клиенту своего бота. Звёзды возвращает Telegram, остальное записывается в журнал.",
  "hint": "Зовёт app/admin/builder-money.server (refundPayment)",
  "input": "z .object({ id: z.number().int().positive(), amount: z.number().positive().max(1e12), was: z.number().min(0).max(1e12), })"
 },
 {
  "name": "builderReportFn",
  "file": "admin/builder-clients.functions",
  "method": "GET",
  "doc": "Путь клиентов по своему боту: сколько дошло до каждого шага, где уходят, откуда пришли.",
  "hint": "Зовёт app/admin/builder-clients.server (builderReport)",
  "input": "z .object({ days: z.union([z.literal(7), z.literal(30), z.literal(90)]).nullable(), locale: z.enum(SUPPORTED_LOCALES), })"
 },
 {
  "name": "builderLinksFn",
  "file": "admin/builder-links.functions",
  "method": "GET",
  "doc": "Адреса и готовые примеры, чтобы связать своего бота с сайтом, CRM и календарём.",
  "hint": "Зовёт app/admin/builder-links.server (builderLinks)",
  "input": ""
 },
 {
  "name": "renewBuilderKeyFn",
  "file": "admin/builder-links.functions",
  "method": "POST",
  "doc": "Служебная: новый ключ связи своего бота. Прежний перестаёт действовать сразу.",
  "hint": "Зовёт app/admin/builder-links.server (renewBuilderKey)",
  "input": ""
 },
 {
  "name": "setBuilderChannelFn",
  "file": "admin/builder-links.functions",
  "method": "POST",
  "doc": "Включить или выключить своего бота в Instagram или WhatsApp вместо магазина.",
  "hint": "Зовёт app/admin/builder-links.server (setBuilderChannel)",
  "input": "z.object({ channel: z.enum([\"instagram\", \"whatsapp\"]), on: z.boolean() })"
 },
 {
  "name": "postBotMailFn",
  "file": "admin/builder-links.functions",
  "method": "POST",
  "doc": "Опубликовать готовую рассылку своего бота записью в канале Telegram.",
  "hint": "Зовёт app/admin/builder-links.server (postBotMail)",
  "input": "z .object({ id: z.string().regex(/^[a-z0-9]{6,20}$/), channel: z.string().trim().regex(CHANNEL), })"
 },
 {
  "name": "builderRowsFn",
  "file": "admin/builder-rows.functions",
  "method": "GET",
  "doc": "Строки одной таблицы своего бота: поиск, отбор по статусу и порядок.",
  "hint": "Зовёт app/admin/builder-rows.server (builderRows)",
  "input": "Filter.extend({ table: name, offset: z.number().int().min(0).max(1_000_000).optional() }).parse( d, ),; где name = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/); Filter = z.object({ q: z.string().max(100).optional(), where: z.record(name, z.string().regex(/^[\\w-]{0,60}$/)).optional(), sort: z.object({ column: name, desc: z.boolean() }).optional(), })"
 },
 {
  "name": "drawBotRowFn",
  "file": "admin/builder-rows.functions",
  "method": "POST",
  "doc": "Розыгрыш: выбрать случайного победителя из строк таблицы своего бота.",
  "hint": "Зовёт app/admin/builder-rows.server (drawRow)",
  "input": "Filter.extend({ table: name, skip: z.array(rowId).max(200) }); где name = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/); rowId = z.number().int().positive(); Filter = z.object({ q: z.string().max(100).optional(), where: z.record(name, z.string().regex(/^[\\w-]{0,60}$/)).optional(), sort: z.object({ column: name, desc: z.boolean() }).optional(), })"
 },
 {
  "name": "saveBotRowFn",
  "file": "admin/builder-rows.functions",
  "method": "POST",
  "doc": "Поменять строку таблицы своего бота. О новом статусе клиенту пишет бот.",
  "hint": "",
  "input": "z.object({ table: name, id: rowId, set: cells }); где name = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/); rowId = z.number().int().positive(); cells = z.record(name, z.string().max(4000))"
 },
 {
  "name": "addBotRowFn",
  "file": "admin/builder-rows.functions",
  "method": "POST",
  "doc": "Завести строку в таблице своего бота руками: клиент позвонил или пришёл сам.",
  "hint": "",
  "input": "z.object({ table: name, key: once, set: cells }); где name = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/); cells = z.record(name, z.string().max(4000)); once = z.string().regex(/^p[a-z0-9]{8,24}$/)"
 },
 {
  "name": "dropBotRowFn",
  "file": "admin/builder-rows.functions",
  "method": "POST",
  "doc": "Убрать строку из таблицы своего бота.",
  "hint": "Зовёт app/admin/builder-rows.server (dropBotRow)",
  "input": "z.object({ table: name, id: rowId }); где name = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/); rowId = z.number().int().positive()"
 },
 {
  "name": "readBotSheetFn",
  "file": "admin/builder-rows.functions",
  "method": "POST",
  "doc": "Служебная: файл Excel в текст, чтобы показать строки до загрузки.",
  "hint": "Зовёт core/catalog/xlsx.server (xlsxToCsv)",
  "input": "z.object({ xlsx: z.string().min(1).max(4_000_000) })"
 },
 {
  "name": "importBotRowsFn",
  "file": "admin/builder-rows.functions",
  "method": "POST",
  "doc": "Служебная: загрузить в таблицу своего бота строки из файла. Строки с ошибками пропускаются.",
  "hint": "Зовёт app/admin/builder-rows.server (importRows)",
  "input": "z.object({ table: name, key: once, csv: z.string().min(1).max(4_000_000) }); где name = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/); once = z.string().regex(/^p[a-z0-9]{8,24}$/)"
 },
 {
  "name": "botRefChoicesFn",
  "file": "admin/builder-rows.functions",
  "method": "GET",
  "doc": "Служебная: строки связанной таблицы своего бота для выбора в клетке.",
  "hint": "Зовёт app/admin/builder-rows.server (refChoices)",
  "input": "z.object({ table: name, q: z.string().max(100) }); где name = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/)"
 },
 {
  "name": "saveBotViewsFn",
  "file": "admin/builder-rows.functions",
  "method": "POST",
  "doc": "Служебная: сохранённые виды таблицы своего бота (отбор, порядок, доска).",
  "hint": "Зовёт core/tenant/resolve.server (patchTenantSettings)",
  "input": "z.object({ table: name, views: z.array(View).max(12) }); где name = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/)"
 },
 {
  "name": "setStaffOwnFn",
  "file": "admin/builder-rows.functions",
  "method": "POST",
  "doc": "Показывать ли сотруднику своего бота только закреплённых за ним клиентов и их заявки.",
  "hint": "Зовёт core/tenant/resolve.server (patchTenantSettings)",
  "input": "z.object({ on: z.boolean() })"
 },
 {
  "name": "builderStateFn",
  "file": "admin/builder.functions",
  "method": "GET",
  "doc": "Черновик своего бота: вопросы ИИ, готовность, проверки, версия в работе.",
  "hint": "Страница: /admin «Обзор»; /admin/builder «Свой бот». Зовёт app/admin/builder.server (builderState); core/auth/roles (roleAllows)",
  "input": ""
 },
 {
  "name": "describeBotFn",
  "file": "admin/builder.functions",
  "method": "POST",
  "doc": "Описать бота словами: начинает новый черновик вместо прежнего.",
  "hint": "Страница: /admin/builder «Свой бот». Зовёт app/admin/builder.server (describeBot)",
  "input": "z.object({ description: z.string().trim().min(10).max(4000) })"
 },
 {
  "name": "startTemplateFn",
  "file": "admin/builder.functions",
  "method": "POST",
  "doc": "Начать своего бота с готового: запись, заявки, опрос или билеты. ИИ не нужен.",
  "hint": "Страница: /admin/builder «Свой бот». Зовёт app/admin/builder.server (startTemplate)",
  "input": "z .object({ template: z.enum(TEMPLATE_IDS), // Что бот должен делать: из этого собирается первая схема вместо пустого листа. goals: z.array(z.enum(GOALS)).max(GOALS.length).optional(), })"
 },
 {
  "name": "saveBuilderFn",
  "file": "admin/builder.functions",
  "method": "POST",
  "doc": "Служебная: сохранить правку схемы своего бота, сделанную на экране. Помощнику не нужна.",
  "hint": "Зовёт app/admin/builder.server (editByHand)",
  "input": "z .object({ draftId, base: z.string().max(64), /** Разница описаний строкой JSON: серверная функция не пропускает поля типа unknown. */ patch: z.string().max(400_000), }); где draftId = z.string().min(1).max(60)"
 },
 {
  "name": "renewChecksFn",
  "file": "admin/builder.functions",
  "method": "POST",
  "doc": "Составить проверочные разговоры своего бота заново по его нынешней схеме.",
  "hint": "Зовёт app/admin/builder.server (renewChecks)",
  "input": "z.object({ draftId }); где draftId = z.string().min(1).max(60)"
 },
 {
  "name": "answerBuilderFn",
  "file": "admin/builder.functions",
  "method": "POST",
  "doc": "Ответить на вопросы ИИ о будущем боте.",
  "hint": "Страница: /admin/builder «Свой бот». Зовёт app/admin/builder.server (answerBuilder)",
  "input": "z.object({ draftId, answers: z.array(z.string().max(1000)).max(4) }); где draftId = z.string().min(1).max(60)"
 },
 {
  "name": "editBuilderFn",
  "file": "admin/builder.functions",
  "method": "POST",
  "doc": "Попросить ИИ изменить собранного бота словами.",
  "hint": "Страница: /admin/builder «Свой бот». Зовёт app/admin/builder.server (askEdit)",
  "input": "z.object({ draftId, instruction: z.string().trim().min(3).max(1500) }); где draftId = z.string().min(1).max(60)"
 },
 {
  "name": "advanceBuilderFn",
  "file": "admin/builder.functions",
  "method": "POST",
  "doc": "Сделать следующий шаг сборки бота (один платный вызов ИИ).",
  "hint": "Страница: /admin/builder «Свой бот». Зовёт app/admin/builder.server (advanceBuilder)",
  "input": ""
 },
 {
  "name": "undoBuilderFn",
  "file": "admin/builder.functions",
  "method": "POST",
  "doc": "Отменить последнюю правку бота.",
  "hint": "Страница: /admin/builder «Свой бот». Зовёт app/admin/builder.server (undoBuilder)",
  "input": "z.object({ draftId }); где draftId = z.string().min(1).max(60)"
 },
 {
  "name": "cancelBuilderFn",
  "file": "admin/builder.functions",
  "method": "POST",
  "doc": "Остановить сборку или правку, которая сейчас идёт.",
  "hint": "Страница: /admin/builder «Свой бот». Зовёт app/admin/builder.server (cancelBuilder)",
  "input": "z.object({ draftId }); где draftId = z.string().min(1).max(60)"
 },
 {
  "name": "publishBuilderFn",
  "file": "admin/builder.functions",
  "method": "POST",
  "doc": "Запустить собранного бота для клиентов.",
  "hint": "Зовёт app/admin/builder.server (publishBuilder)",
  "input": "z.object({ draftId }); где draftId = z.string().min(1).max(60)"
 },
 {
  "name": "rollbackBuilderFn",
  "file": "admin/builder.functions",
  "method": "POST",
  "doc": "Вернуть прежнюю версию своего бота или обычного бота магазина (version: null).",
  "hint": "Зовёт app/admin/builder.server (rollbackBuilder)",
  "input": "z.object({ version: z.number().int().positive().nullable() })"
 },
 {
  "name": "builderVersionsFn",
  "file": "admin/builder.functions",
  "method": "GET",
  "doc": "Версии своего бота, от новых к старым.",
  "hint": "Зовёт app/admin/builder.server (builderVersions)",
  "input": "z.object({ before: z.number().int().positive().optional() })"
 },
 {
  "name": "builderTablesFn",
  "file": "admin/builder.functions",
  "method": "GET",
  "doc": "Таблицы своего бота: заявки, записи, гости, оплаты и сколько в каждой строк.",
  "hint": "Страница: /admin «Обзор». Зовёт app/admin/builder-tables.server (builderTables); core/auth/roles (roleAllows); app/admin/builder-scope.server (staffScope)",
  "input": ""
 },
 {
  "name": "confirmTransferFn",
  "file": "admin/builder.functions",
  "method": "POST",
  "doc": "Отметить перевод клиента своего бота: деньги пришли или не пришли. Клиент получит ответ.",
  "hint": "Зовёт app/admin/builder-tables.server (confirmTransfer); app/admin/builder-rows.server (assertRefMine); app/admin/builder-scope.server (staffScope)",
  "input": "z.object({ invoice: z.string().regex(/^\\w{1,40}$/), came: z.boolean() })"
 },
 {
  "name": "cancelBookingFn",
  "file": "admin/builder.functions",
  "method": "POST",
  "doc": "Отменить запись клиента своего бота. Клиент получит сообщение, время снова станет свободным.",
  "hint": "Зовёт app/admin/builder-tables.server (cancelBookingRow); app/admin/builder-rows.server (assertRefMine); app/admin/builder-scope.server (staffScope)",
  "input": "z.object({ booking: z.string().regex(/^\\w{1,40}$/) })"
 },
 {
  "name": "openBuilderTestFn",
  "file": "admin/builder.functions",
  "method": "POST",
  "doc": "Открыть проверочную ссылку: черновик своего бота в настоящем Telegram, клиенты его не видят.",
  "hint": "Зовёт app/admin/builder-comfort.server (openTest)",
  "input": ""
 },
 {
  "name": "closeBuilderTestFn",
  "file": "admin/builder.functions",
  "method": "POST",
  "doc": "Закрыть проверочную ссылку своего бота и стереть записи пробы.",
  "hint": "Зовёт app/admin/builder-comfort.server (closeTest)",
  "input": ""
 },
 {
  "name": "builderVersionSpecFn",
  "file": "admin/builder.functions",
  "method": "GET",
  "doc": "Служебная: описание прежней версии своего бота для сравнения на экране. Помощнику не нужна.",
  "hint": "Зовёт app/admin/builder-comfort.server (versionSpec)",
  "input": "z.object({ version: z.number().int().positive() })"
 },
 {
  "name": "builderLibraryFn",
  "file": "admin/builder.functions",
  "method": "GET",
  "doc": "Своя библиотека кусков бота: шаги и ветки, сохранённые, чтобы вставлять их в других ботов.",
  "hint": "Зовёт app/admin/builder-comfort.server (readLibrary)",
  "input": ""
 },
 {
  "name": "saveBuilderClipFn",
  "file": "admin/builder.functions",
  "method": "POST",
  "doc": "Служебная: сохранить скопированный шаг или ветку в библиотеку. Помощнику не нужна.",
  "hint": "Зовёт app/admin/builder-comfort.server (saveClip)",
  "input": "z.object({ title: z.string().trim().min(1).max(80), clip: z.string().max(400_000) })"
 },
 {
  "name": "deleteBuilderClipFn",
  "file": "admin/builder.functions",
  "method": "POST",
  "doc": "Удалить кусок из своей библиотеки конструктора. Собранных ботов это не меняет.",
  "hint": "Зовёт app/admin/builder-comfort.server (deleteClip)",
  "input": "z.object({ id: z.string().min(1).max(60) })"
 },
 {
  "name": "productBundleFn",
  "file": "admin/bundle.functions",
  "method": "GET",
  "doc": "Состав набора с состоянием каждой позиции и выгодой; не набор — `view: null`.",
  "hint": "Страница: /admin/products_/$id. Зовёт core/bundles/bundle (bundleView)",
  "input": "z.object({ id: uuid }); где uuid = z.string().uuid()"
 },
 {
  "name": "bundleComponentFn",
  "file": "admin/bundle.functions",
  "method": "GET",
  "doc": "Товар для добавления в набор: название, физический ли он, его варианты.",
  "hint": "Страница: /admin/products_/$id. Зовёт core/bundles/bundle (bundleComponentInfo)",
  "input": "z.object({ id: uuid }); где uuid = z.string().uuid()"
 },
 {
  "name": "saveProductBundleFn",
  "file": "admin/bundle.functions",
  "method": "POST",
  "doc": "Состав набора: какие товары и сколько входят в этот товар-набор.",
  "hint": "Страница: /admin/products_/$id. Зовёт core/bundles/bundle (saveBundle, bundleView)",
  "input": "z .object({ id: uuid, items: z .array( z.object({ productId: uuid, variantId: uuid.nullable(), qty: z.number().int().min(1).max(99), }), ) .max(20) .nullable(), }); где uuid = z.string().uuid()"
 },
 {
  "name": "packingSlipFn",
  "file": "admin/bundle.functions",
  "method": "GET",
  "doc": "Упаковочный лист заказа: состав, получатель, открытка, отметка об упаковке — без цен и контактов. Бухгалтеру закрыт (moduleAdmin отказывает ему, как и везде).",
  "hint": "Страница: /admin/packing/$id. Зовёт core/orders/packing-slip (buildPackingSlip)",
  "input": "z.object({ id: z.number().int() })"
 },
 {
  "name": "importCatalogFn",
  "file": "admin/catalog.functions",
  "method": "POST",
  "doc": "Импорт каталога из CSV или Excel (.xlsx, base64): предпросмотр (что создастся и обновится) или применение.",
  "hint": "Страница: /admin/products. Зовёт core/catalog/xlsx.server (xlsxToCsv)",
  "input": "z .object({ csv: z.string().min(1).max(4_000_000).optional(), xlsx: z.string().min(1).max(8_000_000).optional(), apply: z.boolean().default(false), }) .refine((v) => Boolean(v.csv) !== Boolean(v.xlsx))"
 },
 {
  "name": "catalogSheetFn",
  "file": "admin/catalog.functions",
  "method": "GET",
  "doc": "Каталог из Google Таблицы: ссылка, настройки и итог последнего обновления.",
  "hint": "Страница: /admin/products. Зовёт core/catalog/sheet.server (loadSheet)",
  "input": ""
 },
 {
  "name": "previewCatalogSheetFn",
  "file": "admin/catalog.functions",
  "method": "POST",
  "doc": "Предпросмотр таблицы по ссылке: ничего не пишет.",
  "hint": "Страница: /admin/products. Зовёт core/catalog/sheet.server (previewSheet)",
  "input": "z.object({ url: z.string().min(1).max(500) })"
 },
 {
  "name": "saveCatalogSheetFn",
  "file": "admin/catalog.functions",
  "method": "POST",
  "doc": "Подключить таблицу (или сменить настройки) и сразу загрузить её — после предпросмотра.",
  "hint": "Страница: /admin/products. Зовёт core/catalog/sheet (sheetCsvUrl, SHEET_CONFIG_KEY); core/settings/settings (setSetting); core/catalog/sheet.server (runSheetSync)",
  "input": "z .object({ url: z.string().min(1).max(500), hideMissing: z.boolean(), overwriteManual: z.boolean(), run: z.boolean().default(true), })"
 },
 {
  "name": "syncCatalogSheetFn",
  "file": "admin/catalog.functions",
  "method": "POST",
  "doc": "Обновить каталог из таблицы сейчас, не дожидаясь ночи.",
  "hint": "Зовёт core/catalog/sheet.server (runSheetSync)",
  "input": ""
 },
 {
  "name": "disconnectCatalogSheetFn",
  "file": "admin/catalog.functions",
  "method": "POST",
  "doc": "Отключить таблицу: товары остаются как есть, ночные обновления прекращаются.",
  "hint": "Страница: /admin/products. Зовёт core/catalog/sheet (SHEET_CONFIG_KEY, SHEET_STATUS_KEY)",
  "input": ""
 },
 {
  "name": "categoriesFn",
  "file": "admin/catalog.functions",
  "method": "GET",
  "doc": "Категории каталога с вложенностью и порядком.",
  "hint": "Страница: /admin/categories «Категории». Зовёт core/catalog/admin (listAllCategories)",
  "input": ""
 },
 {
  "name": "saveCategoryFn",
  "file": "admin/catalog.functions",
  "method": "POST",
  "doc": "Создать (id: null) или изменить категорию: название, родитель, порядок.",
  "hint": "Страница: /admin/categories «Категории»",
  "input": "z .object({ id: uuid.nullable(), name: z.string().min(1).max(120), parentId: uuid.nullable(), sortOrder: z.number().int().default(0), isVisible: z.boolean().default(true), }); где uuid = z.string().uuid()"
 },
 {
  "name": "catalogLayoutFn",
  "file": "admin/catalog.functions",
  "method": "GET",
  "doc": "Раскладка верхнего ряда категорий витрины (app_settings mini_app_catalog, формат v1).",
  "hint": "Страница: /admin/categories «Категории». Зовёт core/settings/settings (getSetting); core/storefront/categories (parseCatalogLayout)",
  "input": ""
 },
 {
  "name": "saveCatalogLayoutFn",
  "file": "admin/catalog.functions",
  "method": "POST",
  "doc": "Вид каталога в боте и порядок категорий.",
  "hint": "Страница: /admin/categories «Категории». Зовёт core/settings/settings (setSetting)",
  "input": "z .object({ layout: z.enum(CATALOG_LAYOUTS), order: z.array(uuid).max(CATALOG_ORDER_MAX), }); где uuid = z.string().uuid()"
 },
 {
  "name": "reorderFn",
  "file": "admin/catalog.functions",
  "method": "POST",
  "doc": "Порядок перетаскиванием: товары страницы или соседние категории (core/catalog/reorder).",
  "hint": "Страница: /admin/categories «Категории»; /admin/products. Зовёт core/catalog/reorder (applyOrder)",
  "input": "z .object({ table: z.enum([\"products\", \"categories\"]), ids: z.array(z.string().uuid()).min(1).max(200), start: z.number().int().min(0).max(1e7).default(10), }); где uuid = z.string().uuid()"
 },
 {
  "name": "deleteCategoryFn",
  "file": "admin/catalog.functions",
  "method": "POST",
  "doc": "Удалить категорию; если в ней есть товары — откажет.",
  "hint": "Страница: /admin/categories «Категории». Зовёт core/catalog/admin (deleteCategory)",
  "input": "z.object({ id: uuid }); где uuid = z.string().uuid()"
 },
 {
  "name": "directBotSettingsFn",
  "file": "admin/channels.functions",
  "method": "GET",
  "doc": "Настройки бота в Direct Instagram или WhatsApp: включён ли, на что отвечает.",
  "hint": "Страница: /admin/settings. Зовёт core/instagram/direct-bot-settings (loadDirectBotSettings)",
  "input": "z.object({ platform }); где platform = z.enum([\"instagram\", \"whatsapp\"])"
 },
 {
  "name": "saveDirectBotSettingsFn",
  "file": "admin/channels.functions",
  "method": "POST",
  "doc": "Включить или настроить бота в Direct Instagram или WhatsApp.",
  "hint": "Страница: /admin/settings. Зовёт channels/zernio/ice-breakers.server (refreshIceBreakers)",
  "input": "z .object({ platform, enabled: z.boolean(), scope: z.enum([\"purchases\", \"all\"]), triggers: z.string().max(2000), script: z.string().max(2000), features: z.object({ catalog: z.boolean(), search: z.boolean(), cart: z.boolean(), checkout: z.boolean(), express: z.boolean().optional(), buy_button: z.boolean().optional(), buy_reminder: z.boolean().optional(), buy_button_photo: z.boolean().optional(), proof_lock: z.boolean().optional(), }), sellerPause: z.enum([\"15\", \"30\", \"60\", \"day\"]).optional(), ignoreExcluded: z.boolean().optional(), notifyTemplate: z.string().max(200).optional(), }); где platform = z.enum([\"instagram\", \"whatsapp\"])"
 },
 {
  "name": "iceBreakersFn",
  "file": "admin/channels.functions",
  "method": "GET",
  "doc": "Быстрые вопросы Instagram (core/instagram/ice-breakers): набор и тексты. После сохранения сразу приводим подсказки в аккаунтах к настройке; сбой Zernio не отменяет сохранение — продавцу говорим, крон повторит.",
  "hint": "Страница: /admin/settings. Зовёт core/instagram/ice-breakers (loadIceBreakers)",
  "input": ""
 },
 {
  "name": "saveIceBreakersFn",
  "file": "admin/channels.functions",
  "method": "POST",
  "doc": "Быстрые кнопки в начале чата Instagram (каталог, заказы, оплата…).",
  "hint": "Страница: /admin/settings. Зовёт core/instagram/ice-breakers (saveIceBreakers); channels/zernio/ice-breakers.server (refreshIceBreakers)",
  "input": "z .object({ enabled: z.boolean(), items: z .array( z.object({ kind: z.enum([\"catalog\", \"orders\", \"pay\", \"contact\"]), question: z.string().max(200), on: z.boolean(), }), ) .max(4), })"
 },
 {
  "name": "checkBotFn",
  "file": "admin/channels.functions",
  "method": "GET",
  "doc": "«Проверить бота» (Telegram): токен, вебхук, события, команды — только чтение. «Починить» — та же установка вебхука и команд, что при подключении; её делает владелец.",
  "hint": "Страница: /admin/settings. Зовёт channels/telegram/bot-check.server (checkBot)",
  "input": ""
 },
 {
  "name": "repairBotFn",
  "file": "admin/channels.functions",
  "method": "POST",
  "doc": "Починить бота Telegram: заново поставить вебхук и меню.",
  "hint": "Страница: /admin/settings. Зовёт channels/telegram/bot-check.server (repairBot)",
  "input": ""
 },
 {
  "name": "secondBotButtonFn",
  "file": "admin/channels.functions",
  "method": "GET",
  "doc": "Кастомная кнопка перехода на второй бот в нижнем меню Telegram.",
  "hint": "Страница: /admin/settings. Зовёт app/admin/bot-look.server (secondBotButton)",
  "input": ""
 },
 {
  "name": "saveSecondBotButtonFn",
  "file": "admin/channels.functions",
  "method": "POST",
  "doc": "Сохранить или выключить кнопку перехода на второй бот в меню Telegram.",
  "hint": "Страница: /admin/settings. Зовёт app/admin/bot-look.server (saveSecondBotButton)",
  "input": "z .object({ enabled: z.boolean(), label: z.string().max(64), text: z.string().max(1000), url: z.string().max(500), })"
 },
 {
  "name": "chatConversationsFn",
  "file": "admin/chat.functions",
  "method": "GET",
  "doc": "Единый входящий: первая страница диалогов (по умолчанию открытые) со счётчиками и всем, что страница знает о магазине: команда, быстрые ответы, срок «без ответа».",
  "hint": "Страница: /admin/chat. Зовёт core/inbox/page (listInboxPage, inboxTotals); core/settings/settings (getSetting)",
  "input": "z.object({ filter: inboxFilterSchema.optional() }).parse(d ?? {}); где inboxFilterSchema = z.object({ status: z.enum([\"open\", \"closed\", \"all\"]), who: z.enum([\"mine\", \"none\", \"all\"]), channel: z.enum([\"telegram\", \"instagram\", \"whatsapp\", \"all\"]), unread: z.boolean().optional(), search: z.string().max(100).optional(), })"
 },
 {
  "name": "chatInboxPageFn",
  "file": "admin/chat.functions",
  "method": "GET",
  "doc": "Следующая (или первая под новый фильтр/поиск) страница списка диалогов и счётчики.",
  "hint": "Страница: /admin/chat. Зовёт core/inbox/page (listInboxPage, inboxTotals)",
  "input": "z.object({ filter: inboxFilterSchema, before: conversationCursor.optional() }); где inboxFilterSchema = z.object({ status: z.enum([\"open\", \"closed\", \"all\"]), who: z.enum([\"mine\", \"none\", \"all\"]), channel: z.enum([\"telegram\", \"instagram\", \"whatsapp\", \"all\"]), unread: z.boolean().optional(), search: z.string().max(100).optional(), }); conversationCursor = z.object({ last_message_at: isoTime, telegram_id: tgId, })"
 },
 {
  "name": "chatSearchFn",
  "file": "admin/chat.functions",
  "method": "GET",
  "doc": "Поиск по тексту переписки: находки страницами, свежие сверху. Ничего не отмечает прочитанным.",
  "hint": "Страница: /admin/chat. Зовёт core/chat/search (searchMessages)",
  "input": "z .object({ q: z.string().trim().min(SEARCH_MIN).max(100), // Граница идёт в or() PostgREST — только строгие форматы. before: z.object({ created_at: isoTime, id: z.string().uuid() }).optional(), }); где uuid = z.string().uuid(); isoTime = z.string().datetime({ offset: true })"
 },
 {
  "name": "chatCustomerPanelFn",
  "file": "admin/chat.functions",
  "method": "GET",
  "doc": "Боковая панель диалога: заказы, сумма покупок, баллы и обращения покупателя. Контактов нет.",
  "hint": "Страница: /admin/chat. Зовёт core/customers/panel (customerPanel)",
  "input": "z.object({ telegramId: tgId }); где tgId = z .number() .int() .refine((n) => n !== 0, \"telegram_id не может быть нулём\")"
 },
 {
  "name": "chatInboxPollFn",
  "file": "admin/chat.functions",
  "method": "GET",
  "doc": "Опрос: диалоги, менявшиеся с `since` (новая реплика, статус, ответственный), счётчики и открытый в окне диалог (`selected`: его пауза бота и «вы в чате» меняются без новых реплик). `unread` — сколько непрочитанных клиент знал в прошлый раз: если число сдвинулось, приходит список диалогов с непрочитанным (`unreadIds`), чтобы снять отметку у тех, кого прочитал коллега. `asOf` — граница для следующего опроса (с запасом на расхождение часов приложения и базы).",
  "hint": "Страница: /admin/chat. Зовёт core/inbox/page (listInboxChanged, inboxTotals, getInboxItem); core/chat/chat (listUnreadIds)",
  "input": "z .object({ since: isoTime, selectedId: tgId.optional(), unread: z.number().int().min(0).optional(), }); где tgId = z .number() .int() .refine((n) => n !== 0, \"telegram_id не может быть нулём\"); isoTime = z.string().datetime({ offset: true })"
 },
 {
  "name": "quickReplyFillFn",
  "file": "admin/chat.functions",
  "method": "POST",
  "doc": "Быстрый ответ с подстановками ({name}, {order}, {ticket}) для выбранного покупателя — одно место для «Чата» и «Обращений». Только читает: ничего не отправляет.",
  "hint": "Страница: /admin/chat; /admin/tickets «Обращения». Зовёт core/inbox/inbox (quickReplyVars, fillQuickReply)",
  "input": "z .object({ telegramId: tgId, text: z.string().max(2000), ticketNo: z.number().int().positive().optional(), }); где tgId = z .number() .int() .refine((n) => n !== 0, \"telegram_id не может быть нулём\")"
 },
 {
  "name": "chatUnansweredSaveFn",
  "file": "admin/chat.functions",
  "method": "POST",
  "doc": "Через сколько минут без ответа напомнить продавцу; 0 — не напоминать. `escalate` — второй шаг владельцу; без поля настройка второго шага не меняется.",
  "hint": "Страница: /admin/chat. Зовёт core/settings/settings (setSetting)",
  "input": "z .object({ minutes: z.number().int().min(0).max(1440), escalate: z.boolean().optional() })"
 },
 {
  "name": "inboxSetFn",
  "file": "admin/chat.functions",
  "method": "POST",
  "doc": "Статус диалога в «Чатах»: открыт или закрыт, кто ведёт.",
  "hint": "Страница: /admin/chat. Зовёт core/inbox/inbox (setInboxMeta, inboxAssignees)",
  "input": "z .object({ telegramId: tgId, status: z.enum([\"open\", \"closed\"]).optional(), assignee: z.string().max(40).nullable().optional(), }); где tgId = z .number() .int() .refine((n) => n !== 0, \"telegram_id не может быть нулём\")"
 },
 {
  "name": "quickRepliesSaveFn",
  "file": "admin/chat.functions",
  "method": "POST",
  "doc": "Сохранить быстрые ответы продавца для чатов.",
  "hint": "Страница: /admin/chat. Зовёт core/inbox/inbox (cleanQuickReplies, QUICK_REPLIES_KEY); core/settings/settings (setSetting)",
  "input": "z .object({ replies: z .array(z.object({ title: z.string().max(200), text: z.string().max(4000) })) .max(100), })"
 },
 {
  "name": "chatMessagesFn",
  "file": "admin/chat.functions",
  "method": "GET",
  "doc": "Переписка с покупателем по его Telegram id.",
  "hint": "Страница: /admin/chat. Зовёт core/chat/chat (listMessages, markRead, lastInboundAt); core/settings/settings (getSetting); channels/zernio/outbox.server (parseNotifyTemplate)",
  "input": "z.object({ telegramId: tgId }); где tgId = z .number() .int() .refine((n) => n !== 0, \"telegram_id не может быть нулём\")"
 },
 {
  "name": "chatEarlierFn",
  "file": "admin/chat.functions",
  "method": "GET",
  "doc": "«Показать раньше»: страница переписки до указанного сообщения; прочитанным не отмечает.",
  "hint": "Страница: /admin/chat. Зовёт core/chat/chat (listMessages)",
  "input": "z .object({ telegramId: tgId, // Граница идёт в or() PostgREST — только строгие форматы. before: z.object({ created_at: z.string().datetime({ offset: true }), id: z.string().uuid(), }), }); где uuid = z.string().uuid(); tgId = z .number() .int() .refine((n) => n !== 0, \"telegram_id не может быть нулём\")"
 },
 {
  "name": "invoiceProductsFn",
  "file": "admin/chat.functions",
  "method": "GET",
  "doc": "Товары для счёта из диалога: поиск по названию, по 30 штук — у крупного магазина каталог в тысячи позиций, и список целиком форме не нужен.",
  "hint": "Страница: /admin/chat",
  "input": "z.object({ q: z.string().max(100).default(\"\") }).parse(d ?? {})"
 },
 {
  "name": "invoiceCartFn",
  "file": "admin/chat.functions",
  "method": "GET",
  "doc": "Сколько позиций уже в корзине покупателя — продавца предупреждаем до замены.",
  "hint": "Страница: /admin/chat",
  "input": "z.object({ telegramId: tgId }); где tgId = z .number() .int() .refine((n) => n !== 0, \"telegram_id не может быть нулём\")"
 },
 {
  "name": "chatInvoiceModesFn",
  "file": "admin/chat.functions",
  "method": "GET",
  "doc": "Можно ли выставить счёт в каждом канале и как (app/admin/invoice.server): кнопкой в канале, ссылкой на страницу заказа на сайте или никак. Есть ли у магазина адрес витрины — для подсказки, как включить оплату на сайте.",
  "hint": "Страница: /admin/chat. Зовёт app/admin/invoice.server (invoiceMode)",
  "input": "z.object({}).parse(d ?? {})"
 },
 {
  "name": "chatInvoiceFn",
  "file": "admin/chat.functions",
  "method": "POST",
  "doc": "«Выставить счёт»: корзина покупателю и кнопка «Оформить заказ» (или ссылка на оплату на сайте) в его канал.",
  "hint": "Страница: /admin/chat. Зовёт app/admin/invoice.server (sendDialogInvoice)",
  "input": "z .object({ telegramId: tgId, items: z .array( z.object({ productId: uuid, variantId: uuid.nullable(), quantity: z.number().int().min(1).max(99), }), ) .min(1) .max(20), /** true — дописать к корзине покупателя, false — заменить её счётом. */ append: z.boolean().default(false), }); где uuid = z.string().uuid(); tgId = z .number() .int() .refine((n) => n !== 0, \"telegram_id не может быть нулём\")"
 },
 {
  "name": "chatResumeBotFn",
  "file": "admin/chat.functions",
  "method": "POST",
  "doc": "Консультант снова отвечает в диалоге, не дожидаясь конца паузы.",
  "hint": "Страница: /admin/chat. Зовёт core/customers/customers (getCustomerByTelegramId); core/consultant/engine.server (returnToConsultant)",
  "input": "z.object({ telegramId: tgId }); где tgId = z .number() .int() .refine((n) => n !== 0, \"telegram_id не может быть нулём\")"
 },
 {
  "name": "chatConnectFn",
  "file": "admin/chat.functions",
  "method": "POST",
  "doc": "Подключиться к диалогу (бот молчит, отвечает продавец) или вернуть бота.",
  "hint": "Страница: /admin/chat. Зовёт core/customers/customers (getCustomerByTelegramId); core/consultant/engine.server (returnToConsultant)",
  "input": "z.object({ telegramId: tgId, active: z.boolean() }); где tgId = z .number() .int() .refine((n) => n !== 0, \"telegram_id не может быть нулём\")"
 },
 {
  "name": "chatReplyFn",
  "file": "admin/chat.functions",
  "method": "POST",
  "doc": "Написать покупателю в чат от имени магазина.",
  "hint": "Страница: /admin/chat. Зовёт app/admin/admin.server (replyAsManager, pauseBotAfterManagerReply)",
  "input": "z .object({ telegramId: tgId, text: z.string().trim().max(4000), // Фото или документ, уже загруженные через /api/admin/upload. attachment: z .object({ kind: z.enum([\"photo\", \"file\"]), key: z.string().min(1).max(200), name: z.string().max(255).default(\"\"), }) .optional(), draftId: z.string().uuid().optional(), }) .refine((v) => v.text.length > 0 || v.attachment, { message: \"empty reply\" }); где uuid = z.string().uuid(); tgId = z .number() .int() .refine((n) => n !== 0, \"telegram_id не может быть нулём\")"
 },
 {
  "name": "collectionsFn",
  "file": "admin/collections.functions",
  "method": "GET",
  "doc": "Подборки товаров (ссылки на набор товаров).",
  "hint": "Страница: /admin/collections «Подборки товаров». Зовёт app/admin/collections.server (adminCollections)",
  "input": ""
 },
 {
  "name": "saveCollectionFn",
  "file": "admin/collections.functions",
  "method": "POST",
  "doc": "Создать или изменить подборку товаров.",
  "hint": "Страница: /admin/collections «Подборки товаров». Зовёт app/admin/collections.server (saveCollection)",
  "input": "z .object({ id: z .string() .regex(/^[a-z0-9]{6,12}$/) .optional(), name: z.string().max(COLLECTION_NAME_MAX * 2), productIds: z.array(uuid).max(COLLECTION_PRODUCTS_MAX), }); где uuid = z.string().uuid()"
 },
 {
  "name": "deleteCollectionFn",
  "file": "admin/collections.functions",
  "method": "POST",
  "doc": "Удалить подборку товаров.",
  "hint": "Страница: /admin/collections «Подборки товаров». Зовёт app/admin/collections.server (deleteCollection)",
  "input": "z.object({ id: z.string().regex(/^[a-z0-9]{6,12}$/) })"
 },
 {
  "name": "communityAuthorsFn",
  "file": "admin/community-dm.functions",
  "method": "GET",
  "doc": "Сообщество продавцов: участники.",
  "hint": "Страница: /admin/community «Сообщество». Зовёт core/community/dm.server (listAuthors)",
  "input": ""
 },
 {
  "name": "communityInboxFn",
  "file": "admin/community-dm.functions",
  "method": "GET",
  "doc": "Сообщество: личные переписки с другими продавцами.",
  "hint": "Страница: /admin/community «Сообщество». Зовёт core/community/dm.server (inbox)",
  "input": ""
 },
 {
  "name": "communityDmThreadFn",
  "file": "admin/community-dm.functions",
  "method": "GET",
  "doc": "Сообщество: переписка с одним продавцом.",
  "hint": "Страница: /admin/community «Сообщество». Зовёт core/community/dm.server (dmThread)",
  "input": "z.object({ withId: id, offset: z.number().int().min(0).max(100_000).optional() }); где id = z.string().uuid()"
 },
 {
  "name": "communityDmPrefsFn",
  "file": "admin/community-dm.functions",
  "method": "GET",
  "doc": "Сообщество: настройки личных сообщений.",
  "hint": "Страница: /admin/community «Сообщество». Зовёт core/community/dm.server (dmPrefs)",
  "input": ""
 },
 {
  "name": "communityUnreadFn",
  "file": "admin/community-dm.functions",
  "method": "GET",
  "doc": "Сообщество: сколько непрочитанных.",
  "hint": "Страница: /admin/community «Сообщество». Зовёт core/community/dm.server (unreadCount)",
  "input": ""
 },
 {
  "name": "sendCommunityDmFn",
  "file": "admin/community-dm.functions",
  "method": "POST",
  "doc": "Сообщество: написать другому продавцу.",
  "hint": "Страница: /admin/community «Сообщество». Зовёт app/admin/community-dm.server (sendCommunityDm)",
  "input": "z.object({ toId: id, body: z.string().max(DM_LIMITS.body * 3) }); где id = z.string().uuid()"
 },
 {
  "name": "setCommunityDmOffFn",
  "file": "admin/community-dm.functions",
  "method": "POST",
  "doc": "Сообщество: выключить или включить личные сообщения.",
  "hint": "Страница: /admin/community «Сообщество». Зовёт core/community/dm.server (setDmOff)",
  "input": "z.object({ off: z.boolean() })"
 },
 {
  "name": "setCommunityDmBlockedFn",
  "file": "admin/community-dm.functions",
  "method": "POST",
  "doc": "Сообщество: заблокировать или разблокировать продавца.",
  "hint": "Страница: /admin/community «Сообщество». Зовёт core/community/dm.server (setDmBlocked)",
  "input": "z.object({ botId: id, blocked: z.boolean() }); где id = z.string().uuid()"
 },
 {
  "name": "jointReadyFn",
  "file": "admin/community-promos.functions",
  "method": "GET",
  "doc": "Можно ли магазину делать совместные акции.",
  "hint": "Страница: /admin/community «Сообщество». Зовёт core/community/joint.server (jointReady)",
  "input": ""
 },
 {
  "name": "jointPromosFn",
  "file": "admin/community-promos.functions",
  "method": "GET",
  "doc": "Совместные акции с другими магазинами.",
  "hint": "Страница: /admin/community «Сообщество»",
  "input": ""
 },
 {
  "name": "createJointPromoFn",
  "file": "admin/community-promos.functions",
  "method": "POST",
  "doc": "Предложить совместную акцию другим магазинам.",
  "hint": "Страница: /admin/community «Сообщество». Зовёт app/admin/community-promos.server (proposeJointPromo)",
  "input": "z .object({ title: z.string().max(300), endsAt: z.string().max(40), partnerIds: z.array(id).min(1).max(2), terms, }); где id = z.string().uuid(); terms = z.object({ code: z.string().max(60), percent: z.number().int().min(JOINT.percentMin).max(JOINT.percentMax), conditions: z.string().max(JOINT.conditions * 3), })"
 },
 {
  "name": "acceptJointPromoFn",
  "file": "admin/community-promos.functions",
  "method": "POST",
  "doc": "Принять приглашение в совместную акцию.",
  "hint": "Страница: /admin/community «Сообщество». Зовёт core/community/joint.server (acceptJointPromo)",
  "input": "z.object({ promoId: id, terms }); где id = z.string().uuid(); terms = z.object({ code: z.string().max(60), percent: z.number().int().min(JOINT.percentMin).max(JOINT.percentMax), conditions: z.string().max(JOINT.conditions * 3), })"
 },
 {
  "name": "declineJointPromoFn",
  "file": "admin/community-promos.functions",
  "method": "POST",
  "doc": "Отказаться от совместной акции.",
  "hint": "Страница: /admin/community «Сообщество». Зовёт core/community/joint.server (declineJointPromo)",
  "input": "z.object({ promoId: id }); где id = z.string().uuid()"
 },
 {
  "name": "communityProfileFn",
  "file": "admin/community.functions",
  "method": "GET",
  "doc": "Профиль автора в сообществе (core/community): читают все сотрудники, меняет владелец.",
  "hint": "Страница: /admin/settings. Зовёт core/community/settings.server (communityView)",
  "input": ""
 },
 {
  "name": "saveCommunityProfileFn",
  "file": "admin/community.functions",
  "method": "POST",
  "doc": "Профиль магазина в сообществе продавцов.",
  "hint": "Страница: /admin/settings. Роль admin. Зовёт core/community/settings.server (saveCommunityProfile); core/community/not-ready (orSoon)",
  "input": "z .object({ enabled: z.boolean(), name: z.string().max(COMMUNITY_LIMITS.name), niche: z.string().max(COMMUNITY_LIMITS.niche), city: z.string().max(COMMUNITY_LIMITS.city), about: z.string().max(COMMUNITY_LIMITS.about), links: z.array(z.string().max(COMMUNITY_LIMITS.link)).max(COMMUNITY_LIMITS.links), })"
 },
 {
  "name": "communityThreadsFn",
  "file": "admin/community.functions",
  "method": "GET",
  "doc": "Сообщество: темы раздела.",
  "hint": "Страница: /admin/community «Сообщество». Зовёт core/community/threads.server (listThreads)",
  "input": "z .object({ section, topic: z.enum([\"packaging\", \"photo\", \"delivery\", \"contractors\"]).nullable().optional(), search: z.string().max(200).optional(), offset: z.number().int().min(0).max(100_000).optional(), }); где section = z.enum([\"questions\", \"experience\", \"offers\"])"
 },
 {
  "name": "communityThreadFn",
  "file": "admin/community.functions",
  "method": "GET",
  "doc": "Сообщество: одна тема с сообщениями.",
  "hint": "Страница: /admin/community «Сообщество». Зовёт core/community/threads.server (getThread)",
  "input": "z.object({ id, offset: z.number().int().min(0).max(100_000).optional() }); где id = z.string().uuid()"
 },
 {
  "name": "createCommunityThreadFn",
  "file": "admin/community.functions",
  "method": "POST",
  "doc": "Сообщество: новая тема.",
  "hint": "Страница: /admin/community «Сообщество». Зовёт core/community/threads.server (createThread)",
  "input": "z .object({ section, topic: z.enum([\"packaging\", \"photo\", \"delivery\", \"contractors\"]).nullable().optional(), title: z.string().max(400), body: z.string().max(10_000), }); где section = z.enum([\"questions\", \"experience\", \"offers\"])"
 },
 {
  "name": "createCommunityPostFn",
  "file": "admin/community.functions",
  "method": "POST",
  "doc": "Сообщество: ответ в теме.",
  "hint": "Страница: /admin/community «Сообщество». Зовёт core/community/threads.server (createPost)",
  "input": "z.object({ threadId: id, body: z.string().max(10_000) }); где id = z.string().uuid()"
 },
 {
  "name": "reportCommunityFn",
  "file": "admin/community.functions",
  "method": "POST",
  "doc": "Сообщество: пожаловаться на тему или сообщение.",
  "hint": "Страница: /admin/community «Сообщество». Зовёт core/community/threads.server (reportContent)",
  "input": "z .object({ threadId: id, postId: id.nullable().optional(), reason: z.string().max(600).optional(), }); где id = z.string().uuid()"
 },
 {
  "name": "communityAdviceReadyFn",
  "file": "admin/community.functions",
  "method": "GET",
  "doc": "Можно ли спросить совета у сообщества со страниц «Склад» и «Скидки».",
  "hint": "Страница: /admin/discounts «Скидки»; /admin/warehouse «Склад». Зовёт core/community/threads.server (communityReady)",
  "input": ""
 },
 {
  "name": "askCommunityAdviceFn",
  "file": "admin/community.functions",
  "method": "POST",
  "doc": "Спросить совета у сообщества продавцов (склад или скидки).",
  "hint": "Страница: /admin/discounts «Скидки»; /admin/warehouse «Склад». Зовёт app/admin/locale.server (adminTFor); core/community/threads.server (askAdvice)",
  "input": "z .object({ page: z.enum([\"warehouse\", \"discounts\"]), question: z.string().min(1).max(4000), })"
 },
 {
  "name": "recommendViewFn",
  "file": "admin/community.functions",
  "method": "GET",
  "doc": "Какие магазины этот магазин рекомендует своим покупателям.",
  "hint": "Зовёт core/community/recommend.server (recommendView)",
  "input": ""
 },
 {
  "name": "saveRecommendFn",
  "file": "admin/community.functions",
  "method": "POST",
  "doc": "Список рекомендуемых магазинов (до 20).",
  "hint": "Роль admin. Зовёт core/community/recommend.server (saveRecommend)",
  "input": "z.object({ ids: z.array(z.string().uuid()).max(20) })"
 },
 {
  "name": "telegramStateFn",
  "file": "admin/connections.functions",
  "method": "GET",
  "doc": "Подключён ли бот Telegram и как он называется.",
  "hint": "Страница: /admin/settings. Зовёт app/operator/operator.server (webhookState)",
  "input": ""
 },
 {
  "name": "zernioStateFn",
  "file": "admin/connections.functions",
  "method": "GET",
  "doc": "Instagram и WhatsApp: подключённые аккаунты Zernio из снимка в настройках клиента.",
  "hint": "Страница: /admin/settings. Зовёт channels/zernio/api.server (zernioConfigured)",
  "input": ""
 },
 {
  "name": "zernioConnectLinkFn",
  "file": "admin/connections.functions",
  "method": "POST",
  "doc": "Ссылка для подключения Instagram или WhatsApp к магазину.",
  "hint": "Страница: /admin/settings. Зовёт channels/zernio/connect.server (connectLink)",
  "input": "z.object({ platform: z.enum([\"instagram\", \"whatsapp\"]) })"
 },
 {
  "name": "syncZernioAccountsFn",
  "file": "admin/connections.functions",
  "method": "POST",
  "doc": "Обновить подключённые аккаунты Instagram и WhatsApp.",
  "hint": "Страница: /admin/settings. Зовёт channels/zernio/connect.server (syncAccounts); channels/zernio/ice-breakers.server (refreshIceBreakers)",
  "input": ""
 },
 {
  "name": "wizardStateFn",
  "file": "admin/connections.functions",
  "method": "GET",
  "doc": "Мастер подключения канала: что записано (без обращений к Zernio).",
  "hint": "Страница: /admin/settings. Зовёт channels/zernio/wizard.server (wizardSnapshot)",
  "input": ""
 },
 {
  "name": "wizardStartFn",
  "file": "admin/connections.functions",
  "method": "POST",
  "doc": "Шаг «войдите»: ссылка входа Zernio или причина, почему её нет (только владелец).",
  "hint": "Страница: /admin/settings. Зовёт channels/zernio/wizard.server (startWizard)",
  "input": "wizardPlatform; где wizardPlatform = z.object({ platform: z.enum([\"instagram\", \"whatsapp\"]) })"
 },
 {
  "name": "wizardCheckFn",
  "file": "admin/connections.functions",
  "method": "POST",
  "doc": "«Проверить»: аккаунт, вебхук и тестовое сообщение; ставит мастер на нужный шаг.",
  "hint": "Страница: /admin/settings. Зовёт channels/zernio/wizard.server (checkWizard)",
  "input": "wizardPlatform; где wizardPlatform = z.object({ platform: z.enum([\"instagram\", \"whatsapp\"]) })"
 },
 {
  "name": "disconnectZernioAccountFn",
  "file": "admin/connections.functions",
  "method": "POST",
  "doc": "Отключить Instagram или WhatsApp от магазина (только владелец): бот перестаёт отвечать и слать в этот аккаунт, можно подключить другой. Переписка, заказы и покупатели остаются.",
  "hint": "Страница: /admin/settings; /operator/clients/$botId; /operator/settings «Настройки платформы». Зовёт channels/zernio/connect.server (disconnectAccount)",
  "input": "z.object({ accountId: z.string().trim().min(1).max(100) })"
 },
 {
  "name": "connectTelegramAdminFn",
  "file": "admin/connections.functions",
  "method": "POST",
  "doc": "Продавец подключает бота сам: токен → getMe → шифрование → вебхук на эту платформу.",
  "hint": "Страница: /admin/settings. Зовёт app/operator/operator.server (connectSellerBot)",
  "input": "z .object({ token: z.string().regex(/^\\d+:[\\w-]{30,}$/, \"Не похоже на токен BotFather\") })"
 },
 {
  "name": "consultantMediaOverviewFn",
  "file": "admin/consultant-media.functions",
  "method": "GET",
  "doc": "Фото и видео каталога, которые ИИ-консультант присылает покупателям.",
  "hint": "Страница: /admin/media «Фото и видео каталога». Зовёт core/consultant/pricelist/media-catalog.server (loadCatalogMediaOverview)",
  "input": ""
 },
 {
  "name": "attachModelMediaFn",
  "file": "admin/consultant-media.functions",
  "method": "POST",
  "doc": "Привязать фото или видео к модели товара для консультанта.",
  "hint": "Страница: /admin/media «Фото и видео каталога». Зовёт core/consultant/pricelist/media-catalog.server (attachModelMedia)",
  "input": "z .object({ key: z.string().min(1).max(200), modelName: z.string().min(1).max(200), color: z.string().max(60).optional(), name: z.string().max(200).optional(), })"
 },
 {
  "name": "deleteModelMediaFn",
  "file": "admin/consultant-media.functions",
  "method": "POST",
  "doc": "Убрать фото или видео модели у консультанта.",
  "hint": "Страница: /admin/media «Фото и видео каталога». Зовёт app/admin/pricelist.server (deleteProductMedia)",
  "input": "z.object({ id: z.string().min(1).max(100) })"
 },
 {
  "name": "consultantFn",
  "file": "admin/consultant-settings.functions",
  "method": "GET",
  "doc": "Настройки ИИ-консультанта: включён ли, анкета магазина, правила.",
  "hint": "Страница: /admin/consultant. Зовёт core/settings/settings (getSettings); core/consultant/pricelist/mode (pricelistMode); core/consultant/pricelist/knowledge (KNOWLEDGE_KEY)",
  "input": ""
 },
 {
  "name": "saveConsultantFn",
  "file": "admin/consultant-settings.functions",
  "method": "POST",
  "doc": "Включить или настроить ИИ-консультанта (анкета магазина, цель, тон).",
  "hint": "Страница: /admin/consultant. Зовёт core/settings/settings (setSetting); core/consultant/engine.server (KEYS); core/tenant/resolve.server (patchTenantSettings)",
  "input": "z .object({ enabled: z.boolean(), profile: z.object({ brand_name: z.string().min(1).max(120), goal: z.enum([\"direct_sales\", \"book_call\", \"booking\", \"expert_faq\"]), tone: z.enum([\"friendly_expert\", \"formal\", \"luxury_warm\", \"casual\"]), primary_language: z.enum([\"ru\", \"kk\", \"en\"]), countries: z.array(z.string().max(8)).max(10), currency: z.string().min(3).max(3), website_url: z.string().max(200).optional(), delivery_info: z.string().max(1000).optional(), payment_info: z.string().max(1000).optional(), about: z.string().max(1500).optional(), custom_instructions: z.string().max(3000).optional(), medical_disclaimer: z.boolean().optional(), }), docs: z .array( z.object({ id: z.string().max(40), title: z.string().min(1).max(160), category: z.string().max(80).optional(), content: z.string().min(1).max(6000), }), ) .max(60), pauseHours: z .union([ z.literal(1), z.literal(3), z.literal(6), z.literal(12), z.literal(24), z.literal(0), ]) .optional(), })"
 },
 {
  "name": "consultantTestFn",
  "file": "admin/consultant-settings.functions",
  "method": "POST",
  "doc": "Проверка из админки: ответ на пробный вопрос без записи в базу. С историей (`history`, `extra`) — пробный диалог из нескольких реплик: что уже спросили и что консультант запомнил, живёт в браузере (core/consultant/test-chat).",
  "hint": "Зовёт core/consultant/engine.server (runConsultant)",
  "input": "z .object({ text: z.string().trim().min(1).max(1000), history: z .array( z.object({ role: z.enum([\"customer\", \"assistant\"]), text: z.string().max(2000), }), ) .max(40) .optional(), /** Память пробного диалога — JSON-строкой, как её вернул прошлый ответ. */ extra: z.string().max(20_000).optional(), })"
 },
 {
  "name": "storyTagsFn",
  "file": "admin/consultant.functions",
  "method": "GET",
  "doc": "Метки сторис для консультанта: какой товар в какой сторис.",
  "hint": "Зовёт core/consultant/story-tags (listStoryTags, storyProductsOf); core/consultant/pricelist/mode (pricelistMode)",
  "input": ""
 },
 {
  "name": "storyProductsFn",
  "file": "admin/consultant.functions",
  "method": "GET",
  "doc": "Товары для привязки к публикации: у консультанта «по прайсу» — из прайса 1С (его знает консультант), у остальных — из каталога (core/consultant/story-picker).",
  "hint": "Зовёт core/consultant/story-picker (searchStoryProducts)",
  "input": "z .object({ q: z.string().max(100).default(\"\"), offset: z.number().int().min(0).max(100_000).default(0), }) .parse(d ?? {}),"
 },
 {
  "name": "upsertStoryTagFn",
  "file": "admin/consultant.functions",
  "method": "POST",
  "doc": "Добавить или изменить метку сторис для консультанта.",
  "hint": "Зовёт core/consultant/story-tags (upsertStoryTag)",
  "input": "z .object({ story: z.string().min(1).max(300), // id прайса 1С — артикул, не uuid: проверяется только длина. products: z .array( z.object({ id: z.string().trim().min(1).max(100).nullable(), name: z.string().trim().min(1).max(200), price: z.number().nonnegative().nullable(), }), ) .min(1) .max(10), notes: z.string().max(500).nullable().optional(), })"
 },
 {
  "name": "deleteStoryTagFn",
  "file": "admin/consultant.functions",
  "method": "POST",
  "doc": "Удалить метку сторис.",
  "hint": "Зовёт core/consultant/story-tags (deleteStoryTag)",
  "input": "z.object({ id: z.string().min(1) })"
 },
 {
  "name": "costListFn",
  "file": "admin/cost.functions",
  "method": "GET",
  "doc": "Страница «Себестоимость»: все товары с заданной себестоимостью.",
  "hint": "Страница: /admin/cost «Себестоимость товаров». Зовёт core/profit/cost (listCostRows)",
  "input": ""
 },
 {
  "name": "productCostFn",
  "file": "admin/cost.functions",
  "method": "GET",
  "doc": "Карточка товара: себестоимость одного товара и его вариантов.",
  "hint": "Страница: /admin/products_/$id. Зовёт core/profit/cost (loadCost); core/discounts/discounts (shopCurrency)",
  "input": "z.object({ id: uuid }); где uuid = z.string().uuid()"
 },
 {
  "name": "saveCostFn",
  "file": "admin/cost.functions",
  "method": "POST",
  "doc": "Себестоимость товара и его вариантов (в обычных единицах валюты).",
  "hint": "Страница: /admin/cost «Себестоимость товаров». Зовёт core/profit/cost (saveCost)",
  "input": "z .object({ id: uuid, price: amount.optional(), variants: z.record(z.string().min(1).max(200), amount).optional(), }); где uuid = z.string().uuid(); amount = z.number().min(0).max(1_000_000_000).nullable()"
 },
 {
  "name": "profitFn",
  "file": "admin/cost.functions",
  "method": "GET",
  "doc": "«Аналитика»: прибыль за период (core/profit/report) — видит и бухгалтер.",
  "hint": "Страница: /admin/analytics «Аналитика». Зовёт core/profit/report (profitReport)",
  "input": "z.object({ days: z.union([z.literal(7), z.literal(30), z.literal(90)]) })"
 },
 {
  "name": "courseFn",
  "file": "admin/courses.functions",
  "method": "GET",
  "doc": "Курс: уроки, модули и доступ для товара-курса.",
  "hint": "Страница: /admin/products_/$id. Зовёт core/courses/course.server (getCourse)",
  "input": "z.object({ productId: z.string().uuid() })"
 },
 {
  "name": "saveCourseFn",
  "file": "admin/courses.functions",
  "method": "POST",
  "doc": "Сохранить уроки и настройки курса.",
  "hint": "Страница: /admin/products_/$id; /admin/products_/new-course «Новый курс». Зовёт core/courses/course.server (getCourse, saveCourse); core/courses/lesson-by-bot (keepBotAdditions)",
  "input": "z .object({ productId: z.string().uuid(), course, // Что карточка видела при загрузке: присланное боту позже не затирается. seen: z .object({ lessons: z.array(z.string().max(64)).max(LESSONS_MAX * 2), tgVideos: z.array(z.string().max(200)).max(LESSONS_MAX * LESSON_VIDEOS_MAX), }) .optional(), }); где course = z.object({ schedule: z.discriminatedUnion(\"mode\", [ z.object({ mode: z.literal(\"all\") }), z.object({ mode: z.literal(\"tasks\"), unlock: z.enum([\"accepted\", \"submitted\"]) }), z.object({ mode: z.literal(\"drip\"), everyDays: z.number().int().min(DRIP_DAYS_MIN).max(DRIP_DAYS_MAX), }), ]), lessons: z.array(lesson).max(LESSONS_MAX), channel: z.string().max(40).nullable().optional(), homeworkDays: z.number().int().min(1).max(HOMEWORK_DAYS_MAX).nullable().optional(), tutor: z.boolean().optional(), cohorts: z .array( z.object({ id: z.string().uuid(), title: z.string().max(COHORT_TITLE_MAX), start: z.string().regex(LOCAL_START_RE), enrollUntil: z.string().regex(LOCAL_DAY_RE).nullable(), chat: z.string().max(40).nullable().optional(), }), ) .max(COHORTS_MAX) .optional(), tariffs: z .record( z.string().uuid(), z.object({ homework: z.boolean(), channel: z.boolean(), accessDays: z.number().int().min(1).max(ACCESS_DAYS_MAX).nullable(), }), ) .optional(), })"
 },
 {
  "name": "courseVariantsFn",
  "file": "admin/courses.functions",
  "method": "GET",
  "doc": "Варианты товара — тарифы курса: название и id.",
  "hint": "Зовёт lib/server-failure (serverFailure)",
  "input": "z.object({ productId: z.string().uuid() })"
 },
 {
  "name": "courseStudentsFn",
  "file": "admin/courses.functions",
  "method": "GET",
  "doc": "Прогресс учеников курса: только чтение, видит вся команда.",
  "hint": "Зовёт core/courses/progress.server (courseStudents)",
  "input": "z.object({ productId: z.string().uuid() })"
 },
 {
  "name": "courseFunnelFn",
  "file": "admin/courses.functions",
  "method": "GET",
  "doc": "Воронка курса по потоку: только чтение, видит вся команда (core/courses/funnel).",
  "hint": "Страница: /admin/students «Ученики». Зовёт core/courses/funnel.server (courseFunnel)",
  "input": "z.object({ productId: z.string().uuid(), cohortId: z.string().uuid().nullable() })"
 },
 {
  "name": "funnelStudentsFn",
  "file": "admin/courses.functions",
  "method": "GET",
  "doc": "Ученики шага воронки — список по клику на цифру.",
  "hint": "Страница: /admin/students «Ученики». Зовёт core/courses/funnel.server (funnelStudents)",
  "input": "z .object({ productId: z.string().uuid(), cohortId: z.string().uuid().nullable(), kind: z.enum([\"opened\", \"homework\", \"quiz\", \"done\", \"finished\"]), lessonNo: z.number().int().min(0).max(100), })"
 },
 {
  "name": "checkCourseChannelFn",
  "file": "admin/courses.functions",
  "method": "POST",
  "doc": "Закрытый канал курса: бот магазина видит его и может приглашать учеников.",
  "hint": "Зовёт app/admin/course-channel.server (checkCourseChannel)",
  "input": "z.object({ channel: z.string().max(40) })"
 },
 {
  "name": "revokeStudentChannelFn",
  "file": "admin/courses.functions",
  "method": "POST",
  "doc": "Исключить ученика из закрытого канала курса (менеджер и выше).",
  "hint": "Зовёт app/admin/course-channel.server (revokeStudentChannel)",
  "input": "z.object({ orderItemId: z.string().uuid() })"
 },
 {
  "name": "resetQuizAttemptsFn",
  "file": "admin/courses.functions",
  "method": "POST",
  "doc": "«Сбросить попытки» теста ученику: лимит считается заново (менеджер и выше).",
  "hint": "Зовёт core/courses/lesson-quiz.server (resetQuizAttempts)",
  "input": "z.object({ orderItemId: z.string().uuid() })"
 },
 {
  "name": "extendStudentAccessFn",
  "file": "admin/courses.functions",
  "method": "POST",
  "doc": "Продлить ученику доступ вручную до конца дня, с причиной (менеджер и выше).",
  "hint": "Зовёт core/courses/extend.server (extendStudentAccess)",
  "input": "z .object({ orderItemId: z.string().uuid(), day: z.string().regex(LOCAL_DAY_RE), reason: z.string().max(300), })"
 },
 {
  "name": "createNextCohortFn",
  "file": "admin/courses.functions",
  "method": "POST",
  "doc": "«Создать следующий поток»: копия последнего потока со сдвигом старта (менеджер и выше).",
  "hint": "Зовёт core/courses/course.server (createNextCohort)",
  "input": "z.object({ productId: z.string().uuid(), startDay: z.string().regex(LOCAL_DAY_RE) })"
 },
 {
  "name": "saveLiveFn",
  "file": "admin/courses.functions",
  "method": "POST",
  "doc": "Эфир потока: добавить или поправить (Ш1, менеджер и выше). Id задаёт форма.",
  "hint": "Зовёт core/courses/lives.server (saveLive)",
  "input": "z .object({ productId: z.string().uuid(), cohortId: z.string().uuid(), live: z.object({ id: z.string().uuid(), title: z.string().max(LIVE_TITLE_MAX), at: z.string().regex(LOCAL_START_RE), link: z.string().max(LIVE_LINK_MAX).nullable(), recording: z.string().max(LIVE_LINK_MAX).nullable().optional(), durationMin: z.number().int().optional(), }), })"
 },
 {
  "name": "deleteLiveFn",
  "file": "admin/courses.functions",
  "method": "POST",
  "doc": "Удалить эфир потока (менеджер и выше).",
  "hint": "Зовёт core/courses/lives.server (deleteLive)",
  "input": "z .object({ productId: z.string().uuid(), cohortId: z.string().uuid(), liveId: z.string().uuid(), })"
 },
 {
  "name": "moveStudentCohortFn",
  "file": "admin/courses.functions",
  "method": "POST",
  "doc": "Перевести ученика в другой поток (менеджер и выше).",
  "hint": "Зовёт app/admin/course-channel.server (moveStudent)",
  "input": "z.object({ orderItemId: z.string().uuid(), cohortId: z.string().uuid() })"
 },
 {
  "name": "channelStrangersFn",
  "file": "admin/courses.functions",
  "method": "GET",
  "doc": "Видимые боту участники закрытых каналов без действующей покупки (только чтение).",
  "hint": "Страница: /admin/products_/$id. Зовёт app/admin/course-channel.server (listChannelStrangers)",
  "input": ""
 },
 {
  "name": "kickChannelStrangerFn",
  "file": "admin/courses.functions",
  "method": "POST",
  "doc": "Исключить постороннего из закрытого канала курса (менеджер и выше).",
  "hint": "Зовёт app/admin/course-channel.server (kickStranger)",
  "input": "z.object({ channel: z.string().max(40), userId: z.number().int().positive() })"
 },
 {
  "name": "schoolStudentsFn",
  "file": "admin/courses.functions",
  "method": "GET",
  "doc": "«Ученики» онлайн-школы: все курсы магазина с учениками (только чтение).",
  "hint": "Страница: /admin/students «Ученики». Зовёт app/admin/students.server (schoolStudents)",
  "input": ""
 },
 {
  "name": "schoolOverviewFn",
  "file": "admin/courses.functions",
  "method": "GET",
  "doc": "Сводка онлайн-школы для главной админки.",
  "hint": "Страница: /admin «Обзор». Зовёт app/admin/students.server (schoolOverview)",
  "input": ""
 },
 {
  "name": "schoolLaunchFn",
  "file": "admin/courses.functions",
  "method": "GET",
  "doc": "Чеклист запуска онлайн-школы для главной админки (только чтение).",
  "hint": "Страница: /admin «Обзор». Зовёт app/admin/school-launch.server (schoolLaunchInput); core/courses/launch (launchSteps, launchHints)",
  "input": ""
 },
 {
  "name": "courseLandingFn",
  "file": "admin/courses.functions",
  "method": "GET",
  "doc": "Страница курса на витрине (core/courses/landing): прочитать.",
  "hint": "Страница: /admin/products_/$id. Зовёт core/courses/landing.server (getLanding)",
  "input": "z.object({ productId: z.string().uuid() })"
 },
 {
  "name": "saveCourseLandingFn",
  "file": "admin/courses.functions",
  "method": "POST",
  "doc": "Страница курса: сохранить (менеджер и выше).",
  "hint": "Страница: /admin/products_/$id. Зовёт core/courses/landing.server (saveLanding)",
  "input": "z.object({ productId: z.string().uuid(), landing }); где landing = z.object({ on: z.boolean(), theme: z.enum(LANDING_THEMES), accent: z.string().regex(ACCENT_RE).nullable(), headline: z.string().max(LL.headline), subtitle: z.string().max(LL.subtitle), // Проверка формы и занятости — в saveLanding (понятный отказ продавцу). short: z.string().max(64).nullable().default(null), order: z.array(z.enum(LANDING_BLOCKS)).max(LANDING_BLOCKS.length), hidden: z.array(z.enum(LANDING_BLOCKS)).max(LANDING_BLOCKS.length), authors: z .array( z.object({ photo: z.string().max(512).nullable(), name: z.string().max(LL.authorName), text: z.string().max(LL.authorText), }), ) .max(LL.authors), learn: z.array(z.string().max(LL.learnItem)).max(LL.learn), works: z.array(z.string().max(512)).max(LL.works), quotes: z .array(z.object({ name: z.string().max(LL.quoteName), text: z.string().max(LL.quoteText) })) .max(LL.quotes), faq: z.array(z.object({ q: z.string().max(LL.faqQ), a: z.string().max(LL.faqA) })).max(LL.faq), })"
 },
 {
  "name": "removeLessonTgVideoFn",
  "file": "admin/courses.functions",
  "method": "POST",
  "doc": "«Убрать» у видео урока, присланного боту: сразу, без общей кнопки «Сохранить».",
  "hint": "Страница: /admin/products_/$id. Зовёт core/courses/lesson-by-bot.server (removeLessonTgVideo)",
  "input": "tgVideo; где tgVideo = z.object({ productId: z.string().uuid(), lessonId: z.string().max(64), fileId: z.string().min(1).max(200), })"
 },
 {
  "name": "sendLessonTgVideoFn",
  "file": "admin/courses.functions",
  "method": "POST",
  "doc": "«Прислать мне в Telegram»: посмотреть видео урока из бота.",
  "hint": "Страница: /admin/products_/$id. Зовёт app/admin/course-tg-video.server (sendLessonTgVideo)",
  "input": "tgVideo; где tgVideo = z.object({ productId: z.string().uuid(), lessonId: z.string().max(64), fileId: z.string().min(1).max(200), })"
 },
 {
  "name": "crmFn",
  "file": "admin/crm.functions",
  "method": "GET",
  "doc": "Вебхук CRM: адрес и включён ли.",
  "hint": "Страница: /admin/settings. Зовёт core/crm/webhook (loadCrm, CRM_EVENTS)",
  "input": ""
 },
 {
  "name": "saveCrmFn",
  "file": "admin/crm.functions",
  "method": "POST",
  "doc": "Настроить вебхук CRM (адрес, секрет).",
  "hint": "Страница: /admin/settings. Зовёт core/crm/webhook (loadCrm, parseCrm, saveCrm, safeWebhookUrl)",
  "input": "z .object({ url: z.string().max(2000), /** null — оставить прежний секрет. */ secret: z.string().max(200).nullable(), events: z.array(z.string()).max(10), })"
 },
 {
  "name": "testCrmFn",
  "file": "admin/crm.functions",
  "method": "POST",
  "doc": "Отправить пробный заказ в CRM.",
  "hint": "Страница: /admin/settings. Зовёт app/admin/crm.server (sendCrmPing)",
  "input": ""
 },
 {
  "name": "retryCrmDeliveryFn",
  "file": "admin/crm.functions",
  "method": "POST",
  "doc": "Повтор упавшего настоящего события из журнала: то же тело, тот же `event_id`.",
  "hint": "Страница: /admin/settings. Зовёт core/crm/retry (retryCrmEvent)",
  "input": "z.object({ outboxId: z.string().uuid() })"
 },
 {
  "name": "crmLogFn",
  "file": "admin/crm.functions",
  "method": "GET",
  "doc": "Журнал доставки: последние отправки вебхука (без тела и секрета), от новых к старым.",
  "hint": "Страница: /admin/settings. Зовёт core/crm/log (loadCrmLog)",
  "input": ""
 },
 {
  "name": "adminSearchFn",
  "file": "admin/customers.functions",
  "method": "GET",
  "doc": "Поиск по админке (⌘K): заказы, товары и покупатели по одной строке (core/search/admin-search).",
  "hint": "Страница: /admin. Зовёт core/search/admin-search (adminSearch)",
  "input": "z.object({ q: z.string().trim().min(1).max(100) })"
 },
 {
  "name": "customersFn",
  "file": "admin/customers.functions",
  "method": "GET",
  "doc": "Покупатели магазина с поиском (имя, телефон, username).",
  "hint": "Страница: /admin/customers_/$key «Карточка покупателя». Зовёт core/orders/admin (listCustomers)",
  "input": "z.object({ q: z.string().optional() }).parse(d ?? {})"
 },
 {
  "name": "customersPageFn",
  "file": "admin/customers.functions",
  "method": "GET",
  "doc": "Страница «Покупатели»: до 200 самых новых под поиск и сколько подошло всего.",
  "hint": "Страница: /admin/customers «Покупатели». Зовёт core/orders/admin (searchCustomers)",
  "input": "z.object({ q: z.string().max(200).optional() }).parse(d ?? {})"
 },
 {
  "name": "blockedListFn",
  "file": "admin/customers.functions",
  "method": "GET",
  "doc": "Чёрный список целиком — и те, кого нет среди покупателей (блок из v1). Модуль выключен — пусто: тогда блок и не действует (customers.isBlocked).",
  "hint": "Страница: /admin/customers «Покупатели». Зовёт core/orders/admin (listBlocked)",
  "input": ""
 },
 {
  "name": "customerCardFn",
  "file": "admin/customers.functions",
  "method": "GET",
  "doc": "Карточка покупателя: профиль, заказы, обращения, заявки, чат, теги и заметка продавца.",
  "hint": "Страница: /admin/customers_/$key «Карточка покупателя». Зовёт core/customers/card (customerCard, knownTags)",
  "input": "z.object({ key: z.string().min(1).max(200) })"
 },
 {
  "name": "saveCustomerNoteFn",
  "file": "admin/customers.functions",
  "method": "POST",
  "doc": "Теги и заметка продавца о покупателе (слиянием в bot_users.metadata).",
  "hint": "Страница: /admin/chat; /admin/customers_/$key «Карточка покупателя». Зовёт core/customers/card (setSellerNote)",
  "input": "z .object({ key: z.string().min(1).max(200), tags: z.array(z.string().max(100)).max(50), note: z.string().max(4000), // Версия заметки из последнего чтения (null — заметки не было); идёт в условие записи. version: z.string().datetime({ offset: true }).nullable(), })"
 },
 {
  "name": "linkCustomerFn",
  "file": "admin/customers.functions",
  "method": "POST",
  "doc": "«Это тот же человек»: ручная связь двух профилей покупателя (core/customers/identity).",
  "hint": "Страница: /admin/customers_/$key «Карточка покупателя». Зовёт core/customers/identity (linkProfiles)",
  "input": "z.object({ key: z.string().min(1).max(200), other: z.string().min(1).max(200) })"
 },
 {
  "name": "unlinkCustomerFn",
  "file": "admin/customers.functions",
  "method": "POST",
  "doc": "Разъединить двух покупателей, ошибочно склеенных в одну карточку.",
  "hint": "Страница: /admin/customers_/$key «Карточка покупателя». Зовёт core/customers/identity (unlinkProfiles)",
  "input": "z.object({ key: z.string().min(1).max(200), other: z.string().min(1).max(200) })"
 },
 {
  "name": "saveCustomerBirthdayFn",
  "file": "admin/customers.functions",
  "method": "POST",
  "doc": "День рождения покупателя из карточки (core/funnel/birthday); пусто — убрать.",
  "hint": "Страница: /admin/customers_/$key «Карточка покупателя». Зовёт core/funnel/birthday (parseBirthday, setCustomerBirthday); core/customers/customers (getCustomer)",
  "input": "z.object({ key: z.string().min(1).max(200), birthday: z.string().max(20) })"
 },
 {
  "name": "customerCountriesFn",
  "file": "admin/customers.functions",
  "method": "GET",
  "doc": "Страны оплаты магазина — для смены страны покупателя в карточке.",
  "hint": "Страница: /admin/customers_/$key «Карточка покупателя». Зовёт core/orders/order-model (listActivePaymentMethods)",
  "input": ""
 },
 {
  "name": "saveCustomerCountryFn",
  "file": "admin/customers.functions",
  "method": "POST",
  "doc": "Сменить страну покупателя (выбрал не ту в боте): цены и оплата пойдут по новой.",
  "hint": "Страница: /admin/customers_/$key «Карточка покупателя». Зовёт core/orders/order-model (listActivePaymentMethods); core/customers/customers (getCustomer, setCustomerCountry)",
  "input": "z.object({ key: z.string().min(1).max(200), code: z.string().min(1).max(10) })"
 },
 {
  "name": "setBlockedFn",
  "file": "admin/customers.functions",
  "method": "POST",
  "doc": "Заблокировать или разблокировать покупателя в боте.",
  "hint": "Страница: /admin/customers «Покупатели». Модуль blocked, роль manager. Зовёт core/orders/admin (setBlocked)",
  "input": "z .object({ telegramId: z.number().int(), blocked: z.boolean(), username: z.string().nullable().optional(), firstName: z.string().nullable().optional(), reason: z.string().max(200).optional(), })"
 },
 {
  "name": "deliveryZonesFn",
  "file": "admin/delivery-zones.functions",
  "method": "GET",
  "doc": "Зоны доставки с ценами.",
  "hint": "Страница: /admin/settings",
  "input": ""
 },
 {
  "name": "saveDeliveryZoneFn",
  "file": "admin/delivery-zones.functions",
  "method": "POST",
  "doc": "Создать (id: null) или изменить зону доставки: название, цена, включена ли.",
  "hint": "Страница: /admin/settings",
  "input": "z .object({ id: uuid.nullable(), name: z.string().min(1).max(80), price: z.number().min(0), isActive: z.boolean(), sortOrder: z.number().int(), }); где uuid = z.string().uuid()"
 },
 {
  "name": "deleteDeliveryZoneFn",
  "file": "admin/delivery-zones.functions",
  "method": "POST",
  "doc": "Удалить зону доставки.",
  "hint": "Страница: /admin/settings",
  "input": "z.object({ id: uuid }); где uuid = z.string().uuid()"
 },
 {
  "name": "storeDesignFn",
  "file": "admin/design.functions",
  "method": "GET",
  "doc": "Оформление витрины (core/storefront/design): читают все сотрудники, меняет владелец.",
  "hint": "Страница: /admin/settings. Зовёт core/storefront/design.server (designView)",
  "input": ""
 },
 {
  "name": "saveStoreDesignFn",
  "file": "admin/design.functions",
  "method": "POST",
  "doc": "Оформление витрины: тема, обложка, блоки.",
  "hint": "Страница: /admin/settings. Роль admin. Зовёт core/storefront/design.server (saveDesign)",
  "input": "z .object({ theme: z.enum(STORE_THEMES), cover: z.boolean(), blocks: z.array(z.enum(STORE_BLOCKS)).max(STORE_BLOCKS.length), photo: z.enum(PHOTO_SHAPES), })"
 },
 {
  "name": "freeDeliveryFn",
  "file": "admin/free-delivery.functions",
  "method": "GET",
  "doc": "Бесплатная доставка от суммы (core/fulfillment/free-delivery): читают все сотрудники, меняет владелец.",
  "hint": "Страница: /admin/settings. Зовёт core/fulfillment/free-delivery (loadFreeDeliveryRules); core/fulfillment/fulfillment (activeDeliveryZones); core/discounts/discounts (shopCurrency)",
  "input": ""
 },
 {
  "name": "saveFreeDeliveryFn",
  "file": "admin/free-delivery.functions",
  "method": "POST",
  "doc": "Бесплатная доставка от суммы: общий порог и пороги по зонам (0 — выключено).",
  "hint": "Страница: /admin/settings. Роль admin. Зовёт core/fulfillment/free-delivery (saveFreeDeliveryRules); core/fulfillment/fulfillment (activeDeliveryZones)",
  "input": "z .object({ general: z.number().min(0).max(100_000_000), zones: z.record(z.string().uuid(), z.number().min(0).max(100_000_000)), })"
 },
 {
  "name": "funnelFn",
  "file": "admin/funnel.functions",
  "method": "GET",
  "doc": "Цепочка приветственных сообщений новым покупателям.",
  "hint": "Страница: /admin/broadcasts «Рассылки». Зовёт core/funnel/funnel (loadFunnel)",
  "input": ""
 },
 {
  "name": "saveFunnelFn",
  "file": "admin/funnel.functions",
  "method": "POST",
  "doc": "Настроить цепочку приветственных сообщений (шаги через N часов).",
  "hint": "Страница: /admin/broadcasts «Рассылки». Зовёт core/funnel/funnel (parseFunnel, saveFunnel)",
  "input": "z .object({ enabled: z.boolean(), stopOnOrder: z.boolean(), steps: z .array( z.object({ afterHours: z .number() .int() .min(1) .max(45 * 24), text: z.string().min(1).max(2000), catalogButton: z.boolean(), }), ) .max(10), })"
 },
 {
  "name": "birthdayFn",
  "file": "admin/funnel.functions",
  "method": "GET",
  "doc": "Поздравление с днём рождения (core/funnel/birthday).",
  "hint": "Страница: /admin/broadcasts «Рассылки». Зовёт core/funnel/birthday (loadBirthday)",
  "input": ""
 },
 {
  "name": "saveBirthdayFn",
  "file": "admin/funnel.functions",
  "method": "POST",
  "doc": "Поздравление с днём рождения: текст и промокод.",
  "hint": "Страница: /admin/broadcasts «Рассылки». Зовёт core/funnel/birthday (saveBirthday)",
  "input": "z .object({ enabled: z.boolean(), text: z.string().max(2000), promo: z.string().max(40), })"
 },
 {
  "name": "giftWrapFn",
  "file": "admin/gift-wrap.functions",
  "method": "GET",
  "doc": "Подарочная упаковка (core/orders/gift-wrap, модуль bundles): читают все сотрудники, меняет владелец.",
  "hint": "Страница: /admin/settings. Модуль bundles. Зовёт core/orders/gift-wrap (loadGiftWrap); core/discounts/discounts (shopCurrency); core/orders/gift (giftAskOn)",
  "input": ""
 },
 {
  "name": "saveGiftWrapFn",
  "file": "admin/gift-wrap.functions",
  "method": "POST",
  "doc": "Подарочная упаковка: включена ли и цена.",
  "hint": "Страница: /admin/settings. Модуль bundles, роль admin. Зовёт core/orders/gift-wrap (saveGiftWrap, loadGiftWrap); core/i18n/user-error (UserError); core/orders/gift (saveGiftAsk, giftAskOn)",
  "input": "z .object({ on: z.boolean(), price: z.number().min(0).max(100_000_000), ask: z.boolean().optional(), })"
 },
 {
  "name": "giveawaysFn",
  "file": "admin/giveaways.functions",
  "method": "GET",
  "doc": "Розыгрыши магазина.",
  "hint": "Страница: /admin/broadcasts «Рассылки». Зовёт core/giveaways/giveaway (listGiveaways)",
  "input": ""
 },
 {
  "name": "saveGiveawayFn",
  "file": "admin/giveaways.functions",
  "method": "POST",
  "doc": "Без `id` — новый розыгрыш; с `id` и `rev` — правка открытого.",
  "hint": "Страница: /admin/broadcasts «Рассылки». Зовёт core/giveaways/giveaway (createGiveaway, updateGiveaway); channels/zernio/automations.server (ownsZernioAccount)",
  "input": "inputSchema .extend({ id: z.string().max(16).optional(), rev: z.number().int().optional() }); где inputSchema = z.object({ title: z.string().max(200), prize: z.string().max(500), channel: z.enum(GIVEAWAY_CHANNELS), conditions: z.string().max(3000), endsAt: z.string().max(40), winners: z.number(), subscribeChannel: z.string().max(60), igAccountId: z.string().max(100).default(\"\"), igPostId: z.string().max(100).default(\"\"), igPostLabel: z.string().max(200).default(\"\"), igKeyword: z.string().max(100).default(\"\"), igReply: z.string().max(2000).default(\"\"), excludeBlocked: z.boolean(), excludeStaff: z.boolean(), prizePromoPercent: z.number().default(0), promoDays: z.number().default(30), consolationPercent: z.number().default(0), })"
 },
 {
  "name": "closeGiveawayFn",
  "file": "admin/giveaways.functions",
  "method": "POST",
  "doc": "Закрыть приём участников в розыгрыш досрочно (победителей выбирает отдельная функция).",
  "hint": "Страница: /admin/broadcasts «Рассылки». Зовёт core/giveaways/giveaway (closeGiveaway)",
  "input": "z.object({ id: z.string().max(16) })"
 },
 {
  "name": "giveawayResultsFn",
  "file": "admin/giveaways.functions",
  "method": "GET",
  "doc": "Итоги розыгрыша: участники, новые покупатели, подписка, заказы за 14 дней. Только чтение.",
  "hint": "Зовёт core/giveaways/results (giveawayResults); channels/telegram/notify (adminTelegramApi); channels/telegram/giveaway (membership)",
  "input": "z.object({ id: z.string().max(16) })"
 },
 {
  "name": "drawGiveawayFn",
  "file": "admin/giveaways.functions",
  "method": "POST",
  "doc": "Выбрать победителей. Повтор возвращает уже выбранных.",
  "hint": "Зовёт core/giveaways/draw (drawWinners)",
  "input": "z.object({ id: z.string().max(16) })"
 },
 {
  "name": "rerollGiveawayWinnerFn",
  "file": "admin/giveaways.functions",
  "method": "POST",
  "doc": "Заменить победителя; причина обязательна и остаётся в журнале розыгрыша.",
  "hint": "Зовёт core/giveaways/draw (rerollWinner)",
  "input": "z .object({ id: z.string().max(16), userKey: z.string().max(80), reason: z.string().max(500) })"
 },
 {
  "name": "gradeSubsFn",
  "file": "admin/grade-subs.functions",
  "method": "GET",
  "doc": "Четверти, классы, товары, заполненность недель и подписчики.",
  "hint": "Страница: /admin/grade-subs «Классы и недели». Зовёт app/admin/grade-subs.server (gradeSubsPage)",
  "input": ""
 },
 {
  "name": "saveGradeSubsFn",
  "file": "admin/grade-subs.functions",
  "method": "POST",
  "doc": "Сохранить четверти, классы, предметы и товары подписки.",
  "hint": "Страница: /admin/grade-subs «Классы и недели». Зовёт app/admin/grade-subs.server (saveGradeConfig)",
  "input": "z.object({ config: z.unknown() })"
 },
 {
  "name": "gradeWeekFn",
  "file": "admin/grade-subs.functions",
  "method": "GET",
  "doc": "Материалы одной клетки «предмет × неделя».",
  "hint": "Страница: /admin/grade-subs «Классы и недели». Зовёт app/admin/grade-subs.server (gradeWeekMaterials)",
  "input": "cell; где cell = z.object({ classId: z.string().max(12), subjectId: z.string().max(12), weekKey: z.string().max(30), })"
 },
 {
  "name": "saveGradeWeekFn",
  "file": "admin/grade-subs.functions",
  "method": "POST",
  "doc": "Заменить файлы и ссылки недели предмета.",
  "hint": "Страница: /admin/grade-subs «Классы и недели». Зовёт app/admin/grade-subs.server (saveGradeWeek)",
  "input": "cell .extend({ files: z .array( z.object({ path: z.string().max(200), name: z.string().trim().min(1).max(120), size: z.number().int().nonnegative().nullable(), day: weekDay, sample: z.boolean().optional(), }), ) .max(50), links: z .array( z.object({ title: z.string().trim().min(1).max(80), url: z.string().max(500), day: weekDay, sample: z.boolean().optional(), }), ) .max(50), }); где cell = z.object({ classId: z.string().max(12), subjectId: z.string().max(12), weekKey: z.string().max(30), }); weekDay = z .union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]) .optional()"
 },
 {
  "name": "testGradeWeekFn",
  "file": "admin/grade-subs.functions",
  "method": "POST",
  "doc": "Отправить материалы этой недели (или выбранного дня) себе в Telegram для проверки.",
  "hint": "Страница: /admin/grade-subs «Классы и недели». Зовёт app/admin/grade-subs.server (testGradeWeek)",
  "input": "cell .extend({ day: z .union([ z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5), ]) .optional(), }); где cell = z.object({ classId: z.string().max(12), subjectId: z.string().max(12), weekKey: z.string().max(30), })"
 },
 {
  "name": "grantGradeWeeksFn",
  "file": "admin/grade-subs.functions",
  "method": "POST",
  "doc": "Выдать подписчику недели класса вручную (подарок, компенсация, продление).",
  "hint": "Страница: /admin/grade-subs «Классы и недели». Зовёт app/admin/grade-subs.server (grantGradeWeeks)",
  "input": "z .object({ telegramId: tg, classId: z.string().max(12), weeks: z.number().int().min(1).max(16), reason, }); где reason = z.string().trim().min(1).max(200); tg = z.number().int().positive()"
 },
 {
  "name": "revokeGradeGrantFn",
  "file": "admin/grade-subs.functions",
  "method": "POST",
  "doc": "Отменить ручную выдачу недель.",
  "hint": "Страница: /admin/grade-subs «Классы и недели». Зовёт app/admin/grade-subs.server (revokeGradeGrant)",
  "input": "z.object({ telegramId: tg, grantId: z.string().max(20), reason }); где reason = z.string().trim().min(1).max(200); tg = z.number().int().positive()"
 },
 {
  "name": "moveGradeItemFn",
  "file": "admin/grade-subs.functions",
  "method": "POST",
  "doc": "Перенести покупку подписки в другой класс.",
  "hint": "Страница: /admin/grade-subs «Классы и недели». Зовёт app/admin/grade-subs.server (moveGradeItem)",
  "input": "z .object({ telegramId: tg, itemId: z.string().max(40), to: z.string().max(12), reason }); где reason = z.string().trim().min(1).max(200); tg = z.number().int().positive()"
 },
 {
  "name": "createGradeProductsFn",
  "file": "admin/grade-subs.functions",
  "method": "POST",
  "doc": "Создать товары класса (неделя, месяц, четверть) и привязать их.",
  "hint": "Страница: /admin/grade-subs «Классы и недели». Зовёт app/admin/grade-subs.server (createGradeProducts)",
  "input": "z .object({ classId: z.string().max(12), prices: z.object({ week: price, month: price, quarter: price }), }); где price = z.number().int().min(1).max(10_000_000).optional()"
 },
 {
  "name": "updateGradePricesFn",
  "file": "admin/grade-subs.functions",
  "method": "POST",
  "doc": "Обновить цены привязанных товаров класса (неделя, месяц, четверть).",
  "hint": "Страница: /admin/grade-subs «Классы и недели». Зовёт app/admin/grade-subs.server (updateGradePrices)",
  "input": "z .object({ classId: z.string().max(12), prices: z.object({ week: price, month: price, quarter: price }), }); где price = z.number().int().min(1).max(10_000_000).optional()"
 },
 {
  "name": "toggleGradeWeekOpenFn",
  "file": "admin/grade-subs.functions",
  "method": "POST",
  "doc": "Открыть неделю досрочно или вернуть открытие по расписанию.",
  "hint": "Страница: /admin/grade-subs «Классы и недели». Зовёт app/admin/grade-subs.server (toggleGradeWeekOpen)",
  "input": "z.object({ weekKey: z.string().max(30), open: z.boolean() })"
 },
 {
  "name": "fixGradeLinksFn",
  "file": "admin/grade-subs.functions",
  "method": "POST",
  "doc": "Поставить товарам подписки ссылку «вход в бота».",
  "hint": "Страница: /admin/grade-subs «Классы и недели». Зовёт app/admin/grade-subs.server (fixGradeLinks)",
  "input": ""
 },
 {
  "name": "gradeBroadcastFn",
  "file": "admin/grade-subs.functions",
  "method": "POST",
  "doc": "Сообщение подписчикам класса (каждому один раз).",
  "hint": "Страница: /admin/grade-subs «Классы и недели». Зовёт app/admin/grade-subs.server (gradeBroadcast)",
  "input": "z .object({ id: z.string().regex(/^[a-z0-9]{6,24}$/), classId: z.string().max(12), audience: z.enum([\"active\", \"ended\", \"all\"]), text: z.string().trim().min(1).max(2000), })"
 },
 {
  "name": "ticketsFn",
  "file": "admin/helpdesk.functions",
  "method": "GET",
  "doc": "Обращения покупателей (открытые, ждут, закрытые).",
  "hint": "Страница: /admin/tickets «Обращения». Модуль helpdesk. Зовёт core/helpdesk/tickets (listTickets, countOpenTickets, ratingStats); core/settings/settings (getSetting); core/inbox/inbox (QUICK_REPLIES_KEY, parseQuickReplies)",
  "input": "z.object({ status: status.nullish() }).parse(d ?? {}); где status = z.enum([\"open\", \"waiting\", \"closed\"])"
 },
 {
  "name": "ticketFn",
  "file": "admin/helpdesk.functions",
  "method": "GET",
  "doc": "Одно обращение покупателя с перепиской.",
  "hint": "Модуль helpdesk. Зовёт core/helpdesk/tickets (getTicket); app/admin/helpdesk.server (helpdeskTeam)",
  "input": "z.object({ id: z.string().uuid() })"
 },
 {
  "name": "updateTicketFn",
  "file": "admin/helpdesk.functions",
  "method": "POST",
  "doc": "Изменить обращение: статус, ответственный.",
  "hint": "Страница: /admin/tickets «Обращения». Модуль helpdesk, роль manager. Зовёт app/admin/helpdesk.server (helpdeskTeam, notifyTicketClosed); core/helpdesk/tickets (getTicket, updateTicket)",
  "input": "z .object({ id: z.string().uuid(), status: status.optional(), assignee: z.string().max(64).nullable().optional(), note: z.string().max(1000).optional(), }); где status = z.enum([\"open\", \"waiting\", \"closed\"])"
 },
 {
  "name": "ticketOverdueSaveFn",
  "file": "admin/helpdesk.functions",
  "method": "POST",
  "doc": "Через сколько часов без ответа обращение считается просроченным и приходит напоминанием; 0 — выключено.",
  "hint": "Страница: /admin/tickets «Обращения». Модуль helpdesk, роль manager. Зовёт core/helpdesk/overdue (OVERDUE_KEY, parseOverdueHours); core/settings/settings (setSetting)",
  "input": "z.object({ hours: z.number().int().min(0).max(168) })"
 },
 {
  "name": "ticketReplyFn",
  "file": "admin/helpdesk.functions",
  "method": "POST",
  "doc": "Ответ покупателю прямо из обращения — тот же путь, что «Чат»: в канал покупателя (Telegram, Direct, WhatsApp), запись в историю чата, бот на время замолкает. Ничьё обращение достаётся ответившему.",
  "hint": "Страница: /admin/tickets «Обращения». Модуль helpdesk, роль manager. Зовёт core/helpdesk/tickets (getTicket, updateTicket); app/admin/admin.server (replyAsManager, pauseBotAfterManagerReply); app/admin/helpdesk.server (helpdeskTeam)",
  "input": "z .object({ id: z.string().uuid(), text: z.string().trim().min(1).max(4000), draftId: z.string().uuid().optional(), })"
 },
 {
  "name": "homeworkQueueFn",
  "file": "admin/homework.functions",
  "method": "GET",
  "doc": "Домашние задания учеников на проверке.",
  "hint": "Страница: /admin/homework «Домашние задания». Зовёт app/admin/homework.server (homeworkQueue, cohortChoices); core/courses/curators (parseCurators); core/courses/hw-replies (parseHwReplies)",
  "input": ""
 },
 {
  "name": "reviewHomeworkFn",
  "file": "admin/homework.functions",
  "method": "POST",
  "doc": "Принять или вернуть домашнее задание с комментарием.",
  "hint": "Страница: /admin/homework «Домашние задания». Зовёт app/admin/homework.server (reviewAndNotify)",
  "input": "z .object({ orderItemId: z.string().uuid(), lessonId: z.string().uuid(), rev: z.number().int().min(0), status: z.enum([\"accepted\", \"revise\"]), text: z.string().max(4000), })"
 },
 {
  "name": "saveCuratorsFn",
  "file": "admin/homework.functions",
  "method": "POST",
  "doc": "Кураторы школы: список, режим назначения (менеджер и владелец).",
  "hint": "Страница: /admin/homework «Домашние задания». Зовёт app/admin/homework.server (saveCurators)",
  "input": "z .object({ mode: z.enum([\"rotate\", \"cohort\"]), items: z .array( z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1).max(60), telegramId: z.number().int().positive(), username: z.string().max(40).optional(), cohorts: z.array(z.string().uuid()).max(50).optional(), }), ) .max(20), })"
 },
 {
  "name": "saveHwRepliesFn",
  "file": "admin/homework.functions",
  "method": "POST",
  "doc": "Быстрые ответы куратора к ДЗ: шаблоны комментариев (менеджер и владелец).",
  "hint": "Страница: /admin/homework «Домашние задания». Зовёт app/admin/homework.server (saveHwReplies)",
  "input": "z .object({ replies: z .array(z.object({ title: z.string().max(200), text: z.string().max(4000) })) .max(100), })"
 },
 {
  "name": "instagramFn",
  "file": "admin/instagram.functions",
  "method": "GET",
  "doc": "Автоответы в Direct на комментарии к постам Instagram.",
  "hint": "Страница: /admin/instagram «Автоответы в Direct на комментарии к постам.». Зовёт channels/zernio/api.server (zernioConfigured); core/instagram/rule-template (loadRuleTemplate)",
  "input": ""
 },
 {
  "name": "instagramPostsFn",
  "file": "admin/instagram.functions",
  "method": "GET",
  "doc": "Посты аккаунта Instagram.",
  "hint": "Страница: /admin/broadcasts «Рассылки»; /admin/instagram «Автоответы в Direct на комментарии к постам.». Зовёт channels/zernio/automations.server (listPosts)",
  "input": "z.object({ accountId }); где accountId = z.string().min(1).max(100)"
 },
 {
  "name": "storyPostsFn",
  "file": "admin/instagram.functions",
  "method": "GET",
  "doc": "Публикации всех Instagram-аккаунтов магазина — для тегов товаров консультанта: продавец выбирает пост или рилс картинкой, а не копирует ссылку (как вкладка «Сторис» в v1). Новые сверху.",
  "hint": "Зовёт channels/zernio/automations.server (instagramAccounts, listPosts)",
  "input": ""
 },
 {
  "name": "syncInstagramPostFn",
  "file": "admin/instagram.functions",
  "method": "POST",
  "doc": "Подтянуть пост Instagram по ссылке.",
  "hint": "Страница: /admin/instagram «Автоответы в Direct на комментарии к постам.». Зовёт channels/zernio/automations.server (syncPostByUrl)",
  "input": "z.object({ accountId, url: z.string().url().max(500) }); где accountId = z.string().min(1).max(100)"
 },
 {
  "name": "saveAutomationFn",
  "file": "admin/instagram.functions",
  "method": "POST",
  "doc": "Создать или изменить автоответ на комментарии к посту.",
  "hint": "Страница: /admin/instagram «Автоответы в Direct на комментарии к постам.». Зовёт channels/zernio/automations.server (saveAutomation)",
  "input": "z .object({ id: z.string().max(100).optional(), original: z .object({ platformPostId: z.string().nullable().optional(), postId: z.string().nullable().optional(), trigger: z.string().optional(), }) .optional(), accountId, name: z.string().min(1).max(120), trigger: z.enum([\"comment\", \"story_reply\"]).default(\"comment\"), platformPostId: z.string().max(100).nullable().optional(), postId: z.string().max(100).nullable().optional(), postTitle: postTitleSchema, keywords: z.array(z.string().max(100)).max(50).default([]), replyToAll: z.boolean().default(false), matchMode: z.enum([\"exact\", \"contains\"]).default(\"contains\"), dmMessage: z.string().max(1000), buttons: z.array(buttonSchema).max(3).default([]), commentReply: z.string().max(1000).default(\"\"), // Ещё варианты публичного ответа: Zernio чередует их с основным. commentReplyVariations: z.array(z.string().max(1000)).max(4).default([]), twoStepDm: z.boolean().default(false), secondDmMessage: z.string().max(1000).default(\"\"), unresolvedPrompt: z.string().max(500).default(\"\"), replyPrompt: z.string().max(200).optional(), }); где accountId = z.string().min(1).max(100)"
 },
 {
  "name": "saveRuleTemplateFn",
  "file": "admin/instagram.functions",
  "method": "POST",
  "doc": "«Сделать текстом по умолчанию»: форма нового правила откроется с этим текстом.",
  "hint": "Страница: /admin/instagram «Автоответы в Direct на комментарии к постам.». Зовёт core/instagram/rule-template (saveRuleTemplate)",
  "input": "z .object({ dmMessage: z.string().max(1000), secondDmMessage: z.string().max(1000).default(\"\"), })"
 },
 {
  "name": "deleteAutomationFn",
  "file": "admin/instagram.functions",
  "method": "POST",
  "doc": "Удалить автоответ на комментарии.",
  "hint": "Страница: /admin/instagram «Автоответы в Direct на комментарии к постам.». Зовёт channels/zernio/automations.server (deleteAutomation)",
  "input": "z.object({ id: z.string().min(1).max(100) })"
 },
 {
  "name": "toggleAutomationFn",
  "file": "admin/instagram.functions",
  "method": "POST",
  "doc": "Включить или выключить автоответ на комментарии.",
  "hint": "Страница: /admin/instagram «Автоответы в Direct на комментарии к постам.». Зовёт channels/zernio/automations.server (toggleAutomation)",
  "input": "z.object({ id: z.string().min(1).max(100), isActive: z.boolean() })"
 },
 {
  "name": "automationLogsFn",
  "file": "admin/instagram.functions",
  "method": "GET",
  "doc": "Журнал автоответа: кому и что ушло, ошибки.",
  "hint": "Страница: /admin/instagram «Автоответы в Direct на комментарии к постам.». Зовёт channels/zernio/automations.server (automationLogs)",
  "input": "z.object({ id: z.string().min(1).max(100), onlyFailed: z.boolean().optional() })"
 },
 {
  "name": "postCommentsFn",
  "file": "admin/instagram.functions",
  "method": "GET",
  "doc": "Комментарии к посту Instagram.",
  "hint": "Страница: /admin/instagram «Автоответы в Direct на комментарии к постам.». Зовёт channels/zernio/automations.server (listPostComments, automationId)",
  "input": "z.object({ accountId, postId: z.string().min(1).max(100) }); где accountId = z.string().min(1).max(100)"
 },
 {
  "name": "catchupPrivateFn",
  "file": "admin/instagram.functions",
  "method": "POST",
  "doc": "Ответить в Direct тем, кто прокомментировал пост раньше (догнать).",
  "hint": "Страница: /admin/instagram «Автоответы в Direct на комментарии к постам.». Зовёт channels/zernio/automations.server (sendCatchupPrivateReplies)",
  "input": "z .object({ ...catchupBase, buttons: z.array(buttonSchema).max(3).optional(), twoStepDm: z.boolean().optional(), secondDmMessage: z.string().max(1000).optional(), })"
 },
 {
  "name": "catchupPublicFn",
  "file": "admin/instagram.functions",
  "method": "POST",
  "doc": "Ответить публично на старые комментарии к посту.",
  "hint": "Страница: /admin/instagram «Автоответы в Direct на комментарии к постам.». Зовёт channels/zernio/automations.server (sendCatchupCommentReplies)",
  "input": "z.object(catchupBase)"
 },
 {
  "name": "triggerCommentFallbackFn",
  "file": "admin/instagram.functions",
  "method": "POST",
  "doc": "Запустить резервную проверку комментариев сейчас.",
  "hint": "Страница: /admin/instagram «Автоответы в Direct на комментарии к постам.». Зовёт channels/zernio/automations.server (runCommentDmFallback); channels/zernio/read-meter (zernioReadMeter)",
  "input": ""
 },
 {
  "name": "adjustPointsFn",
  "file": "admin/loyalty.functions",
  "method": "POST",
  "doc": "Ручная правка баллов покупателя (модуль loyalty, менеджер и владелец). Запись в журнал действий — прослойка админки (core/audit/admin-audit): имя функции, покупатель, дельта и причина.",
  "hint": "Страница: /admin/customers_/$key «Карточка покупателя». Модуль loyalty, роль manager. Зовёт core/loyalty/adjust (adjustCustomerPoints)",
  "input": "z .object({ key: z.string().min(1).max(200), delta: z .number() .int() .refine((n) => n !== 0 && Math.abs(n) <= MAX_POINTS_ADJUST), reason: z.string().trim().min(ADJUST_REASON_MIN).max(ADJUST_REASON_MAX), })"
 },
 {
  "name": "referralReportFn",
  "file": "admin/loyalty.functions",
  "method": "GET",
  "doc": "Отчёт «Рефералы» в «Скидках»: имена покупателей — роль не ниже менеджера, как у выгрузки покупателей.",
  "hint": "Страница: /admin/discounts «Скидки». Модуль referral. Зовёт core/export/export (CONTACTS_MIN_ROLE); core/referrals/report (referralReport)",
  "input": ""
 },
 {
  "name": "loyaltyTiersFn",
  "file": "admin/loyalty.functions",
  "method": "GET",
  "doc": "Уровни лояльности для карточки в «Скидках» (модуль loyalty, чтение — любой админ магазина).",
  "hint": "Страница: /admin/discounts «Скидки». Модуль loyalty",
  "input": ""
 },
 {
  "name": "saveLoyaltyTiersFn",
  "file": "admin/loyalty.functions",
  "method": "POST",
  "doc": "Сохранить уровни (владелец, как и остальные настройки лояльности): до 4, суммы «от» разные.",
  "hint": "Страница: /admin/discounts «Скидки». Модуль loyalty, роль admin. Зовёт core/settings/settings (setSetting)",
  "input": "z .object({ tiers: z.array( z.object({ name: z.string().max(80), from: z.number(), percent: z.number() }), ), })"
 },
 {
  "name": "marketplaceFn",
  "file": "admin/marketplace.functions",
  "method": "GET",
  "doc": "Согласие на площадку FrogFlow (core/marketplace): читают все сотрудники, меняет владелец.",
  "hint": "Страница: /admin/settings. Зовёт core/marketplace/settings.server (marketplaceView)",
  "input": ""
 },
 {
  "name": "saveMarketplaceListingFn",
  "file": "admin/marketplace.functions",
  "method": "POST",
  "doc": "Показывать ли магазин в общем каталоге магазинов: категория, город.",
  "hint": "Страница: /admin/settings. Роль admin. Зовёт core/marketplace/settings.server (saveMarketplaceListing)",
  "input": "z .object({ listed: z.boolean(), category: z.string().max(60), city: z.string().max(60) })"
 },
 {
  "name": "marketClicksFn",
  "file": "admin/marketplace.functions",
  "method": "GET",
  "doc": "«Ваши переходы с площадки» за 30 дней; null — счётчика ещё нет.",
  "hint": "Страница: /admin/settings. Зовёт core/marketplace/analytics.server (shopMarketClicks)",
  "input": ""
 },
 {
  "name": "minOrderFn",
  "file": "admin/min-order.functions",
  "method": "GET",
  "doc": "Минимальная сумма заказа магазина (core/cart/min-order): читают все сотрудники, меняет владелец.",
  "hint": "Страница: /admin/settings. Зовёт core/cart/min-order (loadMinOrder); core/discounts/discounts (shopCurrency)",
  "input": ""
 },
 {
  "name": "saveMinOrderFn",
  "file": "admin/min-order.functions",
  "method": "POST",
  "doc": "Минимальная сумма заказа (0 — без минимума).",
  "hint": "Страница: /admin/settings. Роль admin. Зовёт core/cart/min-order (saveMinOrder)",
  "input": "z.object({ amount: z.number().min(0).max(100_000_000) })"
 },
 {
  "name": "newsFn",
  "file": "admin/news.functions",
  "method": "GET",
  "doc": "Что нового на платформе.",
  "hint": "Страница: /admin/news «Что нового». Зовёт core/catalog/low-stock (sellerLocale); core/news/news (loadNews)",
  "input": ""
 },
 {
  "name": "newsReadFn",
  "file": "admin/news.functions",
  "method": "POST",
  "doc": "Открыли страницу — видимые новости прочитаны, бейдж в меню гаснет.",
  "hint": "Страница: /admin/news «Что нового». Зовёт core/news/news (markNewsRead)",
  "input": ""
 },
 {
  "name": "voteNewsFn",
  "file": "admin/news.functions",
  "method": "POST",
  "doc": "Голос в опросе: отдать может владелец и менеджер, один раз на магазин.",
  "hint": "Страница: /admin/news «Что нового». Роль manager. Зовёт core/news/news (voteNews)",
  "input": "z.object({ newsId: z.string().uuid(), option: z.number().int().min(0).max(3) })"
 },
 {
  "name": "notificationsFn",
  "file": "admin/notifications.functions",
  "method": "GET",
  "doc": "Лента уведомлений магазина за 30 дней и сколько в ней нового для этого входа.",
  "hint": "Страница: /admin/notifications «Уведомления». Зовёт core/notifications/feed (listNotifications)",
  "input": ""
 },
 {
  "name": "notificationsStampFn",
  "file": "admin/notifications.functions",
  "method": "GET",
  "doc": "Метка ленты: последнее событие и отзыв. Лента читается, только когда метка сменилась.",
  "hint": "Страница: /admin/notifications «Уведомления». Зовёт core/notifications/feed (notificationStamp)",
  "input": ""
 },
 {
  "name": "markNotificationsReadFn",
  "file": "admin/notifications.functions",
  "method": "POST",
  "doc": "«Отметить всё прочитанным»: время в `settings.notify_read` по логину, только вперёд.",
  "hint": "Страница: /admin/notifications «Уведомления». Зовёт core/tenant/resolve.server (patchTenantSettings)",
  "input": ""
 },
 {
  "name": "notifyPrefsFn",
  "file": "admin/notify.functions",
  "method": "GET",
  "doc": "Какие уведомления продавец получает в Telegram и на почту.",
  "hint": "Страница: /admin/settings. Зовёт core/notify/prefs (loadNotifyPrefs); core/mail/mail.server (isMailConfigured)",
  "input": ""
 },
 {
  "name": "saveNotifyPrefsFn",
  "file": "admin/notify.functions",
  "method": "POST",
  "doc": "Настроить уведомления продавцу (по видам: Telegram, почта).",
  "hint": "Страница: /admin/settings. Модуль notify_in_bot, роль admin",
  "input": "z .object({ kinds: z.record(z.string(), z.object({ telegram: z.boolean(), email: z.boolean() })), email: z.string().max(200), quiet: z.object({ from: time, to: time }).nullable(), digest: z.object({ enabled: z.boolean(), hour: z.number().int().min(0).max(23) }), }); где time = z.string().regex(/^([01]\\d|2[0-3]):[0-5]\\d$/)"
 },
 {
  "name": "lowStockFn",
  "file": "admin/notify.functions",
  "method": "GET",
  "doc": "Порог «заканчивается на складе» для магазина (core/catalog/low-stock); модуль «Склад», настраивает владелец.",
  "hint": "Страница: /admin/settings. Модуль stock. Зовёт core/catalog/low-stock (loadThresholds, loadShowToBuyer)",
  "input": ""
 },
 {
  "name": "saveLowStockFn",
  "file": "admin/notify.functions",
  "method": "POST",
  "doc": "Порог «мало на складе» и показывать ли покупателю остаток.",
  "hint": "Страница: /admin/settings. Модуль stock, роль admin. Зовёт core/catalog/low-stock (saveShopThreshold, saveShowToBuyer)",
  "input": "z .object({ threshold: z.number().int().min(0).max(100_000), showToBuyer: z.boolean() })"
 },
 {
  "name": "checkNotifyFn",
  "file": "admin/notify.functions",
  "method": "POST",
  "doc": "«Проверить уведомления»: тестовое сообщение каждому получателю по каждому каналу, итог по каждому.",
  "hint": "Страница: /admin/settings. Роль admin. Зовёт channels/telegram/notify (adminTelegramApi); core/mail/mail.server (smtpMailer, isMailConfigured); core/push/admin-push (pushAdmins, vapidFromEnv)",
  "input": "z.object({ locale: z.enum([\"ru\", \"kk\", \"en\", \"uz\"]) })"
 },
 {
  "name": "offersFn",
  "file": "admin/offers.functions",
  "method": "GET",
  "doc": "Акции со сроком (скидка на товар или категорию).",
  "hint": "Страница: /admin/discounts «Скидки». Зовёт core/offers/offers (listOffers); core/catalog/picker (productsByIds); core/catalog/admin (listAllCategories)",
  "input": ""
 },
 {
  "name": "saveOfferFn",
  "file": "admin/offers.functions",
  "method": "POST",
  "doc": "Создать или изменить акцию со сроком.",
  "hint": "Страница: /admin/discounts «Скидки». Зовёт core/offers/admin (saveOfferForm)",
  "input": "z .object({ id: z.string().min(1).max(40).optional(), scope: z.enum([\"product\", \"category\"]), productId: z.string().uuid().optional(), categoryId: z.string().uuid().optional(), mode: z.enum([\"percent\", \"price\"]), percent: z.number().int().min(1).max(99).optional(), newPrice: z.number().positive().max(1e9).optional(), // Время магазина, как в поле datetime-local: пояс подставляет сервер. startsAt: localTime.nullable(), endsAt: localTime, limit: z.number().int().min(1).max(100000).nullable(), title: z.string().max(80).optional(), }); где localTime = z.string().regex(/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}$/)"
 },
 {
  "name": "endOfferFn",
  "file": "admin/offers.functions",
  "method": "POST",
  "doc": "Завершить акцию досрочно.",
  "hint": "Страница: /admin/discounts «Скидки». Зовёт core/offers/admin (endOfferNow)",
  "input": "z.object({ id: z.string().min(1).max(40) })"
 },
 {
  "name": "announceOfferFn",
  "file": "admin/offers.functions",
  "method": "POST",
  "doc": "Позвать покупателей на акцию рассылкой.",
  "hint": "Страница: /admin/discounts «Скидки». Зовёт core/offers/announce (announceOffer)",
  "input": "z.object({ id: z.string().min(1).max(40) })"
 },
 {
  "name": "deleteOfferFn",
  "file": "admin/offers.functions",
  "method": "POST",
  "doc": "Удалить акцию.",
  "hint": "Страница: /admin/discounts «Скидки». Зовёт core/offers/offers (updateOffers)",
  "input": "z.object({ id: z.string().min(1).max(40) })"
 },
 {
  "name": "trialOrderFn",
  "file": "admin/onboarding.functions",
  "method": "POST",
  "doc": "«Пробный заказ» (Р4): проверка оформления без заказа в базе — цена, оплата, файл, выдача, получатели уведомлений — и пробное уведомление продавцу.",
  "hint": "Страница: /admin «Обзор». Зовёт app/admin/onboarding.server (runTrialOrder)",
  "input": "z.object({ productId: z.string().uuid().nullable().default(null) }).parse(d ?? {}),"
 },
 {
  "name": "ordersFn",
  "file": "admin/orders.functions",
  "method": "GET",
  "doc": "Список заказов: фильтр по статусу, поиск q (номер заказа, имя, телефон, трек), самовывоз, неоплаченные, сборка на сегодня.",
  "hint": "Страница: /admin/orders «Заказы». Зовёт core/orders/redact (accountantSearch, redactOrders); core/fulfillment/capacity (loadSummary); core/fulfillment/pure (todayInTz)",
  "input": "z .object({ status: z.string().optional(), q: z.string().optional(), pickup: z.enum([\"today\", \"tomorrow\", \"overdue\", \"nodate\"]).optional(), unpaid: z.boolean().optional(), assembly: z.literal(\"today\").optional(), }) .parse(d ?? {}),"
 },
 {
  "name": "ordersStampFn",
  "file": "admin/orders.functions",
  "method": "GET",
  "doc": "Отпечаток заказов для живого обновления страниц (core/orders/live).",
  "hint": "Страница: /admin «Обзор». Зовёт core/orders/live (ordersStamp)",
  "input": ""
 },
 {
  "name": "orderStampFn",
  "file": "admin/orders.functions",
  "method": "GET",
  "doc": "Время последней правки одного заказа — для живой карточки.",
  "hint": "Зовёт core/orders/live (orderStamp)",
  "input": "z.object({ id: z.number().int() })"
 },
 {
  "name": "orderFn",
  "file": "admin/orders.functions",
  "method": "GET",
  "doc": "Карточка заказа по id (не по номеру у покупателя: номер → id через ordersFn {q}).",
  "hint": "Страница: /admin/orders/$id; /admin/print/$id. Зовёт core/orders/orders (getOrder); core/orders/admin (proofSignedUrl); core/orders/events (listOrderEvents)",
  "input": "z.object({ id: z.number().int() })"
 },
 {
  "name": "undeliveredFn",
  "file": "admin/orders.functions",
  "method": "GET",
  "doc": "Сообщения покупателям, которые не дошли.",
  "hint": "Страница: /admin/undelivered «Не доставлено». Зовёт core/outbox/outbox (listUndelivered)",
  "input": ""
 },
 {
  "name": "outboxActionFn",
  "file": "admin/orders.functions",
  "method": "POST",
  "doc": "Повторить отправку недошедшего сообщения или убрать его.",
  "hint": "Страница: /admin/undelivered «Не доставлено». Зовёт core/outbox/outbox (retryOutbox, dismissOutbox)",
  "input": "z.object({ id: uuid, action: z.enum([\"retry\", \"dismiss\"]) }); где uuid = z.string().uuid()"
 },
 {
  "name": "orderActionFn",
  "file": "admin/orders.functions",
  "method": "POST",
  "doc": "Действие с заказом: confirm — принять/подтвердить, reject — отклонить, next/prev — следующий/прежний шаг выдачи, remind — напомнить покупателю об оплате. Покупатель получает сообщение.",
  "hint": "Страница: /admin/orders/$id. Зовёт app/admin/admin.server (runOrderAction)",
  "input": "z .object({ id: z.number().int(), action: z.enum([\"confirm\", \"reject\", \"next\", \"prev\", \"remind\"]), })"
 },
 {
  "name": "orderTrackingFn",
  "file": "admin/orders.functions",
  "method": "POST",
  "doc": "Трек-номер или ссылка отслеживания заказа: покупатель получает сообщение.",
  "hint": "Страница: /admin/orders/$id. Зовёт app/admin/admin.server (runOrderTracking)",
  "input": "z.object({ id: z.number().int(), text: z.string().trim().min(1).max(300) })"
 },
 {
  "name": "orderNoteFn",
  "file": "admin/orders.functions",
  "method": "POST",
  "doc": "Заметка продавца к заказу (покупатель её не видит); null — убрать.",
  "hint": "Страница: /admin/orders/$id. Зовёт core/orders/admin (setOrderNote)",
  "input": "z.object({ id: z.number().int(), note: z.string().max(2000).nullable() })"
 },
 {
  "name": "manualOrderFormFn",
  "file": "admin/orders.functions",
  "method": "GET",
  "doc": "Что нужно форме ручного заказа: физические товары с вариантами и зоны.",
  "hint": "Страница: /admin/orders/new. Зовёт core/fulfillment/fulfillment (activeDeliveryZones, zoneFee); core/orders/physical-admin (manualOrderProducts, minFulfillmentDate); core/fulfillment/closed-days (closedRules)",
  "input": ""
 },
 {
  "name": "createManualOrderFn",
  "file": "admin/orders.functions",
  "method": "POST",
  "doc": "Создать заказ вручную (например, заказ по телефону): имя, контакт, товары.",
  "hint": "Страница: /admin/orders/new. Зовёт core/orders/physical-admin (createManualOrder)",
  "input": "z .object({ displayName: z.string().trim().min(1).max(120), contact: z.string().trim().max(40).nullable(), items: z .array( z.object({ productId: uuid, variantId: uuid.nullable(), quantity: z.number().int().min(1).max(99), }), ) .min(1) .max(20), fulfillmentType: z.enum([\"pickup\", \"delivery\"]), fulfillmentAt: isoDate, address: z.string().trim().max(500).nullable(), note: z.string().trim().max(500).nullable(), deliveryZoneId: uuid.nullable(), paidAmount: z.number().min(0), }); где uuid = z.string().uuid(); isoDate = z .string() .regex(/^\\d{4}-\\d{2}-\\d{2}$/) .nullable()"
 },
 {
  "name": "recordPaymentFn",
  "file": "admin/orders.functions",
  "method": "POST",
  "doc": "Отметить оплату заказа, принятую вручную: id заказа и сумма в обычных единицах валюты.",
  "hint": "Страница: /admin/orders/$id. Зовёт core/orders/physical-admin (recordManualPayment)",
  "input": "z.object({ id: z.number().int(), amount: z.number().positive() })"
 },
 {
  "name": "kaspiInvoicePaidFn",
  "file": "admin/orders.functions",
  "method": "POST",
  "doc": "«Счёт Kaspi оплачен» (core/payments/kaspi-invoice): вносит положенную сейчас сумму, заказ идёт в работу, покупателю — сообщение. Повтор ничего не вносит.",
  "hint": "Страница: /admin/orders/$id. Зовёт app/admin/kaspi-invoice.server (confirmKaspiInvoicePaid); app/admin/locale.server (adminTFor); core/money/money (formatMoney)",
  "input": "z.object({ id: z.number().int().positive() })"
 },
 {
  "name": "dispatchCourierFn",
  "file": "admin/orders.functions",
  "method": "POST",
  "doc": "Передать заказ курьеру со ссылкой на отслеживание (модуль courier).",
  "hint": "Страница: /admin/orders/$id. Модуль courier, роль manager. Зовёт app/admin/admin.server (dispatchCourier)",
  "input": "z .object({ id: z.number().int(), provider: z.enum([\"yandex\", \"indrive\", \"own\", \"other\"]), trackUrl: z.string().max(500).nullable().optional(), phone: z.string().max(40).nullable().optional(), })"
 },
 {
  "name": "sendApprovalFn",
  "file": "admin/orders.functions",
  "method": "POST",
  "doc": "Фото готового заказа покупателю на согласование (core/orders/approval).",
  "hint": "Страница: /admin/orders/$id. Зовёт app/admin/admin.server (sendApprovalPhoto)",
  "input": "z .object({ id: z.number().int(), key: z.string().min(1).max(300), note: z.string().max(500).nullable().optional(), })"
 },
 {
  "name": "refundOrderFn",
  "file": "admin/orders.functions",
  "method": "POST",
  "doc": "Возврат денег по заказу: полный или частичный (core/orders/refund), покупателю — сообщение.",
  "hint": "Страница: /admin/orders/$id. Зовёт app/admin/admin.server (refundAndNotify)",
  "input": "z .object({ id: z.number().int(), amount: z.number().positive(), reason: z.string().max(500).nullable().optional(), restock: z.boolean().optional(), notify: z.boolean().optional(), })"
 },
 {
  "name": "rejectBalanceProofFn",
  "file": "admin/orders.functions",
  "method": "POST",
  "doc": "«Отклонить чек на остаток»: покупатель снова может доплатить (core/orders/balance).",
  "hint": "Страница: /admin/orders/$id. Зовёт app/admin/balance.server (rejectBalanceProofAndNotify)",
  "input": "z.object({ id: z.number().int() })"
 },
 {
  "name": "updateFulfillmentFn",
  "file": "admin/orders.functions",
  "method": "POST",
  "doc": "Дата, адрес и заметка выдачи заказа.",
  "hint": "Страница: /admin/orders/$id. Зовёт core/orders/physical-admin (updateOrderFulfillment)",
  "input": "z .object({ id: z.number().int(), fulfillmentAt: isoDate, address: z.string().trim().max(500).nullable(), note: z.string().trim().max(500).nullable(), fulfillmentType: z.enum([\"pickup\", \"delivery\"]).nullable().optional(), deliveryZoneId: uuid.nullable().optional(), slot: z.string().max(20).nullable().optional(), }); где uuid = z.string().uuid(); isoDate = z .string() .regex(/^\\d{4}-\\d{2}-\\d{2}$/) .nullable()"
 },
 {
  "name": "pipelineFn",
  "file": "admin/pipeline.functions",
  "method": "GET",
  "doc": "Воронка продаж: сделки по стадиям.",
  "hint": "Страница: /admin/pipeline «Воронка». Модуль crm_pipeline. Зовёт core/pipeline/board (pipelineBoard); core/pipeline/team (teamLogins)",
  "input": ""
 },
 {
  "name": "leadsStampFn",
  "file": "admin/pipeline.functions",
  "method": "GET",
  "doc": "Метка заявок воронки. Колонки заказов сидят на метке заказов отдельно.",
  "hint": "Страница: /admin/pipeline «Воронка». Модуль crm_pipeline. Зовёт core/pipeline/leads (leadsStamp)",
  "input": ""
 },
 {
  "name": "createLeadFn",
  "file": "admin/pipeline.functions",
  "method": "POST",
  "doc": "Новая сделка в воронке продаж.",
  "hint": "Страница: /admin/pipeline «Воронка». Модуль crm_pipeline, роль manager. Зовёт core/pipeline/leads (createLead); core/pricing/pricing (currencyForCountry, defaultCountryCode)",
  "input": "z .object({ name: z.string().trim().max(120).default(\"\"), contact: z.string().trim().max(120).default(\"\"), amount: z.number().positive().max(1e9).nullable().default(null), note: z.string().trim().max(1000).default(\"\"), }) .refine((v) => v.name || v.contact)"
 },
 {
  "name": "updateLeadFn",
  "file": "admin/pipeline.functions",
  "method": "POST",
  "doc": "Изменить сделку: стадия, заметка.",
  "hint": "Страница: /admin/pipeline «Воронка». Модуль crm_pipeline, роль manager. Зовёт core/pipeline/team (teamLogins); core/pipeline/leads (updateLead)",
  "input": "z .object({ id: z.string().min(1).max(80), stage: z.enum(PIPELINE_STAGES).optional(), note: z.string().trim().max(1000).nullable().optional(), owner: z.string().trim().max(64).nullable().optional(), })"
 },
 {
  "name": "myPlanFn",
  "file": "admin/plan.functions",
  "method": "GET",
  "doc": "Тариф магазина и подключённые модули.",
  "hint": "Страница: /admin/modules «Модули». Зовёт core/plans/registry (parsePlan, nicheForVertical, MONTHLY_PRICE, CONNECTION_PRICE, PLAN_TIERS, tierLimits, proChannelOf, hasProChannelChoice); core/plans/plans (availableAddons); core/plans/tenant (planUsage, USAGE_KEYS)",
  "input": ""
 },
 {
  "name": "billingHistoryFn",
  "file": "admin/plan.functions",
  "method": "GET",
  "doc": "«История оплат» в «Ваш план»: платежи или счета подписки, постранично. Видит и бухгалтер, менеджер — нет.",
  "hint": "Страница: /admin/billing «История оплат подписки». Зовёт app/admin/billing-history.server (billingHistory)",
  "input": "z .object({ kind: z.enum([\"payments\", \"invoices\"]), page: z.number().int().min(0).max(10_000) })"
 },
 {
  "name": "commissionPageFn",
  "file": "admin/plan.functions",
  "method": "GET",
  "doc": "Страница «Комиссия»: продажи витрины и маркета за этот и прошлый месяц, порог, сумма комиссии и подсказка о тарифе. Только владелец. Месяцы — по поясу магазина; пока общий выключатель платформы выключен, суммы комиссии нули, а подсказки нет.",
  "hint": "Страница: /admin/commission «Комиссия платформы». Зовёт app/admin/commission.server (commissionPage)",
  "input": ""
 },
 {
  "name": "requestPlanFn",
  "file": "admin/plan.functions",
  "method": "POST",
  "doc": "Заявка на смену тарифа или дополнение.",
  "hint": "Страница: /admin/modules «Модули»",
  "input": "z .object({ key: z.enum([ \"plan:basic\", \"plan:pro\", \"plan:pro:whatsapp\", \"plan:business\", \"addon:whatsapp\", \"addon:instagram\", \"addon:vip\", \"channel:instagram\", \"channel:whatsapp\", ]), })"
 },
 {
  "name": "payPlanFn",
  "file": "admin/plan.functions",
  "method": "POST",
  "doc": "«Оплатить»: счёт на сумму плана со ссылкой и QR Kaspi Pay (или реквизитами).",
  "hint": "Страница: /admin/modules «Модули». Зовёт app/operator/plans.server (ownerPayInvoice); core/billing/pay/kaspi-link (qrSvg)",
  "input": "z .object({ period: z.enum(BILLING_PERIODS).optional() }) .optional()"
 },
 {
  "name": "postsFn",
  "file": "admin/posts.functions",
  "method": "GET",
  "doc": "Посты, Reels и сторис магазина в Instagram: опубликованные и запланированные.",
  "hint": "Страница: /admin/posts «Пост, Reels или сторис в Instagram магазина — сразу или по расписанию. Публикует Zernio, тот же, что отвечает в Direct.». Зовёт channels/zernio/api.server (zernioConfigured); channels/zernio/automations.server (instagramAccounts); channels/zernio/posts.server (listOwnPosts)",
  "input": ""
 },
 {
  "name": "publishPostFn",
  "file": "admin/posts.functions",
  "method": "POST",
  "doc": "Опубликовать пост, Reels или сторис в Instagram сразу или по расписанию.",
  "hint": "Страница: /admin/posts «Пост, Reels или сторис в Instagram магазина — сразу или по расписанию. Публикует Zernio, тот же, что отвечает в Direct.». Зовёт channels/zernio/posts.server (publishPost)",
  "input": "z .object({ kind: z.enum([\"feed\", \"reel\", \"story\"]), accountIds: z.array(z.string().min(1).max(100)).min(1).max(10), text: z.string().max(2200).default(\"\"), media: z.array(z.string().min(1).max(300)).min(1).max(10), scheduledFor: z.string().datetime().nullable().optional(), })"
 },
 {
  "name": "cancelPostFn",
  "file": "admin/posts.functions",
  "method": "POST",
  "doc": "Отменить запланированный пост Instagram.",
  "hint": "Страница: /admin/posts «Пост, Reels или сторис в Instagram магазина — сразу или по расписанию. Публикует Zernio, тот же, что отвечает в Direct.». Зовёт channels/zernio/posts.server (cancelScheduledPost)",
  "input": "z.object({ postId: z.string().min(1).max(100) })"
 },
 {
  "name": "igImportCandidatesFn",
  "file": "admin/posts.functions",
  "method": "GET",
  "doc": "Импорт товаров из постов Instagram: посты с черновиком по подписи (app/admin/ig-import).",
  "hint": "Страница: /admin/ig-import «Товары из постов Instagram». Зовёт channels/zernio/api.server (zernioConfigured); app/admin/ig-import.server (igImportCandidates); core/catalog/admin (listAllCategories)",
  "input": ""
 },
 {
  "name": "igImportFn",
  "file": "admin/posts.functions",
  "method": "POST",
  "doc": "Создать товары из постов Instagram.",
  "hint": "Страница: /admin/ig-import «Товары из постов Instagram». Зовёт app/admin/ig-import.server (igImportPosts)",
  "input": "z .object({ kind: z.enum([\"digital\", \"physical\"]), categoryId: z.string().uuid().nullable(), items: z .array( z.object({ postId: z.string().min(1).max(100), name: z.string().max(200), price: z.number().min(0).max(1e9), description: z.string().max(5000), keywords: z.string().max(500), }), ) .min(1) .max(60), })"
 },
 {
  "name": "pricelistFn",
  "file": "admin/pricelist.functions",
  "method": "GET",
  "doc": "Прайс ИИ-консультанта (1С) и его настройки.",
  "hint": "Страница: /admin/consultant; /admin/knowledge «База знаний»; /admin/pricelist «Прайс». Зовёт app/admin/pricelist.server (pricelistOverview)",
  "input": ""
 },
 {
  "name": "importPricelistFn",
  "file": "admin/pricelist.functions",
  "method": "POST",
  "doc": "Выгрузка 1С: CSV текстом или Excel (.xlsx) в base64; `confirm` — продавец видел скачок цен.",
  "hint": "",
  "input": "z .object({ csv: z.string().min(1).max(4_000_000).optional(), xlsx: z.string().min(1).max(8_000_000).optional(), fileName: z.string().max(200), confirm: z.boolean().optional(), }) .refine((v) => Boolean(v.csv) !== Boolean(v.xlsx))"
 },
 {
  "name": "importPricelistDriveFn",
  "file": "admin/pricelist.functions",
  "method": "POST",
  "doc": "Разовая загрузка прайса по ссылке Google Drive на файл.",
  "hint": "Зовёт app/admin/pricelist.server (importPricelistDrive)",
  "input": "z.object({ url: z.string().trim().min(8).max(500), confirm: z.boolean().optional() })"
 },
 {
  "name": "savePricelistSettingsFn",
  "file": "admin/pricelist.functions",
  "method": "POST",
  "doc": "Настройки прайса консультанта: синонимы, адрес магазина.",
  "hint": "Страница: /admin/consultant. Зовёт app/admin/pricelist.server (savePricelistSettings)",
  "input": "z .object({ synonyms: z.string().max(20_000), shopUrl: z.string().max(300), store: z.object({ address: z.string().max(300), phone: z.string().max(100), hours: z.string().max(200), }), followUp: z.boolean().optional(), qualityDigest: z.boolean().optional(), taskReminders: z.boolean().optional(), virtualIntro: z.boolean().optional(), hours: z .object({ open: z.number().int().min(0).max(24), close: z.number().int().min(0).max(24) }) .optional(), })"
 },
 {
  "name": "setPricelistRateFn",
  "file": "admin/pricelist.functions",
  "method": "POST",
  "doc": "Курс пересчёта цен прайса вручную.",
  "hint": "Зовёт app/admin/pricelist.server (setManualRate)",
  "input": "z.object({ rate: z.number() })"
 },
 {
  "name": "refreshPricelistRateFn",
  "file": "admin/pricelist.functions",
  "method": "POST",
  "doc": "Обновить курс пересчёта цен прайса.",
  "hint": "Зовёт app/admin/pricelist.server (refreshPricelistRate)",
  "input": ""
 },
 {
  "name": "addProductMediaFn",
  "file": "admin/pricelist.functions",
  "method": "POST",
  "doc": "Фото или видео к позиции прайса.",
  "hint": "Зовёт app/admin/pricelist.server (addProductMedia)",
  "input": "z .object({ key: z.string().min(1).max(200), match: z.string().max(200), color: z.string().max(60).optional(), name: z.string().max(200).optional(), })"
 },
 {
  "name": "deleteProductMediaFn",
  "file": "admin/pricelist.functions",
  "method": "POST",
  "doc": "Убрать фото или видео позиции прайса.",
  "hint": "Зовёт app/admin/pricelist.server (deleteProductMedia)",
  "input": "z.object({ id: z.string().min(1).max(100) })"
 },
 {
  "name": "savePricelistArticlesFn",
  "file": "admin/pricelist.functions",
  "method": "POST",
  "doc": "Сохранить статьи базы знаний консультанта списком.",
  "hint": "Зовёт app/admin/pricelist.server (savePricelistArticles)",
  "input": "z .object({ articles: z .array( z.object({ id: z.string().max(100).optional(), title: z.string().max(300), tags: z.array(z.string().max(60)).max(30).optional(), content: z.string().max(40_000), }), ) .max(200), })"
 },
 {
  "name": "savePricelistArticleFn",
  "file": "admin/pricelist.functions",
  "method": "POST",
  "doc": "Создать или изменить статью базы знаний консультанта.",
  "hint": "Страница: /admin/knowledge «База знаний». Зовёт app/admin/pricelist.server (savePricelistArticle)",
  "input": "z .object({ id: z.string().max(100).optional(), title: z.string().max(300), tags: z.array(z.string().max(60)).max(30).optional(), content: z.string().max(40_000), })"
 },
 {
  "name": "deletePricelistArticleFn",
  "file": "admin/pricelist.functions",
  "method": "POST",
  "doc": "Удалить статью базы знаний.",
  "hint": "Страница: /admin/knowledge «База знаний». Зовёт app/admin/pricelist.server (deletePricelistArticle)",
  "input": "z.object({ id: z.string().min(1).max(100) })"
 },
 {
  "name": "previewKnowledgeImportFn",
  "file": "admin/pricelist.functions",
  "method": "POST",
  "doc": "Предпросмотр загрузки в базу знаний: PDF, Word (.docx), .txt/.md (base64) или вставленный текст. Ничего не пишет — только статьи для показа.",
  "hint": "Зовёт app/admin/pricelist.server (previewKnowledgeImport)",
  "input": "z .union([ z.object({ text: z.string().min(1).max(400_000) }), // Потолок на строку base64 с запасом; настоящий предел — по байтам на сервере. z.object({ fileName: z.string().min(1).max(200), base64: z.string().min(1).max(6_000_000), }), ])"
 },
 {
  "name": "addKnowledgeArticlesFn",
  "file": "admin/pricelist.functions",
  "method": "POST",
  "doc": "Добавить статьи из предпросмотра к базе знаний (прежние остаются).",
  "hint": "Зовёт app/admin/pricelist.server (addKnowledgeArticles)",
  "input": "z.object({ articles: z.array(importedArticle).min(1).max(200) }); где importedArticle = z.object({ title: z.string().max(300), tags: z.array(z.string().max(60)).max(30), content: z.string().max(40_000), })"
 },
 {
  "name": "previewPricelistSheetFn",
  "file": "admin/pricelist.functions",
  "method": "POST",
  "doc": "Предпросмотр прайса из Google Таблицы: разница с текущим. Ничего не пишет.",
  "hint": "Зовёт app/admin/pricelist.server (previewPricelistSheetFor)",
  "input": "z.object({ url: z.string().min(1).max(500) })"
 },
 {
  "name": "importPricelistSheetFn",
  "file": "admin/pricelist.functions",
  "method": "POST",
  "doc": "Загрузить прайс из таблицы (после предпросмотра) и обновлять его автоматически.",
  "hint": "Зовёт app/admin/pricelist.server (importPricelistSheetFor)",
  "input": "z.object({ url: z.string().min(1).max(500), fingerprint: z.string().min(1).max(60) })"
 },
 {
  "name": "disconnectPricelistSheetFn",
  "file": "admin/pricelist.functions",
  "method": "POST",
  "doc": "Отключить таблицу: прайс остаётся, автообновление прекращается.",
  "hint": "Зовёт app/admin/pricelist.server (disconnectPricelistSheetFor)",
  "input": ""
 },
 {
  "name": "savePricelistPersonaFn",
  "file": "admin/pricelist.functions",
  "method": "POST",
  "doc": "Образ консультанта: бренд, о магазине, тон.",
  "hint": "Страница: /admin/consultant. Зовёт app/admin/pricelist.server (savePricelistPersona)",
  "input": "z .object({ persona: z .object({ brand: z.string().max(200), about: z.string().max(2000), tone: z.string().max(2000), specialities: z.string().max(10_000), }) .nullable(), })"
 },
 {
  "name": "consultantTasksFn",
  "file": "admin/pricelist.functions",
  "method": "GET",
  "doc": "Задачи от ИИ-консультанта продавцу (перезвонить, уточнить).",
  "hint": "Страница: /admin «Обзор»; /admin/chat; /admin/tasks «Задачи». Зовёт app/admin/pricelist.server (consultantTasks)",
  "input": ""
 },
 {
  "name": "markConsultantTaskFn",
  "file": "admin/pricelist.functions",
  "method": "POST",
  "doc": "Отметить задачу консультанта сделанной или вернуть.",
  "hint": "Страница: /admin «Обзор»; /admin/tasks «Задачи». Зовёт app/admin/pricelist.server (markConsultantTask)",
  "input": "z.object({ id: z.string().min(1).max(100), done: z.boolean() })"
 },
 {
  "name": "closeStaleTasksFn",
  "file": "admin/pricelist.functions",
  "method": "POST",
  "doc": "Закрыть давние задачи консультанта (открыты больше трёх суток).",
  "hint": "Страница: /admin/tasks «Задачи». Зовёт app/admin/pricelist.server (closeStaleConsultantTasks)",
  "input": ""
 },
 {
  "name": "setTaskRemindersFn",
  "file": "admin/pricelist.functions",
  "method": "POST",
  "doc": "Включить или выключить напоминания в Telegram о неразобранных задачах консультанта.",
  "hint": "Страница: /admin «Обзор»; /admin/tasks «Задачи». Зовёт app/admin/pricelist.server (setTaskReminders)",
  "input": "z.object({ on: z.boolean() })"
 },
 {
  "name": "clearConsultantTasksFn",
  "file": "admin/pricelist.functions",
  "method": "POST",
  "doc": "Убрать сделанные или все задачи консультанта.",
  "hint": "Страница: /admin/tasks «Задачи». Зовёт app/admin/pricelist.server (clearConsultantTasks)",
  "input": "z.object({ which: z.enum([\"done\", \"all\"]) })"
 },
 {
  "name": "productsFn",
  "file": "admin/products.functions",
  "method": "GET",
  "doc": "Список товаров магазина: поиск q по названию и ключевым словам, категория, скрытые, сортировка; страницы по offset.",
  "hint": "Страница: /admin/products. Зовёт core/settings/payment-methods (listPaymentMethods); core/stock/forecast (forecastFor); core/catalog/topics.server (listShopTopics)",
  "input": "z .object({ q: z.string().optional(), categoryId: uuid.nullable().optional(), onlyInactive: z.boolean().optional(), sort: productSort, lang: productLang, noTopic: z.boolean().optional(), type: z.enum([\"goods\", \"courses\"]).optional(), offset: z.number().int().min(0).max(1_000_000).optional(), }) .parse(d ?? {}),; где uuid = z.string().uuid(); productSort = z.enum([\"catalog\", \"new\", \"old\", \"name\", \"price\"]).optional(); productLang = z .object({ lang: z.enum([\"ru\", \"kk\", \"en\", \"uz\"]), has: z.boolean() }) .nullable() .optional()"
 },
 {
  "name": "productPickerFn",
  "file": "admin/products.functions",
  "method": "GET",
  "doc": "Выбор товара в формах админки: поиск по названию (core/catalog/picker). Названия товаров видит любой сотрудник — как и сам список товаров.",
  "hint": "Страница: /admin/collections «Подборки товаров»; /admin/warehouse/receipts «Приход товара»; /admin/warehouse/writeoffs «Списание товара». Зовёт core/catalog/picker (searchProducts)",
  "input": "z .object({ q: z.string().max(100).default(\"\"), exclude: z.array(uuid).max(50).default([]), }) .parse(d ?? {}),; где uuid = z.string().uuid()"
 },
 {
  "name": "productFn",
  "file": "admin/products.functions",
  "method": "GET",
  "doc": "Карточка товара целиком по id (цены, остаток, картинки, файлы, варианты).",
  "hint": "Страница: /admin/products_/$id. Зовёт core/settings/payment-methods (listPaymentMethods); core/catalog/topics.server (listShopTopics); core/catalog/low-stock (loadThresholds)",
  "input": "z.object({ id: uuid.nullable() }); где uuid = z.string().uuid()"
 },
 {
  "name": "stockHistoryFn",
  "file": "admin/products.functions",
  "method": "GET",
  "doc": "История остатка товара за 30 дней, страницами (блок в карточке товара).",
  "hint": "Страница: /admin/products_/$id. Зовёт core/catalog/stock-history (listStockHistory)",
  "input": "z.object({ productId: uuid, page: z.number().int().min(0).max(1000).default(0) }); где uuid = z.string().uuid()"
 },
 {
  "name": "productPreviewFn",
  "file": "admin/products.functions",
  "method": "GET",
  "doc": "Пример цифрового товара: до 5 картинок (core/catalog/preview).",
  "hint": "Страница: /admin/products_/$id. Зовёт core/catalog/preview (loadPreview)",
  "input": "z.object({ id: uuid }); где uuid = z.string().uuid()"
 },
 {
  "name": "saveProductPreviewFn",
  "file": "admin/products.functions",
  "method": "POST",
  "doc": "Образцы товара для покупателя до покупки (до 5 загруженных файлов).",
  "hint": "Страница: /admin/products_/$id. Зовёт core/catalog/preview (savePreview)",
  "input": "z.object({ id: uuid, keys: z.array(z.string().min(1).max(300)).max(5) }); где uuid = z.string().uuid()"
 },
 {
  "name": "productSubscriptionFn",
  "file": "admin/products.functions",
  "method": "GET",
  "doc": "Товар-подписка: период продления в днях (модуль subscriptions); null — не подписка.",
  "hint": "Страница: /admin/products_/$id. Зовёт core/catalog/subscription (loadSubscriptionDays)",
  "input": "z.object({ id: uuid }); где uuid = z.string().uuid()"
 },
 {
  "name": "saveProductSubscriptionFn",
  "file": "admin/products.functions",
  "method": "POST",
  "doc": "Подписка на товар: напоминать о продлении через N дней (null — выключить).",
  "hint": "Страница: /admin/products_/$id. Модуль subscriptions, роль manager. Зовёт core/catalog/subscription (saveSubscriptionDays)",
  "input": "z.object({ id: uuid, days: z.number().int().min(7).max(365).nullable() }); где uuid = z.string().uuid()"
 },
 {
  "name": "saveProductFn",
  "file": "admin/products.functions",
  "method": "POST",
  "doc": "Карточка товара целиком (создать с id: null или переписать всю). Для правки цены, остатка, названия — editProductFn.",
  "hint": "Страница: /admin/products_/$id; /admin/products_/new-course «Новый курс». Зовёт core/notify/budget (requestBudget); core/catalog/ntin-pure (normalizeNtin); core/catalog/topics (joinKeywords)",
  "input": "z.object({ id: uuid.nullable(), product: productInput }); где uuid = z.string().uuid(); productInput = z.object({ name: z.string().min(1).max(200), description: z.string().max(4000).default(\"\"), keywords: z.string().max(1000).default(\"\"), /** Темы для «Похожих» (core/catalog/topics); не передали — ключевые слова пишутся как есть. */ topics: z.array(z.string().max(200)).max(20).optional(), price: z.number().min(0), currency: z.string().length(3), countryPrices: z.record(z.string(), z.number().positive()).default({}), categoryIds: z.array(uuid).default([]), isActive: z.boolean().default(true), sortOrder: z.number().int().default(0), fulfillmentKind: z.enum([\"digital\", \"physical\"]), stockQuantity: z.number().int().min(0).nullable().default(null), leadTimeDays: z.number().int().min(0).nullable().default(null), images: z.array(z.string().min(1)).max(20).default([]), materials: z .array( z.object({ language: z.enum([\"ru\", \"kk\", \"en\", \"uz\"]), filePath: z.string().min(1), fileName: z.string().nullable(), /** Вариант, которому достаётся файл (название); null — для всех (core/catalog/material-meta). */ variant: z.string().max(80).nullable().default(null), /** Короткое описание файла — подпись при выдаче. */ note: z.string().max(120).nullable().default(null), }), ) .max(50) .default([]), variants: z .array( z.object({ name: z.string().min(1).max(80), price: z.number().min(0), filePath: z.string().nullable().optional(), fileName: z.string().nullable().optional(), }), ) .max(30) .default(…"
 },
 {
  "name": "deleteProductFn",
  "file": "admin/products.functions",
  "method": "POST",
  "doc": "Удалить товар.",
  "hint": "Страница: /admin/products_/$id. Зовёт core/catalog/admin (deleteProduct)",
  "input": "z.object({ id: uuid }); где uuid = z.string().uuid()"
 },
 {
  "name": "setProductActiveFn",
  "file": "admin/products.functions",
  "method": "POST",
  "doc": "Показать или скрыть товар у покупателей.",
  "hint": "Страница: /admin/products. Зовёт core/catalog/admin (setProductActive)",
  "input": "z.object({ id: uuid, active: z.boolean() }); где uuid = z.string().uuid()"
 },
 {
  "name": "editProductFn",
  "file": "admin/products.functions",
  "method": "POST",
  "doc": "Правка товара по частям: цена, валюта, цены по странам, название, описание, показ на витрине, остаток, срок изготовления. Меняются только переданные поля, остальное не трогается (в отличие от saveProductFn, где карточка целиком). Цена — в обычных единицах валюты товара (700 = 700 ₸). Для помощника: «поставь цену 700 на товар 001» = productsFn {q} → editProductFn.",
  "hint": "Зовёт core/catalog/admin (editProduct); core/catalog/stock-history (recordStockChange)",
  "input": "z .object({ id: uuid, changes: z .object({ name: z.string().trim().min(1).max(200), description: z.string().max(4000), price: z.number().min(0), currency: z.string().length(3), countryPrices: z.record(z.string(), z.number().positive()), isActive: z.boolean(), stockQuantity: z.number().int().min(0).nullable(), leadTimeDays: z.number().int().min(0).nullable(), }) .partial() .strict(), }); где uuid = z.string().uuid()"
 },
 {
  "name": "productIdsFn",
  "file": "admin/products.functions",
  "method": "GET",
  "doc": "id товаров по фильтру (поиск, категория, скрытые) — для массовых действий.",
  "hint": "Страница: /admin/products. Зовёт core/catalog/admin (listProductIdsForAdmin)",
  "input": "z .object({ q: z.string().optional(), categoryId: uuid.nullable().optional(), onlyInactive: z.boolean().optional(), sort: productSort, lang: productLang, noTopic: z.boolean().optional(), type: z.enum([\"goods\", \"courses\"]).optional(), }) .parse(d ?? {}),; где uuid = z.string().uuid(); productSort = z.enum([\"catalog\", \"new\", \"old\", \"name\", \"price\"]).optional(); productLang = z .object({ lang: z.enum([\"ru\", \"kk\", \"en\", \"uz\"]), has: z.boolean() }) .nullable() .optional()"
 },
 {
  "name": "bulkProductsFn",
  "file": "admin/products.functions",
  "method": "POST",
  "doc": "Массовые действия над выбранными товарами списка (core/catalog/bulk).",
  "hint": "Страница: /admin/products. Зовёт core/notify/budget (requestBudget); core/catalog/bulk (bulkUpdateProducts)",
  "input": "z .object({ ids: z.array(uuid).min(1).max(500), action: z.discriminatedUnion(\"kind\", [ z.object({ kind: z.literal(\"active\"), active: z.boolean() }), z.object({ kind: z.literal(\"category\"), categoryId: uuid.nullable(), mode: z.enum([\"add\", \"set\"]), }), z.object({ kind: z.literal(\"price\"), percent: z.number().min(-90).max(500) }), z.object({ kind: z.literal(\"stock\"), mode: z.enum([\"set\", \"add\"]), amount: z.number().int().min(0).max(1_000_000), }), z.object({ kind: z.literal(\"topic\"), topic: z.string().max(200), mode: z.enum([\"add\", \"remove\"]), }), ]), }); где uuid = z.string().uuid()"
 },
 {
  "name": "copyProductFn",
  "file": "admin/products.functions",
  "method": "POST",
  "doc": "Копия товара (core/catalog/copy): скрытая, без продаж и отзывов; суффикс названия — на языке продавца.",
  "hint": "Страница: /admin/products_/$id. Зовёт core/catalog/copy (copyProduct)",
  "input": "z.object({ id: uuid, suffix: z.string().max(30).default(\"\") }); где uuid = z.string().uuid()"
 },
 {
  "name": "promoCodesFn",
  "file": "admin/promos.functions",
  "method": "GET",
  "doc": "Промокоды магазина.",
  "hint": "Страница: /admin/discounts «Скидки». Зовёт core/discounts/lists (listPromoCodes); core/discounts/promo-once (promoOnceIds)",
  "input": ""
 },
 {
  "name": "savePromoCodeFn",
  "file": "admin/promos.functions",
  "method": "POST",
  "doc": "Создать (id: null) или изменить промокод: код, скидка в процентах или суммой, лимит, срок, активен ли.",
  "hint": "Страница: /admin/discounts «Скидки». Модуль coupons, роль manager. Зовёт core/discounts/pure (normalizeCode); core/discounts/promo-once (setPromoOnce)",
  "input": "z .object({ id: uuid.nullable(), code: z.string().min(2).max(40), discountType: z.enum([\"percent\", \"fixed\"]), discountValue: z.number().positive(), maxUses: z.number().int().positive().nullable(), validUntil: z.string().nullable(), isActive: z.boolean(), oncePerBuyer: z.boolean().optional(), }); где uuid = z.string().uuid()"
 },
 {
  "name": "deletePromoCodeFn",
  "file": "admin/promos.functions",
  "method": "POST",
  "doc": "Удалить промокод.",
  "hint": "Страница: /admin/discounts «Скидки». Зовёт core/discounts/promo-once (setPromoOnce)",
  "input": "z.object({ id: uuid }); где uuid = z.string().uuid()"
 },
 {
  "name": "giftCertificatesFn",
  "file": "admin/promos.functions",
  "method": "GET",
  "doc": "Подарочные сертификаты: выпущенные и их остаток.",
  "hint": "Страница: /admin/discounts «Скидки». Зовёт core/discounts/lists (listGiftCertificates)",
  "input": ""
 },
 {
  "name": "createGiftCertificateFn",
  "file": "admin/promos.functions",
  "method": "POST",
  "doc": "Выпустить подарочный сертификат на сумму.",
  "hint": "Страница: /admin/discounts «Скидки». Модуль gift_certificates, роль manager. Зовёт core/discounts/pure (generateGiftCode, normalizeCode)",
  "input": "z .object({ amount: z.number().positive(), currency: z.string().length(3), note: z.string().max(200).optional(), code: z.string().max(40).optional(), })"
 },
 {
  "name": "giftSaleFn",
  "file": "admin/promos.functions",
  "method": "GET",
  "doc": "Продажа сертификатов на витрине сайта: включена ли, номиналы и валюта (bots.settings.gift_sale).",
  "hint": "Страница: /admin/discounts «Скидки». Зовёт core/discounts/gift-sale (giftSaleSettings)",
  "input": ""
 },
 {
  "name": "saveGiftSaleFn",
  "file": "admin/promos.functions",
  "method": "POST",
  "doc": "Продажа сертификатов в боте: номиналы, валюта, включена ли.",
  "hint": "Страница: /admin/discounts «Скидки». Модуль gift_certificates, роль manager. Зовёт core/discounts/gift-sale (normalizeGiftAmounts); core/tenant/resolve.server (patchTenantSettings)",
  "input": "z .object({ enabled: z.boolean(), amounts: z.array(z.number().int().positive().max(10_000_000)).max(6), currency: z.string().regex(/^[A-Za-z]{3}$/), })"
 },
 {
  "name": "cancelGiftCertificateFn",
  "file": "admin/promos.functions",
  "method": "POST",
  "doc": "Аннулировать сертификат.",
  "hint": "Страница: /admin/discounts «Скидки»",
  "input": "z.object({ id: uuid }); где uuid = z.string().uuid()"
 },
 {
  "name": "pushConfigFn",
  "file": "admin/push.functions",
  "method": "GET",
  "doc": "Служебная: настройка push-уведомлений браузера. Помощнику не нужна.",
  "hint": "Страница: /admin/settings. Зовёт core/push/admin-push (vapidFromEnv)",
  "input": ""
 },
 {
  "name": "savePushFn",
  "file": "admin/push.functions",
  "method": "POST",
  "doc": "Служебная: подписать браузер на push. Помощнику не нужна.",
  "hint": "Страница: /admin/settings. Зовёт core/push/admin-push (saveAdminPush)",
  "input": "sub; где sub = z.object({ endpoint: z.string().url().max(1000), p256dh: z.string().min(40).max(200), auth: z.string().min(10).max(100), })"
 },
 {
  "name": "removePushFn",
  "file": "admin/push.functions",
  "method": "POST",
  "doc": "Служебная: отписать браузер от push. Помощнику не нужна.",
  "hint": "Страница: /admin/settings. Зовёт core/push/admin-push (removeAdminPush)",
  "input": "z.object({ endpoint: z.string().max(1000) })"
 },
 {
  "name": "quizFn",
  "file": "admin/quiz.functions",
  "method": "GET",
  "doc": "Квиз-подбор товара в боте.",
  "hint": "Страница: /admin/quiz «Квиз-подбор». Зовёт core/quiz/quiz (loadQuiz)",
  "input": ""
 },
 {
  "name": "saveQuizFn",
  "file": "admin/quiz.functions",
  "method": "POST",
  "doc": "Настроить квиз-подбор: вопросы и ответы.",
  "hint": "Страница: /admin/quiz «Квиз-подбор». Зовёт core/quiz/quiz (parseQuiz, saveQuiz)",
  "input": "quizInput; где quizInput = z.object({ intro: z.string().max(500), questions: z .array( z.object({ text: z.string().min(1).max(300), options: z .array( z.object({ label: z.string().min(1).max(40), tags: z.array(z.string().max(40)).max(10), }), ) .min(2) .max(6), }), ) .max(5), })"
 },
 {
  "name": "previewQuizFn",
  "file": "admin/quiz.functions",
  "method": "POST",
  "doc": "Что покупатель увидит при выбранных вариантах — проверить теги до запуска.",
  "hint": "Страница: /admin/quiz «Квиз-подбор». Зовёт core/quiz/quiz (quizResult)",
  "input": "z.object({ tags: z.array(z.string().max(40)).max(60) })"
 },
 {
  "name": "reportKindsFn",
  "file": "admin/reports.functions",
  "method": "GET",
  "doc": "Какие отчёты доступны этому входу (по модулям и роли).",
  "hint": "Страница: /admin/reports «Центр отчётов». Зовёт core/reports/center (availableReports)",
  "input": ""
 },
 {
  "name": "centerReportFn",
  "file": "admin/reports.functions",
  "method": "GET",
  "doc": "Отчёт за период с сравнением с прошлым таким же. Только чтение.",
  "hint": "Страница: /admin/reports «Центр отчётов». Зовёт core/reports/center (availableReports, centerReport); core/i18n/user-error (UserError)",
  "input": "input; где input = z.object({ kind: z.enum(REPORT_KINDS), days: z.union([ z.literal(REPORT_PERIODS[0]), z.literal(REPORT_PERIODS[1]), z.literal(REPORT_PERIODS[2]), ]), })"
 },
 {
  "name": "reviewsFn",
  "file": "admin/reviews.functions",
  "method": "GET",
  "doc": "Отзывы покупателей с фильтром (оценка, с комментарием, без ответа).",
  "hint": "Страница: /admin/reviews «Отзывы». Модуль review_request. Зовёт core/reviews/admin (listReviewsForAdmin); core/reviews/ask (reviewAskDays)",
  "input": "z .object({ rating: z.number().int().min(1).max(5).optional(), withComment: z.boolean().optional(), noReply: z.boolean().optional(), pending: z.boolean().optional(), productId: z.string().min(1).max(64).optional(), page: z.number().int().min(1).max(10_000).optional(), }) .parse(d ?? {}),"
 },
 {
  "name": "reviewsStampFn",
  "file": "admin/reviews.functions",
  "method": "GET",
  "doc": "Метка отзывов: новый отзыв с витрины и правка двигают `updated_at`. Список не читается.",
  "hint": "Страница: /admin/reviews «Отзывы». Модуль review_request. Зовёт core/reviews/admin (reviewsStamp)",
  "input": ""
 },
 {
  "name": "setReviewAskDaysFn",
  "file": "admin/reviews.functions",
  "method": "POST",
  "doc": "Через сколько дней после выдачи просить оценку (core/reviews/ask).",
  "hint": "Страница: /admin/reviews «Отзывы». Модуль review_request, роль manager. Зовёт core/tenant/resolve.server (patchTenantSettings); core/reviews/admin (getReviewForAdmin)",
  "input": "z.object({ days: z.number().int().min(1).max(30) })"
 },
 {
  "name": "assistReviewReplyFn",
  "file": "admin/reviews.functions",
  "method": "POST",
  "doc": "Черновик ответа на отзыв от ИИ (не отправляет).",
  "hint": "Страница: /admin/reviews «Отзывы». Зовёт core/assistant/assistant.server (assistText)",
  "input": "z.object({ id: z.string().uuid(), lang }); где lang = z.enum([\"ru\", \"kk\", \"en\", \"uz\"]).optional()"
 },
 {
  "name": "replyToReviewFn",
  "file": "admin/reviews.functions",
  "method": "POST",
  "doc": "Ответить на отзыв покупателю.",
  "hint": "Страница: /admin/reviews «Отзывы». Зовёт app/admin/reviews.server (sendReviewReply); core/reviews/photos.server (markReviewReplied)",
  "input": "z .object({ id: z.string().uuid(), text: z.string().trim().min(1).max(1000), // Куда ответ: покупателю личным сообщением и/или публично на витрине. notify: z.boolean().default(true), publish: z.boolean().default(false), }) .refine((v) => v.notify || v.publish)"
 },
 {
  "name": "clearPublicReplyFn",
  "file": "admin/reviews.functions",
  "method": "POST",
  "doc": "«Убрать ответ с витрины»: личное сообщение покупателю не отзывается.",
  "hint": "Страница: /admin/reviews «Отзывы». Зовёт core/reviews/photos.server (clearPublicReply)",
  "input": "z.object({ id: z.string().uuid() })"
 },
 {
  "name": "setReviewStatusFn",
  "file": "admin/reviews.functions",
  "method": "POST",
  "doc": "Решение для витрины: показать отзыв покупателям или скрыть.",
  "hint": "Страница: /admin/reviews «Отзывы». Зовёт core/reviews/photos.server (setReviewStatus)",
  "input": "z.object({ id: z.string().uuid(), status: z.enum([\"approved\", \"hidden\"]) })"
 },
 {
  "name": "approveLegacyReviewsFn",
  "file": "admin/reviews.functions",
  "method": "POST",
  "doc": "«Одобрить все старые»: отзывы, оставленные до одобрения продавцом, — на витрину.",
  "hint": "Страница: /admin/reviews «Отзывы». Модуль review_request, роль manager. Зовёт core/reviews/photos.server (approveLegacyReviews)",
  "input": ""
 },
 {
  "name": "analyticsFn",
  "file": "admin/sales-analytics.functions",
  "method": "GET",
  "doc": "Аналитика продаж за 7, 30 или 90 дней: выручка, заказы, товары, источники.",
  "hint": "Страница: /admin/analytics «Аналитика». Зовёт core/analytics/role-view (accountantView); core/storefront/share-links (shopLinks); core/analytics/analytics (analytics)",
  "input": "z.object({ days: z.union([z.literal(7), z.literal(30), z.literal(90)]) })"
 },
 {
  "name": "groupAnalyticsFn",
  "file": "admin/sales-analytics.functions",
  "method": "GET",
  "doc": "Общая аналитика магазинов группы («Несколько ботов»): только владельцу, null — магазин один. Каждый магазин читается под своим ключом, складывает сервер.",
  "hint": "Страница: /admin/analytics «Аналитика». Зовёт app/admin/group-analytics.server (groupAnalytics)",
  "input": "z.object({ days: z.union([z.literal(7), z.literal(30), z.literal(90)]) })"
 },
 {
  "name": "customerSegmentsFn",
  "file": "admin/segments.functions",
  "method": "GET",
  "doc": "Готовые и сохранённые сегменты; кто покупал, считается отдельно — по нажатию.",
  "hint": "Страница: /admin/customers «Покупатели». Зовёт core/customers/saved-segments (listSegments, presetSegments)",
  "input": ""
 },
 {
  "name": "segmentMembersFn",
  "file": "admin/segments.functions",
  "method": "GET",
  "doc": "Кто входит в сегмент: всего и первые 50 (без телефонов и почты).",
  "hint": "Страница: /admin/customers «Покупатели». Зовёт core/customers/saved-segments (segmentMembers)",
  "input": "z.object({ rule: memberRuleSchema }); где memberRuleSchema = z.union([ruleSchema, z.object({ kind: z.literal(\"vip_club\") })])"
 },
 {
  "name": "saveCustomerSegmentFn",
  "file": "admin/segments.functions",
  "method": "POST",
  "doc": "Сохранить сегмент покупателей по правилу.",
  "hint": "Страница: /admin/customers «Покупатели». Зовёт core/customers/saved-segments (saveSegment)",
  "input": "z.object({ name: z.string().trim().min(1).max(40), rule: ruleSchema }); где ruleSchema = z.discriminatedUnion(\"kind\", [ z.object({ kind: z.literal(\"orders_min\"), min: z.number().int().min(1).max(1000) }), z.object({ kind: z.literal(\"inactive\"), days: z.number().int().min(1).max(3650) }), z.object({ kind: z.literal(\"tag\"), tag: z.string().trim().min(1).max(32) }), ])"
 },
 {
  "name": "deleteCustomerSegmentFn",
  "file": "admin/segments.functions",
  "method": "POST",
  "doc": "Удалить сегмент покупателей.",
  "hint": "Страница: /admin/customers «Покупатели». Зовёт core/customers/saved-segments (deleteSegment)",
  "input": "z.object({ id: z.string().min(1).max(100) })"
 },
 {
  "name": "settingsFn",
  "file": "admin/settings.functions",
  "method": "GET",
  "doc": "Настройки магазина (тексты оферты, оплаты, доставки и прочее по ключам).",
  "hint": "Страница: /admin «Обзор»; /admin/discounts «Скидки»; /admin/settings. Зовёт core/settings/settings (getSettings, recentSettingKeys); core/settings/payment-methods (listPaymentMethods); core/search/smart.server (platformHasKey)",
  "input": ""
 },
 {
  "name": "setShopTimezoneFn",
  "file": "admin/settings.functions",
  "method": "POST",
  "doc": "Часовой пояс магазина — в bots.settings: его читает контекст арендатора без похода в app_settings.",
  "hint": "Страница: /admin/settings. Зовёт core/tenant/directory (validTimezone); core/tenant/resolve.server (patchTenantSettings)",
  "input": "z.object({ timezone: z.string().max(64) })"
 },
 {
  "name": "setPdfWatermarkFn",
  "file": "admin/settings.functions",
  "method": "POST",
  "doc": "Водяной знак на выдаваемых PDF — в bots.settings.delivery (читает core/delivery).",
  "hint": "Страница: /admin/settings. Зовёт core/tenant/resolve.server (patchTenantSettings)",
  "input": "z.object({ enabled: z.boolean() })"
 },
 {
  "name": "setCourseInBotFn",
  "file": "admin/settings.functions",
  "method": "POST",
  "doc": "Курс проходят в боте (bots.settings.delivery.course_in_bot): выдача и уроки — кнопками в чате.",
  "hint": "Страница: /admin/settings. Зовёт core/tenant/resolve.server (patchTenantSettings)",
  "input": "z .object({ enabled: z.boolean().optional(), lessonsByBot: z.boolean().optional(), proofEta: z.boolean().optional(), proofChecker: z.string().max(200).optional(), })"
 },
 {
  "name": "saveSettingsFn",
  "file": "admin/settings.functions",
  "method": "POST",
  "doc": "Изменить настройки магазина по ключам (тексты, условия).",
  "hint": "Страница: /admin/broadcasts «Рассылки»; /admin/consultant; /admin/discounts «Скидки». Зовёт app/admin/setting-keys (PAYMENT_SETTING_KEYS); core/settings/settings (setSetting, getSettingStrict); core/fulfillment/capacity (parseLimit)",
  "input": "z.record(z.enum(WRITABLE_SETTING_KEYS), z.string().max(LEGAL_TEXT_MAX))"
 },
 {
  "name": "savePaymentMethodFn",
  "file": "admin/settings.functions",
  "method": "POST",
  "doc": "Создать или изменить способ оплаты для страны (реквизиты, инструкция).",
  "hint": "Страница: /admin/settings. Зовёт core/settings/payment-methods (savePaymentMethod)",
  "input": "z .object({ id: uuid.nullable(), countryCode: z.string().min(2).max(8), countryName: z.string().min(1).max(80), currency: z.string().length(3), instructions: z.string().max(4000), qrCodePath: z.string().nullable(), isActive: z.boolean(), sortOrder: z.number().int(), }); где uuid = z.string().uuid()"
 },
 {
  "name": "deletePaymentMethodFn",
  "file": "admin/settings.functions",
  "method": "POST",
  "doc": "Удалить способ оплаты.",
  "hint": "Страница: /admin/settings. Зовёт core/settings/payment-methods (deletePaymentMethod)",
  "input": "z.object({ id: uuid }); где uuid = z.string().uuid()"
 },
 {
  "name": "requestModuleFn",
  "file": "admin/settings.functions",
  "method": "POST",
  "doc": "Заявка на подключение модуля.",
  "hint": "Страница: /admin/modules «Модули»",
  "input": "z.object({ key: z.enum(MODULE_KEYS as [string, ...string[]]) })"
 },
 {
  "name": "takeoutLinkFn",
  "file": "admin/settings.functions",
  "method": "POST",
  "doc": "«Забрать мои данные»: ссылка на архив магазина на 24 часа. Только владелец: в архиве контакты покупателей. Сам архив собирает /api/takeout/<магазин>.",
  "hint": "Страница: /admin/settings",
  "input": ""
 },
 {
  "name": "inviteCardFn",
  "file": "admin/settings.functions",
  "method": "GET",
  "doc": "«Пригласить автора»: ссылка и сводка по приглашённым (без имён). Только владелец.",
  "hint": "Страница: /admin/settings. Зовёт app/invites/invites.server (inviteCard)",
  "input": ""
 },
 {
  "name": "shareFn",
  "file": "admin/share.functions",
  "method": "GET",
  "doc": "Куда вести покупателей (Р5): бот и витрина магазина. Тот же расчёт, что у генератора ссылок в аналитике: бот — если подключён, витрина — если у магазина есть адрес и каталог открыт.",
  "hint": "Страница: /admin/share «Поделиться магазином». Зовёт core/storefront/share-links (shopLinks); core/settings/settings (getSetting)",
  "input": ""
 },
 {
  "name": "shopAssistantStateFn",
  "file": "admin/shop-assistant.functions",
  "method": "GET",
  "doc": "Доступен ли помощник и открывать ли окно само (только при ИИ-балансе).",
  "hint": "Страница: /admin «Обзор»; /admin/assistant. Зовёт app/admin/shop-assistant.server (shopAssistantState)",
  "input": ""
 },
 {
  "name": "shopAssistantHomeFn",
  "file": "admin/shop-assistant.functions",
  "method": "GET",
  "doc": "Стартовая страница помощника: сколько ждёт продавца и что недавно сделано (можно отменить).",
  "hint": "Страница: /admin «Обзор»; /admin/assistant. Зовёт app/admin/shop-assistant.server (shopAssistantHome)",
  "input": ""
 },
 {
  "name": "shopAssistantAskFn",
  "file": "admin/shop-assistant.functions",
  "method": "POST",
  "doc": "Реплика продавца помощнику — потоком: шаги и текст по мере печати, в конце итог (ответ, сделанные вызовы и, если нужно, предложение под «Да»).",
  "hint": "Страница: /admin «Обзор»; /admin/assistant. Зовёт app/admin/shop-assistant.server (askShopAssistant); app/assistant/stream (assistantStream)",
  "input": "z .object({ text: z.string().trim().min(1).max(4000), history: history.default([]), lang: z.enum([\"ru\", \"kk\", \"en\", \"uz\"]).default(\"ru\"), }); где history = z .array(z.object({ role: z.enum([\"user\", \"assistant\"]), text: z.string().max(8000) })) .max(40)"
 },
 {
  "name": "shopAssistantYesFn",
  "file": "admin/shop-assistant.functions",
  "method": "POST",
  "doc": "Ответ на предложение помощника: «Да» выполняет его один раз, «Нет» снимает.",
  "hint": "Страница: /admin «Обзор»; /admin/assistant. Зовёт app/admin/shop-assistant.server (answerShopProposal)",
  "input": "z.object({ id: z.string().min(1).max(120), yes: z.boolean() })"
 },
 {
  "name": "shopAssistantUndoFn",
  "file": "admin/shop-assistant.functions",
  "method": "POST",
  "doc": "«Отменить» под ответом помощника: вернуть как было то, что он сделал (7 дней).",
  "hint": "Страница: /admin «Обзор»; /admin/assistant. Зовёт app/admin/shop-assistant.server (undoShopAction)",
  "input": "z.object({ id: z.string().min(1).max(120) })"
 },
 {
  "name": "shopAssistantChatFn",
  "file": "admin/shop-assistant.functions",
  "method": "GET",
  "doc": "Разговор с помощником с сервера: тот же на любом устройстве (свой у каждого сотрудника).",
  "hint": "Страница: /admin «Обзор»; /admin/assistant. Зовёт app/assistant/chat.server (loadShopChat)",
  "input": ""
 },
 {
  "name": "shopAssistantChatSaveFn",
  "file": "admin/shop-assistant.functions",
  "method": "POST",
  "doc": "Сохранить разговор после реплики; «Новый разговор» — пустой список.",
  "hint": "Страница: /admin «Обзор»; /admin/assistant. Зовёт app/assistant/chat.server (saveShopChat)",
  "input": "z.object({ msgs: z.array(z.unknown()).max(40) })"
 },
 {
  "name": "adminShopFn",
  "file": "admin/shop.functions",
  "method": "GET",
  "doc": "Магазин: название, валюта, язык, подключённые модули.",
  "hint": "Страница: /admin; /admin/packing/$id; /admin/print-batch. Зовёт app/auth/session.server (appSession); core/verticals/registry (VERTICALS); core/settings/settings (getSettings)",
  "input": ""
 },
 {
  "name": "adminBadgesFn",
  "file": "admin/shop.functions",
  "method": "GET",
  "doc": "Только числа на пунктах меню — для живого обновления шапки раз в полминуты (вкладка видна). Тот же расчёт, что в `adminShopFn`, без плашек, языка и прочего: смена числа — повод перечитать страницу списка, где оно стоит.",
  "hint": "Зовёт app/admin/nav-badges.server (navBadges); core/consultant/pricelist/mode (pricelistMode)",
  "input": ""
 },
 {
  "name": "deleteShopFn",
  "file": "admin/shop.functions",
  "method": "POST",
  "doc": "Удалить магазин: пауза и 30 дней на восстановление (app/admin/deletion.server). Только владелец.",
  "hint": "Страница: /admin; /admin/settings. Роль owner. Зовёт app/admin/deletion.server (requestShopDeletion)",
  "input": "z.object({ confirm: z.string().max(200) })"
 },
 {
  "name": "restoreShopFn",
  "file": "admin/shop.functions",
  "method": "POST",
  "doc": "Восстановить удалённый магазин (только владелец).",
  "hint": "Страница: /admin; /admin/settings. Роль owner. Зовёт app/admin/deletion.server (cancelShopDeletion)",
  "input": ""
 },
 {
  "name": "adminShopsFn",
  "file": "admin/shop.functions",
  "method": "GET",
  "doc": "Модуль «Несколько ботов»: магазины группы для переключателя в шапке.",
  "hint": "Страница: /admin",
  "input": ""
 },
 {
  "name": "switchShopFn",
  "file": "admin/shop.functions",
  "method": "POST",
  "doc": "Служебная: переключиться на другой магазин. Помощнику не нужна.",
  "hint": "Страница: /admin",
  "input": "z.object({ botId: z.string().uuid() })"
 },
 {
  "name": "setAdminLocaleFn",
  "file": "admin/shop.functions",
  "method": "POST",
  "doc": "Язык админки продавца.",
  "hint": "Страница: /admin. Зовёт core/settings/settings (setSetting)",
  "input": "z.object({ locale: z.enum([\"ru\", \"kk\", \"en\", \"uz\"]) })"
 },
 {
  "name": "dashboardLiveFn",
  "file": "admin/shop.functions",
  "method": "GET",
  "doc": "Живой кусок обзора: последние заказы и сколько чеков ждёт продавца. Выручка и «Рост» сюда не входят — их не пересчитывают на каждый заказ.",
  "hint": "Страница: /admin «Обзор». Зовёт core/orders/admin (listOrdersForAdmin); core/orders/redact (redactOrders)",
  "input": ""
 },
 {
  "name": "dashboardFn",
  "file": "admin/shop.functions",
  "method": "GET",
  "doc": "Обзор магазина: заказы, выручка, что ждёт продавца.",
  "hint": "Страница: /admin «Обзор». Зовёт core/orders/admin (orderCounts, revenue, listOrdersForAdmin); core/settings/payment-methods (listPaymentMethods); core/settings/settings (getSettings)",
  "input": ""
 },
 {
  "name": "applyNicheTemplateFn",
  "file": "admin/shop.functions",
  "method": "POST",
  "doc": "Категории и скрытые примеры товаров ниши — только в пустой магазин.",
  "hint": "Страница: /admin «Обзор». Зовёт core/templates/apply.server (applyNicheTemplate)",
  "input": ""
 },
 {
  "name": "applyShopKindFn",
  "file": "admin/shop.functions",
  "method": "POST",
  "doc": "Шаблон магазина по типу (Р2): категории, тексты «О магазине», выдача и оплата — только в пустой магазин.",
  "hint": "Страница: /admin/products. Зовёт core/templates/shop-kind.server (applyShopKind)",
  "input": "z.object({ kind: z.enum([\"digital\", \"goods\", \"services\"]) })"
 },
 {
  "name": "removeStarterFn",
  "file": "admin/shop.functions",
  "method": "POST",
  "doc": "«Убрать примеры»: удаляет только созданное стартовым набором (core/templates).",
  "hint": "Страница: /admin «Обзор». Зовёт core/templates/apply.server (removeStarter)",
  "input": ""
 },
 {
  "name": "hideSetupFn",
  "file": "admin/shop.functions",
  "method": "POST",
  "doc": "Продавец убрал чек-лист первых шагов с обзора.",
  "hint": "Страница: /admin «Обзор». Зовёт core/settings/settings (setSetting)",
  "input": ""
 },
 {
  "name": "skipSetupStepFn",
  "file": "admin/shop.functions",
  "method": "POST",
  "doc": "Скрыть шаг запуска магазина или вернуть его в список («Запуск» на главной).",
  "hint": "Страница: /admin «Обзор». Зовёт core/settings/settings (getSettingsStrict, setSetting)",
  "input": "z.object({ step: z.enum(SETUP_STEPS), skip: z.boolean() })"
 },
 {
  "name": "hideMovedWelcomeFn",
  "file": "admin/shop.functions",
  "method": "POST",
  "doc": "Продавец, переехавший с v1, закрыл карточку «что где теперь».",
  "hint": "Страница: /admin «Обзор». Зовёт core/settings/settings (setSetting)",
  "input": ""
 },
 {
  "name": "staleFn",
  "file": "admin/stock-reports.functions",
  "method": "GET",
  "doc": "Залежавшийся товар: что не продавалось N дней.",
  "hint": "Страница: /admin/warehouse/stale «Залежавшийся товар». Модуль warehouse. Зовёт core/stock/stale (staleReport)",
  "input": "z.object({ days: z.number().int().min(7).max(365).optional() }).parse(d ?? {}),"
 },
 {
  "name": "offerQueueFn",
  "file": "admin/stock-reports.functions",
  "method": "GET",
  "doc": "«Создать акцию» из отчёта: названия выбранных товаров для очереди в форме акций.",
  "hint": "Страница: /admin/discounts «Скидки». Модуль limited_offers, роль manager. Зовёт core/catalog/picker (productsByIds)",
  "input": "z.object({ ids: z.array(z.string().uuid()).min(1).max(20) })"
 },
 {
  "name": "requestsFn",
  "file": "admin/stock-requests.functions",
  "method": "GET",
  "doc": "Заявки поставщикам.",
  "hint": "Страница: /admin/warehouse/requests «Заявки поставщикам». Зовёт core/stock/requests (suggestRequests, listRequests); core/stock/suppliers (loadSuppliers)",
  "input": ""
 },
 {
  "name": "createRequestFn",
  "file": "admin/stock-requests.functions",
  "method": "POST",
  "doc": "Новая заявка поставщику: товары и количество.",
  "hint": "Страница: /admin/warehouse/requests «Заявки поставщикам». Зовёт core/stock/requests (createRequest)",
  "input": "input; где input = z.object({ supplierId: uuid.nullable(), lines: z .array(z.object({ productId: uuid, qty: z.number().int().min(1).max(1_000_000) })) .min(1) .max(200), })"
 },
 {
  "name": "updateRequestFn",
  "file": "admin/stock-requests.functions",
  "method": "POST",
  "doc": "Изменить заявку поставщику.",
  "hint": "Страница: /admin/warehouse/requests «Заявки поставщикам». Зовёт core/stock/requests (updateRequest)",
  "input": "input.extend({ id: uuid }); где uuid = z.string().uuid(); input = z.object({ supplierId: uuid.nullable(), lines: z .array(z.object({ productId: uuid, qty: z.number().int().min(1).max(1_000_000) })) .min(1) .max(200), })"
 },
 {
  "name": "deleteRequestFn",
  "file": "admin/stock-requests.functions",
  "method": "POST",
  "doc": "Удалить заявку поставщику.",
  "hint": "Страница: /admin/warehouse/requests «Заявки поставщикам». Зовёт core/stock/requests (deleteRequest)",
  "input": "z.object({ id: uuid }); где uuid = z.string().uuid()"
 },
 {
  "name": "orderRequestFn",
  "file": "admin/stock-requests.functions",
  "method": "POST",
  "doc": "Отправить заявку поставщику (отметить заказанной).",
  "hint": "Страница: /admin/warehouse/requests «Заявки поставщикам». Зовёт core/stock/requests (markOrdered)",
  "input": "z.object({ id: uuid }); где uuid = z.string().uuid()"
 },
 {
  "name": "receiveRequestFn",
  "file": "admin/stock-requests.functions",
  "method": "POST",
  "doc": "Черновик прихода по заказанной заявке (проводится на странице прихода).",
  "hint": "Страница: /admin/warehouse/requests «Заявки поставщикам». Зовёт core/stock/request-receive (receiptFromRequest)",
  "input": "z.object({ id: uuid }); где uuid = z.string().uuid()"
 },
 {
  "name": "requestExportFn",
  "file": "admin/stock-requests.functions",
  "method": "GET",
  "doc": "Текст заявки для мессенджера и CSV для Excel — на языке продавца.",
  "hint": "Страница: /admin/warehouse/requests «Заявки поставщикам». Зовёт core/stock/requests (loadRequest, requestText, requestCsv); core/stock/suppliers (loadSuppliers); core/catalog/low-stock (sellerLocale)",
  "input": "z.object({ id: uuid }); где uuid = z.string().uuid()"
 },
 {
  "name": "supportFn",
  "file": "admin/support.functions",
  "method": "GET",
  "doc": "Переписка с поддержкой платформы.",
  "hint": "Страница: /admin/support «Поддержка». Зовёт core/support/support (loadSupport)",
  "input": ""
 },
 {
  "name": "supportTypicalFn",
  "file": "admin/support.functions",
  "method": "GET",
  "doc": "«Обычно отвечаем за N рабочих часов» — по фактам платформы; null, пока данных мало.",
  "hint": "Страница: /admin/support «Поддержка». Зовёт app/operator/support.server (typicalResponseHours)",
  "input": ""
 },
 {
  "name": "sendSupportMessageFn",
  "file": "admin/support.functions",
  "method": "POST",
  "doc": "Написать в поддержку платформы.",
  "hint": "Страница: /admin/support «Поддержка». Роль manager. Зовёт core/support/support (sendSellerMessage); app/admin/chat-attachment.server (checkChatAttachment); app/admin/support-notify.server (notifyOperator)",
  "input": "z .object({ body: z.string().max(10_000), /** Скриншот, уже загруженный в Storage (/api/admin/upload, вид chatPhoto). */ attachmentKey: z.string().max(300).nullable().optional(), /** Страница админки, с которой нажали «Поддержка»; если это заказ, в контекст идёт его номер. */ page: z.string().max(300).optional(), })"
 },
 {
  "name": "supportReadFn",
  "file": "admin/support.functions",
  "method": "POST",
  "doc": "Открыли чат — ответы оператора считаются прочитанными.",
  "hint": "Страница: /admin/support «Поддержка». Зовёт core/support/support (markSellerRead)",
  "input": ""
 },
 {
  "name": "staffInvitesFn",
  "file": "admin/team-invite.functions",
  "method": "GET",
  "doc": "Ожидающие приглашения команды — владельцу.",
  "hint": "Страница: /admin/settings. Модуль admin_roles, роль owner. Зовёт app/admin/team-invite.server (listInvites)",
  "input": ""
 },
 {
  "name": "createStaffInviteFn",
  "file": "admin/team-invite.functions",
  "method": "POST",
  "doc": "Новая ссылка-приглашение; ссылка в ответе — единственный раз, когда её видно.",
  "hint": "Страница: /admin/settings. Модуль admin_roles, роль owner. Зовёт app/admin/team-invite.server (createInvite)",
  "input": "z.object({ role: z.enum(STAFF_ROLES), name: z.string().max(80).optional() })"
 },
 {
  "name": "revokeStaffInviteFn",
  "file": "admin/team-invite.functions",
  "method": "POST",
  "doc": "Отозвать приглашение сотрудника.",
  "hint": "Страница: /admin/settings. Модуль admin_roles, роль owner. Зовёт app/admin/team-invite.server (revokeInvite)",
  "input": "z.object({ id: z.string().uuid() })"
 },
 {
  "name": "staffInviteInfoFn",
  "file": "admin/team-invite.functions",
  "method": "POST",
  "doc": "Страница ссылки (без сессии): магазин и роль, если ссылка ещё действует. POST, а не GET: данные GET-функции уходят в адрес запроса, а секрет ссылки не должен попадать в журналы адресов.",
  "hint": "Страница: /admin/invite. Зовёт app/admin/team-invite.server (inviteInfo)",
  "input": "z.object({ b: z.string().uuid(), t: z.string().min(10).max(100) })"
 },
 {
  "name": "acceptStaffInviteFn",
  "file": "admin/team-invite.functions",
  "method": "POST",
  "doc": "Принять приглашение (без сессии): секрет в ссылке — единственное, что открывает запись.",
  "hint": "Страница: /admin/invite. Зовёт app/admin/team-invite.server (acceptInvite)",
  "input": "z .object({ b: z.string().uuid(), t: z.string().min(10).max(100), username: z.string().min(3).max(40), name: z.string().max(80).optional(), password: z.string().min(8).max(200), })"
 },
 {
  "name": "teamFn",
  "file": "admin/team.functions",
  "method": "GET",
  "doc": "Сотрудники магазина и их роли.",
  "hint": "Страница: /admin/settings. Зовёт app/admin/admin.server (listTeam)",
  "input": ""
 },
 {
  "name": "saveTeamMemberFn",
  "file": "admin/team.functions",
  "method": "POST",
  "doc": "Добавить сотрудника или изменить его роль (только владелец).",
  "hint": "Страница: /admin/settings. Модуль admin_roles, роль owner. Зовёт app/admin/admin.server (saveTeamMember)",
  "input": "z .object({ username: z.string().min(3).max(40), name: z.string().max(80).optional(), role: z.enum(STAFF_ROLES), password: z.string().min(8).max(200).optional(), })"
 },
 {
  "name": "deleteTeamMemberFn",
  "file": "admin/team.functions",
  "method": "POST",
  "doc": "Убрать сотрудника из магазина.",
  "hint": "Страница: /admin/settings. Зовёт app/admin/admin.server (deleteTeamMember)",
  "input": "z.object({ username: z.string().min(1).max(40) })"
 },
 {
  "name": "sellerTodosFn",
  "file": "admin/todos.functions",
  "method": "GET",
  "doc": "Список дел продавца на «Обзоре».",
  "hint": "Страница: /admin «Обзор». Зовёт app/admin/todos.server (sellerTodos)",
  "input": ""
 },
 {
  "name": "addSellerTodoFn",
  "file": "admin/todos.functions",
  "method": "POST",
  "doc": "Добавить дело в список продавца на день.",
  "hint": "Страница: /admin «Обзор». Зовёт app/admin/todos.server (addSellerTodo)",
  "input": "z .object({ id: z.string().regex(TODO_ID), text: z.string().max(TODO_TEXT_MAX * 2), day: z.string().regex(DAY), })"
 },
 {
  "name": "markSellerTodoFn",
  "file": "admin/todos.functions",
  "method": "POST",
  "doc": "Отметить дело сделанным или вернуть.",
  "hint": "Страница: /admin «Обзор». Зовёт app/admin/todos.server (markSellerTodo)",
  "input": "z.object({ id: z.string().regex(TODO_ID), done: z.boolean() })"
 },
 {
  "name": "removeSellerTodoFn",
  "file": "admin/todos.functions",
  "method": "POST",
  "doc": "Убрать дело из списка.",
  "hint": "Страница: /admin «Обзор». Зовёт app/admin/todos.server (removeSellerTodo)",
  "input": "z.object({ id: z.string().regex(TODO_ID) })"
 },
 {
  "name": "signImageThumbFn",
  "file": "admin/upload-thumb.functions",
  "method": "POST",
  "doc": "Подписанная ссылка на WebP-превью рядом с загруженным фото товара (`<key>.thumb.webp`). Нужна, чтобы витрина `/api/img?w=320|640` отдавала лёгкое превью даже на тарифе Supabase без Image Transformations.",
  "hint": "Зовёт core/db/client.server (serviceDb)",
  "input": "z .object({ key: z.string().min(1).max(200), size: z.number().int().min(1).max(THUMB_MAX_BYTES), })"
 },
 {
  "name": "upsellForProductFn",
  "file": "admin/upsell.functions",
  "method": "GET",
  "doc": "«С этим берут»: какие товары предлагаются к этому.",
  "hint": "Страница: /admin/products_/$id. Зовёт core/upsell/upsell (upsellTargets)",
  "input": "z.object({ productId: z.string().uuid() })"
 },
 {
  "name": "upsellHealthFn",
  "file": "admin/upsell.functions",
  "method": "GET",
  "doc": "Правила, которые не работают: предлагаемый товар скрыт или удалён, либо удалён товар правила.",
  "hint": "Страница: /admin/products. Зовёт core/upsell/upsell (upsellHealth)",
  "input": ""
 },
 {
  "name": "pruneUpsellFn",
  "file": "admin/upsell.functions",
  "method": "POST",
  "doc": "«Убрать удалённые»: скрытые товары правил остаются — их могут вернуть в продажу.",
  "hint": "Страница: /admin/products. Зовёт core/upsell/upsell (pruneUpsellRules)",
  "input": ""
 },
 {
  "name": "saveUpsellFn",
  "file": "admin/upsell.functions",
  "method": "POST",
  "doc": "«С этим берут»: товары к этому (до 10).",
  "hint": "Страница: /admin/products_/$id. Зовёт core/upsell/upsell (setUpsellFor)",
  "input": "z.object({ productId: z.string().uuid(), ids: z.array(z.string().uuid()).max(10) })"
 },
 {
  "name": "vipStateFn",
  "file": "admin/vip.functions",
  "method": "GET",
  "doc": "VIP-подписки: бот канала, тарифы, подписчики.",
  "hint": "Страница: /admin/vip «VIP-подписки». Зовёт core/receipts/verify.server (receiptOcrAutoEnabled)",
  "input": ""
 },
 {
  "name": "vipPendingStampFn",
  "file": "admin/vip.functions",
  "method": "GET",
  "doc": "Метка подписок «ждёт оплаты». Подтверждение оплаты не пишет — только говорит, что список устарел.",
  "hint": "Страница: /admin/vip «VIP-подписки». Зовёт core/vip/subscription-queries (vipPendingStamp)",
  "input": ""
 },
 {
  "name": "connectVipBotFn",
  "file": "admin/vip.functions",
  "method": "POST",
  "doc": "Подключить бота VIP-канала по токену BotFather.",
  "hint": "Страница: /admin/vip «VIP-подписки». Зовёт app/operator/operator.server (connectVipBot)",
  "input": "z .object({ token: z.string().regex(/^\\d+:[\\w-]{30,}$/, \"Не похоже на токен BotFather\") })"
 },
 {
  "name": "disconnectVipBotFn",
  "file": "admin/vip.functions",
  "method": "POST",
  "doc": "Отключить бота VIP-канала.",
  "hint": "Страница: /admin/vip «VIP-подписки». Зовёт app/operator/operator.server (disconnectVipBot)",
  "input": ""
 },
 {
  "name": "saveVipTariffFn",
  "file": "admin/vip.functions",
  "method": "POST",
  "doc": "Создать или изменить тариф VIP-подписки.",
  "hint": "Страница: /admin/vip «VIP-подписки». Зовёт core/vip/vip (saveTariff)",
  "input": "tariffInput; где tariffInput = z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1).max(120), description: z.string().max(1000).optional(), price: z.number().min(0), currency: z.string().trim().length(3), duration_days: z.number().int().min(1).max(3650), duration_minutes: z.number().int().min(1).max(100_000).nullable().optional(), is_active: z.boolean(), is_public: z.boolean(), is_entry: z.boolean(), sort_order: z.number().int(), })"
 },
 {
  "name": "deleteVipTariffFn",
  "file": "admin/vip.functions",
  "method": "POST",
  "doc": "Удалить тариф VIP-подписки.",
  "hint": "Страница: /admin/vip «VIP-подписки». Зовёт core/vip/vip (deleteTariff)",
  "input": "z.object({ id: z.string().uuid() })"
 },
 {
  "name": "vipSubscriptionActionFn",
  "file": "admin/vip.functions",
  "method": "POST",
  "doc": "Действие с VIP-подпиской: подтвердить, отклонить, отправить ссылку, исключить, удалить.",
  "hint": "Страница: /admin/vip «VIP-подписки». Зовёт app/admin/locale.server (adminLocale); app/i18n/admin (adminT, intlLocale)",
  "input": "z .object({ id: z.string().uuid(), action: z.enum([\"confirm\", \"reject\", \"resend\", \"exclude\", \"delete\", \"extend\"]), days: z.number().int().optional(), note: z.string().max(500).optional(), })"
 },
 {
  "name": "addVipManualFn",
  "file": "admin/vip.functions",
  "method": "POST",
  "doc": "Выдать VIP-подписку вручную на N дней.",
  "hint": "Страница: /admin/vip «VIP-подписки». Зовёт core/vip/vip (addManualSubscription); app/admin/locale.server (adminTFor)",
  "input": "z .object({ telegramId: z.number().int().positive(), tariffId: z.string().uuid(), days: z.number().int().min(1).max(3650).optional(), status: z.enum([\"active\", \"expired\"]), })"
 },
 {
  "name": "runVipCronFn",
  "file": "admin/vip.functions",
  "method": "POST",
  "doc": "Запустить проверку сроков VIP-подписок сейчас.",
  "hint": "Страница: /admin/vip «VIP-подписки». Зовёт core/vip/cron (runVipCron)",
  "input": ""
 },
 {
  "name": "vipProofUrlFn",
  "file": "admin/vip.functions",
  "method": "POST",
  "doc": "Ссылка на чек об оплате VIP-подписки.",
  "hint": "Страница: /admin/vip «VIP-подписки». Зовёт core/vip/vip (getSubscription); core/orders/admin (proofSignedUrl)",
  "input": "z.object({ id: z.string().uuid() })"
 },
 {
  "name": "suppliersFn",
  "file": "admin/warehouse.functions",
  "method": "GET",
  "doc": "Поставщики магазина.",
  "hint": "Страница: /admin/warehouse/suppliers «Поставщики». Модуль warehouse. Зовёт core/stock/suppliers (loadSuppliers, productSuppliers)",
  "input": ""
 },
 {
  "name": "addSupplierFn",
  "file": "admin/warehouse.functions",
  "method": "POST",
  "doc": "Добавить поставщика.",
  "hint": "Страница: /admin/warehouse/suppliers «Поставщики». Модуль warehouse, роль manager. Зовёт core/stock/suppliers (addSupplier)",
  "input": "z.object({ rev: z.number().int().min(0), supplier: supplierInput }); где supplierInput = z.object({ name: z.string().trim().min(1).max(120), contact: z.string().trim().max(120).default(\"\"), phone: z.string().trim().max(40).default(\"\"), note: z.string().trim().max(1000).default(\"\"), })"
 },
 {
  "name": "updateSupplierFn",
  "file": "admin/warehouse.functions",
  "method": "POST",
  "doc": "Изменить поставщика.",
  "hint": "Страница: /admin/warehouse/suppliers «Поставщики». Модуль warehouse, роль manager. Зовёт core/stock/suppliers (updateSupplier)",
  "input": "z.object({ rev: z.number().int().min(0), id: uuid, supplier: supplierInput }); где uuid = z.string().uuid(); supplierInput = z.object({ name: z.string().trim().min(1).max(120), contact: z.string().trim().max(120).default(\"\"), phone: z.string().trim().max(40).default(\"\"), note: z.string().trim().max(1000).default(\"\"), })"
 },
 {
  "name": "removeSupplierFn",
  "file": "admin/warehouse.functions",
  "method": "POST",
  "doc": "Убрать поставщика.",
  "hint": "Страница: /admin/warehouse/suppliers «Поставщики». Модуль warehouse, роль manager. Зовёт core/stock/suppliers (removeSupplier)",
  "input": "z.object({ rev: z.number().int().min(0), id: uuid }); где uuid = z.string().uuid()"
 },
 {
  "name": "productSupplierFn",
  "file": "admin/warehouse.functions",
  "method": "GET",
  "doc": "Карточка товара: все поставщики и основной поставщик этого товара.",
  "hint": "Страница: /admin/products_/$id. Модуль warehouse. Зовёт core/stock/suppliers (loadSuppliers, productSuppliers)",
  "input": "z.object({ id: uuid }); где uuid = z.string().uuid()"
 },
 {
  "name": "setProductSupplierFn",
  "file": "admin/warehouse.functions",
  "method": "POST",
  "doc": "Поставщик товара.",
  "hint": "Страница: /admin/products_/$id. Модуль warehouse, роль manager. Зовёт core/stock/suppliers (setProductSupplier)",
  "input": "z.object({ id: uuid, supplierId: uuid.nullable() }); где uuid = z.string().uuid()"
 },
 {
  "name": "receiptsFn",
  "file": "admin/warehouse.functions",
  "method": "GET",
  "doc": "Приходы товара на склад.",
  "hint": "Страница: /admin/warehouse/receipts «Приход товара». Модуль warehouse. Зовёт core/stock/receipts (listReceipts); core/stock/suppliers (loadSuppliers); lib/in-chunks (inChunks)",
  "input": ""
 },
 {
  "name": "receiptProductFn",
  "file": "admin/warehouse.functions",
  "method": "GET",
  "doc": "Товар в строке прихода: название, остаток и варианты (для их себестоимости).",
  "hint": "Страница: /admin/warehouse/receipts «Приход товара»; /admin/warehouse/writeoffs «Списание товара». Модуль warehouse. Зовёт lib/server-failure (serverFailure); core/db/page (pageAll)",
  "input": "z.object({ id: uuid }); где uuid = z.string().uuid()"
 },
 {
  "name": "saveReceiptFn",
  "file": "admin/warehouse.functions",
  "method": "POST",
  "doc": "Создать или изменить приход товара (черновик).",
  "hint": "Страница: /admin/warehouse/receipts «Приход товара». Модуль warehouse, роль manager. Зовёт core/stock/receipts (createReceipt, updateReceipt)",
  "input": "z.object({ id: uuid.nullable() }).and(receiptInput); где uuid = z.string().uuid(); receiptInput = z.object({ supplierId: uuid.nullable(), lines: z .array( z.object({ productId: uuid, variant: z.string().trim().max(200).nullable().default(null), qty: z.number().int().min(1).max(1_000_000), price: z.number().min(0).max(1_000_000_000), }), ) .max(100), updateCost: z.boolean().default(false), })"
 },
 {
  "name": "deleteReceiptFn",
  "file": "admin/warehouse.functions",
  "method": "POST",
  "doc": "Удалить черновик прихода.",
  "hint": "Страница: /admin/warehouse/receipts «Приход товара». Модуль warehouse, роль manager. Зовёт core/stock/receipts (deleteReceipt)",
  "input": "z.object({ id: uuid }); где uuid = z.string().uuid()"
 },
 {
  "name": "postReceiptFn",
  "file": "admin/warehouse.functions",
  "method": "POST",
  "doc": "Провести приход: остатки товаров увеличатся.",
  "hint": "Страница: /admin/warehouse/receipts «Приход товара». Модуль warehouse, роль manager. Зовёт core/stock/receipts (postReceipt)",
  "input": "z.object({ id: uuid }); где uuid = z.string().uuid()"
 },
 {
  "name": "writeoffsFn",
  "file": "admin/warehouse.functions",
  "method": "GET",
  "doc": "Списания товара постранично.",
  "hint": "Страница: /admin/warehouse/writeoffs «Списание товара». Модуль warehouse. Зовёт core/stock/writeoff (listWriteoffs)",
  "input": "z.object({ page: z.number().int().min(0).max(10_000) })"
 },
 {
  "name": "writeOffFn",
  "file": "admin/warehouse.functions",
  "method": "POST",
  "doc": "Списать товар: количество и причина (брак, потеря…). Остаток уменьшится.",
  "hint": "Страница: /admin/warehouse/writeoffs «Списание товара». Модуль warehouse, роль manager. Зовёт core/stock/writeoff (writeOff)",
  "input": "z .object({ productId: uuid, qty: z.number().int().min(1).max(1_000_000), reason: z.enum([\"defect\", \"loss\", \"own\", \"other\"]), comment: z.string().trim().max(300).default(\"\"), }); где uuid = z.string().uuid()"
 },
 {
  "name": "stocktakeFn",
  "file": "admin/warehouse.functions",
  "method": "GET",
  "doc": "Инвентаризация: текущий пересчёт постранично.",
  "hint": "Страница: /admin/warehouse/stocktake «Инвентаризация». Модуль warehouse. Зовёт core/stock/stocktake (loadStocktake, listCountItems, discrepancies)",
  "input": "z .object({ page: z.number().int().min(0).max(10_000), q: z.string().max(100).default(\"\") })"
 },
 {
  "name": "stocktakeStartFn",
  "file": "admin/warehouse.functions",
  "method": "POST",
  "doc": "Начать инвентаризацию.",
  "hint": "Страница: /admin/warehouse/stocktake «Инвентаризация». Модуль warehouse, роль manager. Зовёт core/stock/stocktake (startStocktake)",
  "input": ""
 },
 {
  "name": "stocktakeCountFn",
  "file": "admin/warehouse.functions",
  "method": "POST",
  "doc": "Записать посчитанное количество товара в инвентаризации.",
  "hint": "Страница: /admin/warehouse/stocktake «Инвентаризация». Модуль warehouse, роль manager. Зовёт core/stock/stocktake (setCount)",
  "input": "z .object({ id: uuid, productId: uuid, counted: z.number().int().min(0).max(1_000_000).nullable(), }); где uuid = z.string().uuid()"
 },
 {
  "name": "stocktakeConfirmFn",
  "file": "admin/warehouse.functions",
  "method": "POST",
  "doc": "Закончить инвентаризацию: остатки станут как посчитано.",
  "hint": "Страница: /admin/warehouse/stocktake «Инвентаризация». Модуль warehouse, роль manager. Зовёт core/stock/stocktake (confirmStocktake)",
  "input": "z.object({ id: uuid }); где uuid = z.string().uuid()"
 },
 {
  "name": "stocktakeCancelFn",
  "file": "admin/warehouse.functions",
  "method": "POST",
  "doc": "Отменить инвентаризацию.",
  "hint": "Страница: /admin/warehouse/stocktake «Инвентаризация». Модуль warehouse, роль manager. Зовёт core/stock/stocktake (cancelStocktake); core/i18n/user-error (UserError)",
  "input": "z.object({ id: uuid }); где uuid = z.string().uuid()"
 },
 {
  "name": "journalFn",
  "file": "admin/warehouse.functions",
  "method": "GET",
  "doc": "Журнал склада: все движения товара.",
  "hint": "Страница: /admin/warehouse/journal «Журнал склада». Зовёт core/stock/journal (listJournal, parseJournalFilter); core/stock/suppliers (loadSuppliers); lib/server-failure (serverFailure)",
  "input": "z.object({ page: z.number().int().min(0).max(100_000), filter: journalFilter }); где journalFilter = z.object({ productId: uuid.nullable().default(null), supplierId: uuid.nullable().default(null), reason: z.string().max(40).nullable().default(null), from: z.string().max(10).nullable().default(null), to: z.string().max(10).nullable().default(null), })"
 },
 {
  "name": "journalProductsFn",
  "file": "admin/warehouse.functions",
  "method": "GET",
  "doc": "Поиск товара для фильтра журнала — доступен и бухгалтеру (названия он видит в «Себестоимости»).",
  "hint": "Страница: /admin/warehouse/journal «Журнал склада». Зовёт core/catalog/picker (searchProducts)",
  "input": "z.object({ q: z.string().max(100).default(\"\") })"
 },
 {
  "name": "winbackFn",
  "file": "admin/winback.functions",
  "method": "GET",
  "doc": "Возврат ушедших покупателей: настройки писем.",
  "hint": "Страница: /admin/broadcasts «Рассылки». Зовёт core/winback/winback (loadWinback)",
  "input": ""
 },
 {
  "name": "saveWinbackFn",
  "file": "admin/winback.functions",
  "method": "POST",
  "doc": "Настроить письма ушедшим покупателям (через сколько дней, тексты).",
  "hint": "Страница: /admin/broadcasts «Рассылки». Зовёт core/winback/winback (parseWinback, saveWinback); core/discounts/discounts (findValidPromoCode)",
  "input": "z .object({ enabled: z.boolean(), days1: z.number().int().min(3).max(365), text1: z.string().min(1).max(1000), days2: z.number().int().min(4).max(365).nullable(), text2: z.string().max(1000), promo: z.string().max(40), })"
 },
 {
  "name": "similarFn",
  "file": "admin/winback.functions",
  "method": "GET",
  "doc": "«Похожие материалы» через N дней после покупки (тот же модуль winback).",
  "hint": "Страница: /admin/broadcasts «Рассылки». Зовёт core/similar/similar (loadSimilar)",
  "input": ""
 },
 {
  "name": "saveSimilarFn",
  "file": "admin/winback.functions",
  "method": "POST",
  "doc": "Сообщение «похожие товары» после покупки: через сколько дней, текст.",
  "hint": "Страница: /admin/broadcasts «Рассылки». Зовёт core/similar/similar (saveSimilar)",
  "input": "z .object({ enabled: z.boolean(), days: z.number().int().min(1).max(60), text: z.string().trim().min(1).max(1000), })"
 },
 {
  "name": "consultantOverviewFn",
  "file": "admin/workspace.functions",
  "method": "GET",
  "doc": "ИИ-консультант за сегодня: разговоры, передачи продавцу, задачи.",
  "hint": "Страница: /admin «Обзор»; /admin/tasks «Задачи». Зовёт core/auth/roles (CONTACTS_MIN_ROLE, roleAllows); app/admin/workspace.server (consultantOverview)",
  "input": ""
 },
 {
  "name": "consultantJournalFn",
  "file": "admin/workspace.functions",
  "method": "GET",
  "doc": "Журнал разговора ИИ-консультанта с одним покупателем.",
  "hint": "Страница: /admin/chat. Зовёт core/auth/roles (CONTACTS_MIN_ROLE); app/admin/workspace.server (consultantJournal)",
  "input": "z .object({ userKey: z.string().min(1).max(200), offset: z.number().int().min(0).max(100_000).optional(), })"
 }
];

export const OPERATOR_CATALOG: CatalogEntry[] = [
 {
  "name": "apipayPartnerKeyStateFn",
  "file": "operator/apipay-partner.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId; /operator/settings «Настройки платформы». Зовёт app/operator/apipay-partner.server (partnerKeyConfigured)",
  "input": ""
 },
 {
  "name": "setApipayPartnerKeyFn",
  "file": "operator/apipay-partner.functions",
  "method": "POST",
  "doc": "Партнёрский ключ ApiPay; пустая строка стирает. Назад не отдаётся.",
  "hint": "Страница: /operator/clients/$botId; /operator/settings «Настройки платформы». Зовёт app/operator/apipay-partner.server (setPartnerKey)",
  "input": "z.object({ value: z.string().max(500) })"
 },
 {
  "name": "apipayClientStateFn",
  "file": "operator/apipay-partner.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId; /operator/settings «Настройки платформы». Зовёт app/operator/apipay-partner.server (apipayClientState)",
  "input": "z.object({ botId }); где botId = z.string().uuid()"
 },
 {
  "name": "apipayCreateOrgFn",
  "file": "operator/apipay-partner.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId; /operator/settings «Настройки платформы». Зовёт app/operator/apipay-partner.server (apipayCreateOrg)",
  "input": "z.object({ botId }); где botId = z.string().uuid()"
 },
 {
  "name": "apipaySendCashierPhoneFn",
  "file": "operator/apipay-partner.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId; /operator/settings «Настройки платформы». Зовёт app/operator/apipay-partner.server (apipaySendCashierPhone)",
  "input": "z.object({ botId, phone }); где botId = z.string().uuid(); phone = z.string().trim().min(10).max(20)"
 },
 {
  "name": "apipayVerifyCashierFn",
  "file": "operator/apipay-partner.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId; /operator/settings «Настройки платформы». Зовёт app/operator/apipay-partner.server (apipayVerifyCashier)",
  "input": "z.object({ botId, otp: z.string().trim().max(10) }); где botId = z.string().uuid()"
 },
 {
  "name": "apipayKycLinkFn",
  "file": "operator/apipay-partner.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId; /operator/settings «Настройки платформы». Зовёт app/operator/apipay-partner.server (apipayKycLink)",
  "input": "z.object({ botId }); где botId = z.string().uuid()"
 },
 {
  "name": "apipayPlansFn",
  "file": "operator/apipay-partner.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId; /operator/settings «Настройки платформы». Зовёт app/operator/apipay-partner.server (apipayPlans)",
  "input": ""
 },
 {
  "name": "apipayPayTariffFn",
  "file": "operator/apipay-partner.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId; /operator/settings «Настройки платформы». Зовёт app/operator/apipay-partner.server (apipayPayTariff)",
  "input": "z .object({ botId, tierId: z.string().trim().min(1).max(50), months: z.number().int().min(1).max(12), phone, }); где botId = z.string().uuid(); phone = z.string().trim().min(10).max(20)"
 },
 {
  "name": "apipayIssueKeyFn",
  "file": "operator/apipay-partner.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId; /operator/settings «Настройки платформы». Зовёт app/operator/apipay-partner.server (apipayIssueKey)",
  "input": "z.object({ botId, reissue: z.boolean() }); где botId = z.string().uuid()"
 },
 {
  "name": "renewalsOverviewFn",
  "file": "operator/client-billing.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/renewals «Продления». Зовёт app/operator/renewals.server (renewalsOverview)",
  "input": "z.object({ days: z.number().int().min(1).max(60) })"
 },
 {
  "name": "billingFn",
  "file": "operator/client-billing.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт core/billing/subscription (expiryBackedByPayments); app/operator/plans.server (suggestedPeriod); app/operator/ai-topup.server (uncreditedAiTopups)",
  "input": "z.object({ botId: z.string().uuid() }); где botId = z.string().uuid()"
 },
 {
  "name": "wizardViewFn",
  "file": "operator/client-billing.functions",
  "method": "GET",
  "doc": "Мастер подключения канала у клиента: на каком шаге застрял и из-за чего (только чтение).",
  "hint": "Страница: /operator/clients/$botId. Зовёт core/tenant/resolve.server (requireTenant); channels/zernio/wizard.server (wizardOperatorRows)",
  "input": "z.object({ botId }); где botId = z.string().uuid()"
 },
 {
  "name": "inviteViewFn",
  "file": "operator/client-billing.functions",
  "method": "GET",
  "doc": "Приглашения авторов (core/invites): кто кого пригласил и можно ли зачесть месяц.",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/invites.server (inviteView)",
  "input": "z.object({ botId }); где botId = z.string().uuid()"
 },
 {
  "name": "creditInviteFn",
  "file": "operator/client-billing.functions",
  "method": "POST",
  "doc": "Зачесть месяц пригласившему: одна кнопка, один раз (отметка по settings.rev до платежа).",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/invites.server (creditInvite)",
  "input": "z.object({ botId }); где botId = z.string().uuid()"
 },
 {
  "name": "addPaymentFn",
  "file": "operator/client-billing.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/billing.server (addPayment)",
  "input": "z .object({ botId: z.string().uuid(), period_start: isoDate, period_end: isoDate, amount: z.number().nonnegative(), currency: z.string().trim().min(1).max(8), note: z.string().max(500).nullable(), }) .refine((v) => v.period_end >= v.period_start, { message: \"Конец периода раньше начала\" }); где botId = z.string().uuid(); isoDate = z.string().regex(/^\\d{4}-\\d{2}-\\d{2}$/, \"Дата в формате ГГГГ-ММ-ДД\")"
 },
 {
  "name": "deletePaymentFn",
  "file": "operator/client-billing.functions",
  "method": "POST",
  "doc": "",
  "hint": "Зовёт app/operator/billing.server (deletePayment)",
  "input": "z.object({ botId: z.string().uuid(), paymentId: z.string().uuid() }); где botId = z.string().uuid()"
 },
 {
  "name": "createInvoiceFn",
  "file": "operator/client-billing.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/billing.server (createInvoice)",
  "input": "z .object({ botId: z.string().uuid(), amount: z.number().positive(), currency: z.string().trim().min(1).max(8), note: z.string().max(500).nullable(), }); где botId = z.string().uuid()"
 },
 {
  "name": "invoiceActionFn",
  "file": "operator/client-billing.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/ai-topup.server (recreditAiTopup)",
  "input": "z .object({ id: z.string().uuid(), action: z.enum([\"confirm\", \"reject\", \"cancel\", \"recredit\"]), periodStart: isoDate.optional(), periodEnd: isoDate.optional(), reason: z.string().max(500).optional(), }); где isoDate = z.string().regex(/^\\d{4}-\\d{2}-\\d{2}$/, \"Дата в формате ГГГГ-ММ-ДД\")"
 },
 {
  "name": "invoiceProofUrlFn",
  "file": "operator/client-billing.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/billing.server (invoiceProofUrl)",
  "input": "z.object({ id: z.string().uuid() })"
 },
 {
  "name": "setOverduePolicyFn",
  "file": "operator/client-billing.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/billing.server (setOverduePolicy)",
  "input": "z .object({ botId: z.string().uuid(), on_overdue: z.enum([\"warn\", \"suspend\"]), warn_days_before: z.number().int().min(0).max(60), grace_days: z.number().int().min(0).max(60), }); где botId = z.string().uuid()"
 },
 {
  "name": "sweepSubscriptionsFn",
  "file": "operator/client-billing.functions",
  "method": "POST",
  "doc": "",
  "hint": "Зовёт app/operator/billing.server (sweepSubscriptions)",
  "input": ""
 },
 {
  "name": "setConsultantLimitsFn",
  "file": "operator/client-consultant.functions",
  "method": "POST",
  "doc": "Дневной предел ИИ-консультанта клиенту с большим потоком; null — общий предел.",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/operator.server (setConsultantLimits)",
  "input": "{ const n = (max: number, int: boolean) => (int ? z.number().int() : z.number()).min(0).max(max).nullable(); return z .object({ botId, limits: z .object({ dailyUsd: n(CONSULTANT_LIMIT_MAX.dailyUsd, false), dailyCalls: n(CONSULTANT_LIMIT_MAX.dailyCalls, true), dailyTests: n(CONSULTANT_LIMIT_MAX.dailyTests, true), }) .nullable(), }) .parse(d); }; где botId = z.string().uuid()"
 },
 {
  "name": "setConsultantSearchFn",
  "file": "operator/client-consultant.functions",
  "method": "POST",
  "doc": "Консультант ищет по каталогу инструментом — для больших каталогов.",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/operator.server (setConsultantSearch)",
  "input": "z.object({ botId, on: z.boolean() }); где botId = z.string().uuid()"
 },
 {
  "name": "setConsultantPlaybookFn",
  "file": "operator/client-consultant.functions",
  "method": "POST",
  "doc": "«Сценарий продавца v2»: короткий ответ и кнопка «Купить» вместо прайса и вопроса.",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/operator.server (setConsultantPlaybook)",
  "input": "z.object({ botId, on: z.boolean() }); где botId = z.string().uuid()"
 },
 {
  "name": "setConsultantCacheWarmFn",
  "file": "operator/client-consultant.functions",
  "method": "POST",
  "doc": "Прогрев кеша консультанта по прайсу: после 54 минут тишины — короткий вызов за счёт платформы.",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/operator.server (setConsultantCacheWarm)",
  "input": "z.object({ botId, on: z.boolean() }); где botId = z.string().uuid()"
 },
 {
  "name": "setConsultantPricelistFn",
  "file": "operator/client-consultant.functions",
  "method": "POST",
  "doc": "Консультант «по прайсу» (BOVI): прайс 1С, рубли по курсу банка, нерабочие часы.",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/operator.server (setConsultantPricelist)",
  "input": "z.object({ botId, on: z.boolean() }); где botId = z.string().uuid()"
 },
 {
  "name": "setConsultantPricelistOptionsFn",
  "file": "operator/client-consultant.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/operator.server (setConsultantPricelistOptions)",
  "input": "z .object({ botId, hours: z .object({ open: z.number().int().min(0).max(24), close: z.number().int().min(0).max(24) }) .nullable(), rateSource: z.enum([\"vtb\", \"finkaz\", \"manual\"]), rateUrl: z.string().max(200), }); где botId = z.string().uuid()"
 },
 {
  "name": "clientConsultantViewFn",
  "file": "operator/client-consultant.functions",
  "method": "GET",
  "doc": "Консультант по прайсу у оператора: сводка, модель и цена хода за 7 дней (null — выключен).",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/consultant-view.server (consultantOperatorView)",
  "input": "z.object({ botId }); где botId = z.string().uuid()"
 },
 {
  "name": "setConsultantModelFn",
  "file": "operator/client-consultant.functions",
  "method": "POST",
  "doc": "Модель консультанта по прайсу; \"\" — модель платформы. Список проверяет сервер.",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/consultant-view.server (setConsultantModel)",
  "input": "z.object({ botId, model: z.string().max(80) }); где botId = z.string().uuid()"
 },
 {
  "name": "setSmartSearchLimitFn",
  "file": "operator/client-consultant.functions",
  "method": "POST",
  "doc": "Дневной предел умного поиска клиента в долларах; null — общий предел.",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/operator.server (setSmartSearchLimit)",
  "input": "z.object({ botId, dailyUsd: z.number().min(0).max(SMART_SEARCH_USD_MAX).nullable() }); где botId = z.string().uuid()"
 },
 {
  "name": "clientNotesFn",
  "file": "operator/client-notes.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator; /operator/clients/$botId. Зовёт app/operator/client-notes.server (listClientNotes)",
  "input": "z.object({ botId }); где botId = z.string().uuid()"
 },
 {
  "name": "addClientNoteFn",
  "file": "operator/client-notes.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator; /operator/clients/$botId. Зовёт app/operator/client-notes.server (addClientNote)",
  "input": "z.object({ botId, text: z.string().max(4000) }); где botId = z.string().uuid()"
 },
 {
  "name": "deleteClientNoteFn",
  "file": "operator/client-notes.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator; /operator/clients/$botId. Зовёт app/operator/client-notes.server (deleteClientNote)",
  "input": "z.object({ botId, id: z.string().uuid() }); где botId = z.string().uuid()"
 },
 {
  "name": "addClientTaskFn",
  "file": "operator/client-notes.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator; /operator/clients/$botId. Зовёт app/operator/client-notes.server (addClientTask)",
  "input": "z.object({ botId, text: z.string().max(500), due: z.string().max(10) }); где botId = z.string().uuid()"
 },
 {
  "name": "closeClientTaskFn",
  "file": "operator/client-notes.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator; /operator/clients/$botId. Зовёт app/operator/client-notes.server (closeClientTask)",
  "input": "z.object({ botId, id: z.string().uuid() }); где botId = z.string().uuid()"
 },
 {
  "name": "todayTasksFn",
  "file": "operator/client-notes.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator; /operator/clients/$botId. Зовёт app/operator/client-notes.server (todayTasks)",
  "input": ""
 },
 {
  "name": "revenueFn",
  "file": "operator/client-plans.functions",
  "method": "GET",
  "doc": "Выручка платформы: MRR, пробные, просроченные, поступления по месяцам.",
  "hint": "Страница: /operator/revenue «Выручка». Зовёт app/operator/revenue.server (revenueReport)",
  "input": ""
 },
 {
  "name": "planFn",
  "file": "operator/client-plans.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/plans.server (getPlanView)",
  "input": "z.object({ botId }); где botId = z.string().uuid()"
 },
 {
  "name": "setPlanFn",
  "file": "operator/client-plans.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/plans.server (setPlan)",
  "input": "z .object({ botId, tier: z.enum([\"basic\", \"pro\", \"business\", \"custom\"]), period: z.enum(BILLING_PERIODS), addons: z.array(addonKey).max(BILLING_ADDONS.length), pro_channel: z.enum(PRO_CHANNELS).optional(), }); где botId = z.string().uuid(); addonKey = z.enum(BILLING_ADDONS)"
 },
 {
  "name": "planActionFn",
  "file": "operator/client-plans.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId",
  "input": "z.object({ botId, action: z.enum([\"adopt\", \"trial\"]) }); где botId = z.string().uuid()"
 },
 {
  "name": "extendTrialFn",
  "file": "operator/client-plans.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/plans.server (extendTrial)",
  "input": "z.object({ botId, days: z.number().int().min(1).max(30) }); где botId = z.string().uuid()"
 },
 {
  "name": "setAiQuotaFn",
  "file": "operator/client-plans.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/plans.server (setAiQuota)",
  "input": "z.object({ botId, receipt_checks: quota }); где botId = z.string().uuid(); quota = z.number().int().min(0).max(1_000_000).nullable().optional()"
 },
 {
  "name": "setContractTermsFn",
  "file": "operator/client-plans.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/plans.server (setContractTerms)",
  "input": "z .object({ botId, monthly_price: z.number().int().min(1).max(10_000_000).nullable(), waive_connection: z.boolean(), }); где botId = z.string().uuid()"
 },
 {
  "name": "planInvoicePreviewFn",
  "file": "operator/client-plans.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт core/tenant/resolve.server (tenantDirectory); app/operator/plans.server (planInvoiceQuote)",
  "input": "z.object({ botId, period: z.enum(BILLING_PERIODS), addonPrices }); где botId = z.string().uuid(); addonPrices = z .object({ whatsapp: z.number().min(0).optional(), instagram: z.number().min(0).optional() }) .default({})"
 },
 {
  "name": "createPlanInvoiceFn",
  "file": "operator/client-plans.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/plans.server (createPlanInvoice)",
  "input": "z.object({ botId, period: z.enum(BILLING_PERIODS), addonPrices }); где botId = z.string().uuid(); addonPrices = z .object({ whatsapp: z.number().min(0).optional(), instagram: z.number().min(0).optional() }) .default({})"
 },
 {
  "name": "payoutRequisitesFn",
  "file": "operator/client-plans.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/settings «Настройки платформы». Зовёт core/billing/invoice-check.server (payoutRecipient)",
  "input": ""
 },
 {
  "name": "setPayoutRequisitesFn",
  "file": "operator/client-plans.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/settings «Настройки платформы»",
  "input": "z .object({ requisites: z.string().max(2000), recipient: z.string().max(500), kaspiLink: z.string().max(500), })"
 },
 {
  "name": "commissionSwitchFn",
  "file": "operator/client-plans.functions",
  "method": "GET",
  "doc": "Общий выключатель комиссии: по умолчанию выключен.",
  "hint": "Страница: /operator/clients/$botId; /operator/settings «Настройки платформы». Зовёт app/operator/commission.server (commissionSwitchView)",
  "input": ""
 },
 {
  "name": "setCommissionSwitchFn",
  "file": "operator/client-plans.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId; /operator/settings «Настройки платформы». Зовёт app/operator/commission.server (switchCommission)",
  "input": "z.object({ enabled: z.boolean() })"
 },
 {
  "name": "setCommissionStartFn",
  "file": "operator/client-plans.functions",
  "method": "POST",
  "doc": "Дата начала комиссии клиента (`ГГГГ-ММ-ДД`); null — общая дата.",
  "hint": "Страница: /operator/clients/$botId; /operator/settings «Настройки платформы». Зовёт app/operator/commission.server (setCommissionStart)",
  "input": "z .object({ botId, start: z .string() .regex(/^\\d{4}-\\d{2}-\\d{2}$/) .refine((v) => !Number.isNaN(Date.parse(v)), \"Нет такой даты\") .nullable(), }); где botId = z.string().uuid()"
 },
 {
  "name": "adjustAiBalanceFn",
  "file": "operator/client-plans.functions",
  "method": "POST",
  "doc": "Ручная поправка баланса: + начислить, − снять; с записью в журнал баланса.",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/ai-balance.server (adjustAiBalance)",
  "input": "z .object({ botId, usd: z .number() .min(-1000) .max(1000) .refine((v) => v !== 0), note: z.string().max(200), }); где botId = z.string().uuid()"
 },
 {
  "name": "aiMarkupFn",
  "file": "operator/client-plans.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/settings «Настройки платформы». Зовёт app/operator/ai-balance.server (getAiMarkup)",
  "input": ""
 },
 {
  "name": "setAiMarkupFn",
  "file": "operator/client-plans.functions",
  "method": "POST",
  "doc": "Наценка на цену API для всех клиентов, %.",
  "hint": "Страница: /operator/settings «Настройки платформы». Зовёт app/operator/ai-balance.server (setAiMarkup)",
  "input": "z.object({ percent: z.number().min(0).max(500) })"
 },
 {
  "name": "listClientsFn",
  "file": "operator/clients.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator; /operator/broadcast «Сообщение владельцам»; /operator/bulk «Массовые действия». Зовёт app/operator/operator.server (listClients)",
  "input": ""
 },
 {
  "name": "getClientFn",
  "file": "operator/clients.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/migration.server (preflight); app/operator/ai-balance.server (aiBalanceView)",
  "input": "z.object({ botId }); где botId = z.string().uuid()"
 },
 {
  "name": "clientZernioInboxFn",
  "file": "operator/clients.functions",
  "method": "GET",
  "doc": "Последние входящие Instagram/WhatsApp клиента с итогом обработки.",
  "hint": "Страница: /operator/clients/$botId; /operator/settings «Настройки платформы». Зовёт app/operator/zernio-inbox.server (clientZernioInbox)",
  "input": "z.object({ botId }); где botId = z.string().uuid()"
 },
 {
  "name": "clientKnowledgeSourcesFn",
  "file": "operator/clients.functions",
  "method": "GET",
  "doc": "Строки базы знаний консультанта по всем клиентам — откуда перенести статьи.",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/knowledge-import.server (listKnowledgeSources)",
  "input": "z.object({ botId }); где botId = z.string().uuid()"
 },
 {
  "name": "importClientKnowledgeFn",
  "file": "operator/clients.functions",
  "method": "POST",
  "doc": "Перенести статьи выбранной строки в базу знаний этого клиента (источник не меняется).",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/knowledge-import.server (importKnowledgeFrom)",
  "input": "z.object({ botId, sourceBotId: botId }); где botId = z.string().uuid()"
 },
 {
  "name": "unmatchedZernioFn",
  "file": "operator/clients.functions",
  "method": "GET",
  "doc": "События, дошедшие до v2 без клиента (аккаунт не привязан или клиент на v1).",
  "hint": "Страница: /operator/clients/$botId; /operator/settings «Настройки платформы». Зовёт app/operator/zernio-inbox.server (unmatchedZernioEvents)",
  "input": ""
 },
 {
  "name": "updateClientMetaFn",
  "file": "operator/clients.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId; /operator/settings «Настройки платформы». Зовёт app/operator/operator.server (updateClientMeta)",
  "input": "z .object({ botId, name: z.string().min(1).max(120).optional(), vertical: vertical.optional(), ownerName: z.string().max(120).nullable().optional(), ownerContact: z.string().max(200).nullable().optional(), ownerTelegramId: z.number().int().nullable().optional(), notes: z.string().max(4000).nullable().optional(), pausedMessage: z.string().max(1000).nullable().optional(), tags: z.array(z.string().max(40)).max(20).optional(), }); где botId = z.string().uuid(); vertical = z.enum(VERTICAL_KEYS as [string, ...string[]])"
 },
 {
  "name": "setStatusFn",
  "file": "operator/clients.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/operator.server (setStatus)",
  "input": "z.object({ botId, status: z.enum([\"active\", \"paused\", \"suspended\"]) }); где botId = z.string().uuid()"
 },
 {
  "name": "setModuleFn",
  "file": "operator/clients.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/operator.server (setModule)",
  "input": "z.object({ botId, key: moduleKey, on: z.boolean() }); где botId = z.string().uuid(); moduleKey = z.enum(MODULE_KEYS as [string, ...string[]])"
 },
 {
  "name": "connectTelegramFn",
  "file": "operator/clients.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/operator.server (connectTelegram)",
  "input": "z .object({ botId, token: z.string().regex(/^\\d+:[\\w-]{30,}$/, \"Не похоже на токен BotFather\"), }); где botId = z.string().uuid()"
 },
 {
  "name": "connectVipBotOperatorFn",
  "file": "operator/clients.functions",
  "method": "POST",
  "doc": "Токен VIP-бота из карточки клиента: до переезда тоже — его требует проверка перед переездом, а в админку продавца v1-клиента не пускают. Вебхук VIP ставится только клиенту на v2 (ensureVipWebhook), у v1 его не забираем.",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/operator.server (connectVipBot)",
  "input": "z .object({ botId, token: z.string().regex(/^\\d+:[\\w-]{30,}$/, \"Не похоже на токен BotFather\"), }); где botId = z.string().uuid()"
 },
 {
  "name": "setServedByFn",
  "file": "operator/clients.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/operator.server (setServedBy)",
  "input": "z.object({ botId, servedBy: z.enum([\"v1\", \"v2\"]) }); где botId = z.string().uuid()"
 },
 {
  "name": "reinstallWebhookFn",
  "file": "operator/clients.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/operator.server (reinstallWebhook)",
  "input": "z.object({ botId }); где botId = z.string().uuid()"
 },
 {
  "name": "setAddressingFn",
  "file": "operator/clients.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/operator.server (setAddressing)",
  "input": "z .object({ botId, slug: z.string().regex(SHOP_SLUG_RE).nullable(), hosts: z.array(z.string().min(3).max(120)).max(10), }); где botId = z.string().uuid()"
 },
 {
  "name": "setZernioAccountsFn",
  "file": "operator/clients.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId; /operator/settings «Настройки платформы». Зовёт app/operator/operator.server (setZernioAccounts)",
  "input": "z.object({ botId, accountIds: z.array(z.string().min(1).max(80)).max(20) }); где botId = z.string().uuid()"
 },
 {
  "name": "disconnectZernioAccountFn",
  "file": "operator/clients.functions",
  "method": "POST",
  "doc": "Отключить аккаунт Instagram/WhatsApp клиента (то же, что кнопка в его админке).",
  "hint": "Страница: /admin/settings; /operator/clients/$botId; /operator/settings «Настройки платформы». Зовёт channels/zernio/connect.server (disconnectAccount); core/tenant/resolve.server (requireTenant); app/operator/operator.server (logEvent)",
  "input": "z.object({ botId, accountId: z.string().trim().min(1).max(100) }); где botId = z.string().uuid()"
 },
 {
  "name": "syncZernioFn",
  "file": "operator/clients.functions",
  "method": "POST",
  "doc": "Профиль Zernio клиента и сверка его аккаунтов — то же, что кнопка в админке продавца.",
  "hint": "Страница: /operator/clients/$botId; /operator/settings «Настройки платформы». Зовёт channels/zernio/connect.server (ensureTenantProfile, syncAccounts); core/tenant/resolve.server (requireTenant); app/operator/operator.server (logEvent)",
  "input": "z.object({ botId }); где botId = z.string().uuid()"
 },
 {
  "name": "adoptZernioProfileFn",
  "file": "operator/clients.functions",
  "method": "POST",
  "doc": "Профиль Zernio клиента из v1: записать его, а не создавать новый, и сверить аккаунты.",
  "hint": "Страница: /operator/clients/$botId; /operator/settings «Настройки платформы». Зовёт channels/zernio/connect.server (adoptTenantProfile); core/tenant/resolve.server (requireTenant); app/operator/operator.server (logEvent)",
  "input": "z .object({ botId, profileId: z .string() .trim() .regex(/^[A-Za-z0-9_-]{6,80}$/), }); где botId = z.string().uuid()"
 },
 {
  "name": "moveToSharedZernioFn",
  "file": "operator/clients.functions",
  "method": "POST",
  "doc": "Вернуть магазин с отдельного подключения Zernio в общий: перенос правил «комментарий → Direct» на аккаунт общего профиля (move-shared.server.ts). dryRun — только проверка, без записей.",
  "hint": "Страница: /operator/clients/$botId; /operator/settings «Настройки платформы». Зовёт channels/zernio/move-shared.server (moveTenantToSharedZernio); app/operator/operator.server (logEvent)",
  "input": "z.object({ botId, dryRun: z.boolean() }); где botId = z.string().uuid()"
 },
 {
  "name": "setAdminCredentialsFn",
  "file": "operator/clients.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/operator.server (setAdminCredentials)",
  "input": "z .object({ botId, username: z.string().regex(/^[a-z0-9_.-]{3,40}$/, \"латиница, цифры, точка, дефис\"), password: z.string().min(8).max(200), }); где botId = z.string().uuid()"
 },
 {
  "name": "createClientFn",
  "file": "operator/clients.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/new «Подключить клиента». Зовёт app/operator/operator.server (createClient)",
  "input": "z .object({ name: z.string().min(1).max(120), ownerId: z.string().regex(SHOP_SLUG_RE, \"латиница, цифры, точка, дефис, подчёркивание\"), vertical, ownerName: z.string().max(120).optional(), ownerContact: z.string().max(200).optional(), }); где vertical = z.enum(VERTICAL_KEYS as [string, ...string[]])"
 },
 {
  "name": "archiveClientFn",
  "file": "operator/clients.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/operator.server (archiveClient)",
  "input": "z.object({ botId }); где botId = z.string().uuid()"
 },
 {
  "name": "shopGroupFn",
  "file": "operator/clients.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/operator.server (shopGroupView)",
  "input": "z.object({ botId }); где botId = z.string().uuid()"
 },
 {
  "name": "linkShopsFn",
  "file": "operator/clients.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/operator.server (linkShops)",
  "input": "z.object({ botId, otherId: botId }); где botId = z.string().uuid()"
 },
 {
  "name": "unlinkShopFn",
  "file": "operator/clients.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/operator.server (unlinkShop)",
  "input": "z.object({ botId }); где botId = z.string().uuid()"
 },
 {
  "name": "diagnoseChannelFn",
  "file": "operator/diagnosis.functions",
  "method": "POST",
  "doc": "Диагностика канала клиента (О4). Начинается с requireOperator(); только чтение, клиентам и покупателям ничего не отправляет.",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/channel-diagnosis.server (diagnoseChannel)",
  "input": "z .object({ botId: z.string().uuid(), channel: z.enum([\"telegram\", \"instagram\", \"whatsapp\"]) })"
 },
 {
  "name": "leadsFn",
  "file": "operator/leads.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/leads «Лиды»",
  "input": ""
 },
 {
  "name": "addLeadFn",
  "file": "operator/leads.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/leads «Лиды». Зовёт app/operator/leads.server (addLead)",
  "input": "z .object({ businessName: z.string().max(200), niche: z.string().max(200), city: z.string().max(200), websiteUrl: z.string().max(400), instagramHandle: z.string().max(300), phone: z.string().max(60), email: z.string().max(200), signals: z.string().max(2000), })"
 },
 {
  "name": "setLeadStageFn",
  "file": "operator/leads.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/leads «Лиды». Зовёт app/operator/leads.server (setLeadStage)",
  "input": "z .object({ id: leadId, from: z.string().max(40), to: leadStage, lostReason: z.string().max(300).nullable().optional(), }); где leadId = z.string().uuid(); leadStage = z.enum(LEAD_STAGES)"
 },
 {
  "name": "saveLeadNoteFn",
  "file": "operator/leads.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/leads «Лиды». Зовёт app/operator/leads.server (saveLeadNote)",
  "input": "z .object({ id: leadId, notes: z.string().max(4000).nullable(), nextAction: z.string().max(300).nullable(), nextActionAt: z.string().datetime().nullable(), }); где leadId = z.string().uuid()"
 },
 {
  "name": "openShopFromLeadFn",
  "file": "operator/leads.functions",
  "method": "POST",
  "doc": "«Создать магазин» из заявки с площадки (В19): клиент по нише и тарифу заявки, шаблон ниши, лид — «Клиент».",
  "hint": "Страница: /operator/leads «Лиды». Зовёт app/operator/open-shop.server (openShopFromLead)",
  "input": "z.object({ id: leadId }); где leadId = z.string().uuid()"
 },
 {
  "name": "leadEventsFn",
  "file": "operator/leads.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/leads «Лиды». Зовёт app/operator/leads.server (listLeadEvents)",
  "input": "z.object({ id: leadId }); где leadId = z.string().uuid()"
 },
 {
  "name": "leadPipelineFn",
  "file": "operator/leads.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/leads «Лиды». Зовёт app/operator/leads-pipeline.server (getPipelineConfig)",
  "input": ""
 },
 {
  "name": "saveLeadPipelineFn",
  "file": "operator/leads.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/leads «Лиды». Зовёт app/operator/leads-pipeline.server (savePipelineConfig)",
  "input": "z .object({ enabled: z.boolean(), followUpDays: z.number().int().min(1).max(30), lostDays: z.number().int().min(3).max(120), })"
 },
 {
  "name": "scoreLeadFn",
  "file": "operator/leads.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/leads «Лиды». Зовёт app/operator/leads.server (scoreLead)",
  "input": "z.object({ id: leadId }); где leadId = z.string().uuid()"
 },
 {
  "name": "importLeadsFn",
  "file": "operator/leads.functions",
  "method": "POST",
  "doc": "Импорт лидов из CSV: ничего не отправляется, дубли отсекаются (leads.server importLeads).",
  "hint": "Страница: /operator/leads «Лиды». Зовёт app/operator/leads.server (importLeads)",
  "input": "z.object({ csv: z.string().max(400_000) })"
 },
 {
  "name": "huntLeadsFn",
  "file": "operator/leads.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/leads «Лиды». Зовёт app/operator/hunt.server (huntLeads)",
  "input": "z.object({ niche: z.string().max(200), city: z.string().max(200) })"
 },
 {
  "name": "draftLeadFn",
  "file": "operator/leads.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/leads «Лиды». Зовёт app/operator/leads.server (draftLead)",
  "input": "z.object({ id: leadId }); где leadId = z.string().uuid()"
 },
 {
  "name": "saveLeadDraftFn",
  "file": "operator/leads.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/leads «Лиды». Зовёт app/operator/leads.server (saveLeadDraft)",
  "input": "z.object({ id: leadId, draft: z.string().max(2000).nullable() }); где leadId = z.string().uuid()"
 },
 {
  "name": "markLeadContactedFn",
  "file": "operator/leads.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/leads «Лиды». Зовёт app/operator/leads.server (markLeadContacted)",
  "input": "z .object({ id: leadId, channel: z .string() .refine(isOutreachChannel) .transform((c) => c as OutreachChannel), }); где leadId = z.string().uuid()"
 },
 {
  "name": "marketCollectionsFn",
  "file": "operator/market-collections.functions",
  "method": "GET",
  "doc": "Подборки площадки (Л3): создаёт и правит только оператор. Продавцы и покупатели подборки только читают (главная площадки). Таблицы нет (миграция 22-2 не применена) — `ready: false`.",
  "hint": "Страница: /operator/market-collections «Подборки площадки». Зовёт core/marketplace/collections.server (operatorCollectionsView); core/marketplace/not-ready (MarketplaceNotReady)",
  "input": ""
 },
 {
  "name": "saveMarketCollectionFn",
  "file": "operator/market-collections.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/market-collections «Подборки площадки». Зовёт core/marketplace/collections.server (saveCollection)",
  "input": "z .object({ id: z.string().uuid().optional(), title: z.record(z.string().max(80)), items: z.array(itemInput).max(24), published: z.boolean(), position: z.number().int().min(0).max(10_000), rev: z.number().int().min(1).optional(), }); где itemInput = z.object({ shopId: z.string().uuid(), productId: z.string().uuid() })"
 },
 {
  "name": "deleteMarketCollectionFn",
  "file": "operator/market-collections.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/market-collections «Подборки площадки». Зовёт core/marketplace/collections.server (deleteCollection)",
  "input": "z.object({ id: z.string().uuid() })"
 },
 {
  "name": "searchCollectionItemsFn",
  "file": "operator/market-collections.functions",
  "method": "GET",
  "doc": "Поиск товаров площадки, чтобы положить их в подборку: тот же поиск, что у покупателей.",
  "hint": "Страница: /operator/market-collections «Подборки площадки». Зовёт core/marketplace/items.server (searchMarketItems)",
  "input": "z.object({ q: z.string().max(80) })"
 },
 {
  "name": "communityModFn",
  "file": "operator/moderation.functions",
  "method": "GET",
  "doc": "Сообщество авторов (core/community): оператор скрывает или блокирует автора.",
  "hint": "Страница: /operator/clients/$botId. Зовёт core/tenant/resolve.server (requireTenant); core/community/settings.server (communityView)",
  "input": "z.object({ botId }); где botId = z.string().uuid()"
 },
 {
  "name": "marketplaceModFn",
  "file": "operator/moderation.functions",
  "method": "GET",
  "doc": "Площадка FrogFlow (core/marketplace): оператор скрывает магазин с площадки.",
  "hint": "Страница: /operator/clients/$botId. Зовёт core/tenant/resolve.server (requireTenant); core/marketplace/settings.server (marketplaceView)",
  "input": "z.object({ botId }); где botId = z.string().uuid()"
 },
 {
  "name": "setMarketplaceHiddenFn",
  "file": "operator/moderation.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/operator.server (setMarketplaceHidden)",
  "input": "z.object({ botId, hidden: z.boolean(), reason: z.string().max(300) }); где botId = z.string().uuid()"
 },
 {
  "name": "setMarketplaceApprovedFn",
  "file": "operator/moderation.functions",
  "method": "POST",
  "doc": "Одобрить магазин для площадки или снять одобрение. `consent` — как получено согласие продавца; непустое — оператор заодно включает показ за продавца.",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/operator.server (setMarketplaceApproved)",
  "input": "z.object({ botId, approved: z.boolean(), consent: z.string().max(300) }); где botId = z.string().uuid()"
 },
 {
  "name": "setCommunityModFn",
  "file": "operator/moderation.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/operator.server (logEvent); core/community/settings.server (setCommunityMod)",
  "input": "z .object({ botId, status: z.enum([\"hidden\", \"blocked\"]).nullable(), reason: z.string().max(300), }); где botId = z.string().uuid()"
 },
 {
  "name": "communityReportsFn",
  "file": "operator/moderation.functions",
  "method": "GET",
  "doc": "Жалобы сообщества: список и решение «скрыть»/«отклонить» (core/community/moderation).",
  "hint": "Страница: /operator/community «Жалобы сообщества». Зовёт core/community/not-ready (orSoon); core/community/moderation.server (listOpenReports)",
  "input": "z.object({ offset: z.number().int().min(0).max(100_000).optional() })"
 },
 {
  "name": "resolveCommunityReportFn",
  "file": "operator/moderation.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/community «Жалобы сообщества». Зовёт core/community/moderation.server (resolveReport)",
  "input": "z.object({ id: z.string().uuid(), action: z.enum([\"hide\", \"dismiss\", \"restore\"]) })"
 },
 {
  "name": "marketReportsFn",
  "file": "operator/moderation.functions",
  "method": "GET",
  "doc": "Жалобы на магазины площадки (core/marketplace/report): список, «скрыть с площадки» или «отклонить».",
  "hint": "Страница: /operator/market-reports «Жалобы на магазины». Зовёт app/operator/market-reports.server (marketReportsView)",
  "input": "z.object({ offset: z.number().int().min(0).max(100_000).optional() })"
 },
 {
  "name": "resolveMarketReportFn",
  "file": "operator/moderation.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/market-reports «Жалобы на магазины». Зовёт app/operator/market-reports.server (resolveMarketReport)",
  "input": "z.object({ id: z.string().uuid(), action: z.enum([\"hide\", \"dismiss\"]) })"
 },
 {
  "name": "marketOverviewFn",
  "file": "operator/moderation.functions",
  "method": "GET",
  "doc": "Аналитика площадки за 30 дней (В20); null — таблицы ещё нет.",
  "hint": "Страница: /operator/market-stats «Аналитика площадки». Зовёт core/marketplace/analytics.server (marketOverview)",
  "input": ""
 },
 {
  "name": "newsListFn",
  "file": "operator/news.functions",
  "method": "GET",
  "doc": "Все новости, включая черновики и архив; null — раздел выключен (нет таблиц).",
  "hint": "Страница: /operator/news «Новости платформы». Зовёт app/operator/news.server (listNews)",
  "input": ""
 },
 {
  "name": "saveNewsFn",
  "file": "operator/news.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/news «Новости платформы». Зовёт app/operator/news.server (saveNews)",
  "input": "z .object({ id: z.string().uuid().nullable(), title: newsText, body: newsText, plans: z.array(z.enum([\"basic\", \"pro\", \"business\", \"custom\"])).max(4), action: z .discriminatedUnion(\"kind\", [ z.object({ kind: z.literal(\"module\"), module: z.string().max(60) }), z.object({ kind: z.literal(\"link\"), path: z.string().max(200) }), ]) .nullable() .default(null), pollOptions: newsText.partial().default({}), }); где newsText = z.object({ ru: z.string().max(10_000), kk: z.string().max(10_000).optional(), en: z.string().max(10_000).optional(), uz: z.string().max(10_000).optional(), })"
 },
 {
  "name": "newsStateFn",
  "file": "operator/news.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/news «Новости платформы». Зовёт app/operator/news.server (setNewsState)",
  "input": "z .object({ id: z.string().uuid(), action: z.enum([\"publish\", \"archive\", \"unarchive\"]) })"
 },
 {
  "name": "observerOverviewFn",
  "file": "operator/observer.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/observer «Наблюдатель». Зовёт app/observer/observer-view.server (observerOverview)",
  "input": ""
 },
 {
  "name": "setObserverFn",
  "file": "operator/observer.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/observer «Наблюдатель». Зовёт app/observer/observer-view.server (setObserver)",
  "input": "z .object({ botId: z.string().uuid(), enabled: z.boolean().optional(), cap: z.number().min(0).max(50).optional(), })"
 },
 {
  "name": "operatorAssistantStateFn",
  "file": "operator/operator-assistant.functions",
  "method": "GET",
  "doc": "Доступен ли помощник, расход за сегодня и предел в день.",
  "hint": "Страница: /operator; /operator/assistant. Зовёт app/operator/operator-assistant.server (operatorAssistantState)",
  "input": ""
 },
 {
  "name": "operatorAssistantAskFn",
  "file": "operator/operator-assistant.functions",
  "method": "POST",
  "doc": "Реплика оператора помощнику — потоком (шаги, текст, итог), как у магазина.",
  "hint": "Страница: /operator; /operator/assistant. Зовёт app/assistant/stream (assistantStream)",
  "input": "z .object({ text: z.string().trim().min(1).max(4000), history: z .array(z.object({ role: z.enum([\"user\", \"assistant\"]), text: z.string().max(8000) })) .max(40) .default([]), lang: z.enum([\"ru\", \"kk\", \"en\", \"uz\"]).default(\"ru\"), })"
 },
 {
  "name": "operatorAssistantYesFn",
  "file": "operator/operator-assistant.functions",
  "method": "POST",
  "doc": "«Да»/«Нет» под предложением помощника оператора.",
  "hint": "Страница: /operator; /operator/assistant. Зовёт app/operator/operator-assistant.server (answerOperatorProposal)",
  "input": "z.object({ id: z.string().min(1).max(120), yes: z.boolean() })"
 },
 {
  "name": "setOperatorAssistantLimitFn",
  "file": "operator/operator-assistant.functions",
  "method": "POST",
  "doc": "Предел расхода помощника оператора в день, $ (только руками оператора, не помощником).",
  "hint": "Страница: /operator; /operator/assistant. Зовёт app/operator/operator-assistant.server (setOperatorLimitUsd)",
  "input": "z.object({ usd: z.number().positive().max(200) })"
 },
 {
  "name": "setOperatorAssistantAutoOpenFn",
  "file": "operator/operator-assistant.functions",
  "method": "POST",
  "doc": "Открывать ли окно помощника само при входе в пульт.",
  "hint": "Страница: /operator; /operator/assistant. Зовёт app/operator/operator-assistant.server (setOperatorAutoOpen)",
  "input": "z.object({ on: z.boolean() })"
 },
 {
  "name": "operatorAssistantUndoFn",
  "file": "operator/operator-assistant.functions",
  "method": "POST",
  "doc": "«Отменить» под ответом помощника оператора (7 дней, один раз).",
  "hint": "Страница: /operator; /operator/assistant. Зовёт app/operator/operator-assistant.server (undoOperatorAction)",
  "input": "z.object({ id: z.string().min(1).max(120) })"
 },
 {
  "name": "operatorAssistantChatFn",
  "file": "operator/operator-assistant.functions",
  "method": "GET",
  "doc": "Разговор оператора с помощником с сервера: тот же на любом устройстве.",
  "hint": "Страница: /operator; /operator/assistant. Зовёт app/assistant/chat.server (loadOperatorChat)",
  "input": ""
 },
 {
  "name": "operatorAssistantChatSaveFn",
  "file": "operator/operator-assistant.functions",
  "method": "POST",
  "doc": "Сохранить разговор оператора после реплики; «Новый разговор» — пустой список.",
  "hint": "Страница: /operator; /operator/assistant. Зовёт app/assistant/chat.server (saveOperatorChat)",
  "input": "z.object({ msgs: z.array(z.unknown()).max(40) })"
 },
 {
  "name": "operatorLogin",
  "file": "operator/operator-auth.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/login. Зовёт app/auth/session.server (appSession); app/operator/credentials.server (verifyOperator, operatorStamp); app/operator/two-factor.server (verifySecondFactor)",
  "input": "z .object({ username: z.string().min(1), password: z.string().min(1), code: z.string().max(40).optional(), })"
 },
 {
  "name": "operatorLogout",
  "file": "operator/operator-auth.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator. Зовёт app/auth/session.server (appSession); app/auth/revocation.server (revokeSession)",
  "input": ""
 },
 {
  "name": "operatorCheck",
  "file": "operator/operator-auth.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator",
  "input": ""
 },
 {
  "name": "operatorCredentialsFn",
  "file": "operator/operator-auth.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/settings «Настройки платформы». Зовёт app/operator/credentials.server (operatorCredentialsSource)",
  "input": ""
 },
 {
  "name": "setOperatorCredentialsFn",
  "file": "operator/operator-auth.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/settings «Настройки платформы». Зовёт app/auth/session.server (appSession); app/operator/credentials.server (operatorStamp)",
  "input": "z .object({ currentPassword: z.string().min(1), username: z.string().min(3).max(40), password: z.string().min(10).max(200), })"
 },
 {
  "name": "twoFactorStatusFn",
  "file": "operator/operator-auth.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/settings «Настройки платформы». Зовёт app/operator/two-factor.server (twoFactorStatus)",
  "input": ""
 },
 {
  "name": "startTwoFactorFn",
  "file": "operator/operator-auth.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/settings «Настройки платформы». Зовёт app/operator/two-factor.server (startTwoFactorSetup)",
  "input": ""
 },
 {
  "name": "confirmTwoFactorFn",
  "file": "operator/operator-auth.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/settings «Настройки платформы». Зовёт app/auth/login-guard.server (clientIp, loginLocked, recordLogin); app/operator/two-factor.server (confirmTwoFactorSetup, BadSecondFactor)",
  "input": "z.object({ code: otpCode }); где otpCode = z.string().trim().min(6).max(40)"
 },
 {
  "name": "disableTwoFactorFn",
  "file": "operator/operator-auth.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/settings «Настройки платформы». Зовёт app/operator/two-factor.server (disableTwoFactor)",
  "input": "z.object({ code: otpCode }); где otpCode = z.string().trim().min(6).max(40)"
 },
 {
  "name": "regenerateBackupCodesFn",
  "file": "operator/operator-auth.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/settings «Настройки платформы». Зовёт app/operator/two-factor.server (regenerateBackupCodes)",
  "input": "z.object({ code: otpCode }); где otpCode = z.string().trim().min(6).max(40)"
 },
 {
  "name": "notifyOwnerFn",
  "file": "operator/owner-messages.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/operator.server (notifyOwner)",
  "input": "z .object({ botId, text: z.string().min(1).max(4000), template: z.enum([\"payment\", \"checkin\", \"feature\"]).nullable().optional(), }); где botId = z.string().uuid()"
 },
 {
  "name": "ownerMessageDraftFn",
  "file": "operator/owner-messages.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/operator.server (ownerMessageDraft)",
  "input": "z.object({ botId }); где botId = z.string().uuid()"
 },
 {
  "name": "ownerMessagesFn",
  "file": "operator/owner-messages.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/operator.server (listOwnerMessages)",
  "input": "z.object({ botId }); где botId = z.string().uuid()"
 },
 {
  "name": "moduleRequestsFn",
  "file": "operator/owner-messages.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/requests «Заявки на модули». Зовёт app/operator/operator.server (listModuleRequests)",
  "input": ""
 },
 {
  "name": "pendingRequestCountFn",
  "file": "operator/owner-messages.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator. Зовёт app/operator/operator.server (pendingModuleRequestCount)",
  "input": ""
 },
 {
  "name": "resolveModuleRequestFn",
  "file": "operator/owner-messages.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/requests «Заявки на модули». Зовёт app/operator/operator.server (resolveModuleRequest)",
  "input": "z.object({ id: z.string().uuid(), action: z.enum([\"enable\", \"dismiss\"]) })"
 },
 {
  "name": "ownerBroadcastsFn",
  "file": "operator/owner-messages.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/broadcast «Сообщение владельцам». Зовёт app/operator/operator.server (listOwnerBroadcasts)",
  "input": ""
 },
 {
  "name": "broadcastToOwnersFn",
  "file": "operator/owner-messages.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/broadcast «Сообщение владельцам». Зовёт app/operator/operator.server (broadcastToOwners)",
  "input": "z .object({ botIds: z.array(botId).min(1).max(500), text: z.string().trim().min(1).max(4000) }); где botId = z.string().uuid()"
 },
 {
  "name": "partnersFn",
  "file": "operator/partners.functions",
  "method": "GET",
  "doc": "Партнёрская программа агентств (core/partners): партнёры, их клиенты и комиссия.",
  "hint": "Страница: /operator/partners «Партнёры». Зовёт config/env (env); core/tenant/resolve.server (tenantDirectory); core/tenant/internal (isInternalTenant)",
  "input": ""
 },
 {
  "name": "savePartnerFn",
  "file": "operator/partners.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/partners «Партнёры». Зовёт app/operator/partners.server (savePartner)",
  "input": "z .object({ code: z.string().max(30), name: z.string().max(120), contact: z.string().max(200), percent: z.number().min(0).max(50), })"
 },
 {
  "name": "deletePartnerFn",
  "file": "operator/partners.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/partners «Партнёры». Зовёт app/operator/partners.server (deletePartner)",
  "input": "z.object({ code: z.string().max(30) })"
 },
 {
  "name": "setClientPartnerFn",
  "file": "operator/partners.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/partners «Партнёры». Зовёт app/operator/operator.server (logEvent); app/operator/partners.server (setClientPartner)",
  "input": "z.object({ botId, code: z.string().max(30).nullable() }); где botId = z.string().uuid()"
 },
 {
  "name": "allEventsFn",
  "file": "operator/platform.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/log «Журнал действий». Зовёт app/operator/operator.server (listAllEvents)",
  "input": "z .object({ botId: z.string().uuid().nullable().optional(), kind: z.string().max(40).nullable().optional(), who: z.enum([\"shop\", \"platform\"]).nullable().optional(), }) .parse(d ?? {}),; где botId = z.string().uuid()"
 },
 {
  "name": "preflightAllFn",
  "file": "operator/platform.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/migration «Переезд на v2». Зовёт app/operator/operator.server (preflightAll)",
  "input": ""
 },
 {
  "name": "setServedByBulkFn",
  "file": "operator/platform.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/migration «Переезд на v2». Зовёт app/operator/operator.server (setServedByBulk)",
  "input": "z.object({ botIds: z.array(botId).min(1).max(50) }); где botId = z.string().uuid()"
 },
 {
  "name": "cronStatusFn",
  "file": "operator/platform.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/crons «Кроны». Зовёт app/operator/cron-status.server (listCronStatus)",
  "input": ""
 },
 {
  "name": "runBulkFn",
  "file": "operator/platform.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/bulk «Массовые действия». Зовёт app/operator/bulk.server (runBulk)",
  "input": "z .object({ botIds: z.array(botId).min(1).max(1000), batchId: z.string().uuid(), confirmCount: z.string().max(10), action: z.discriminatedUnion(\"kind\", [ z.object({ kind: z.literal(\"message\"), text: z.string().max(5000) }), z.object({ kind: z.literal(\"extend\"), days: z.number().int() }), z.object({ kind: z.literal(\"module\"), module: z.string().max(60) }), ]), }); где botId = z.string().uuid()"
 },
 {
  "name": "platformHealthFn",
  "file": "operator/platform.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/health «Здоровье платформы». Зовёт app/operator/platform-health.server (platformHealth)",
  "input": ""
 },
 {
  "name": "operatorStampFn",
  "file": "operator/platform.functions",
  "method": "GET",
  "doc": "Отпечаток входящих — живое обновление обзора, заявок и лидов раз в полминуты.",
  "hint": "Страница: /operator/support «Поддержка». Зовёт app/operator/live.server (operatorStamp)",
  "input": ""
 },
 {
  "name": "alertChannelStatusFn",
  "file": "operator/platform.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/settings «Настройки платформы». Зовёт app/operator/health-alerts.server (alertChannelStatus)",
  "input": ""
 },
 {
  "name": "saveAlertChannelFn",
  "file": "operator/platform.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/settings «Настройки платформы». Зовёт app/operator/health-alerts.server (saveAlertChannel)",
  "input": "z.object({ token: z.string().max(200), chatId: z.string().max(40) })"
 },
 {
  "name": "clearAlertChannelFn",
  "file": "operator/platform.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/settings «Настройки платформы». Зовёт app/operator/health-alerts.server (clearAlertChannel)",
  "input": ""
 },
 {
  "name": "testAlertChannelFn",
  "file": "operator/platform.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/settings «Настройки платформы». Зовёт app/operator/health-alerts.server (testAlertChannel)",
  "input": ""
 },
 {
  "name": "v2WebhookStatusFn",
  "file": "operator/platform.functions",
  "method": "GET",
  "doc": "Вебхук v2 в Zernio: состояние (только чтение) и привязка к профилям клиентов на v2.",
  "hint": "Страница: /operator/settings «Настройки платформы». Зовёт channels/zernio/connect.server (v2WebhookStatus)",
  "input": ""
 },
 {
  "name": "syncV2WebhookFn",
  "file": "operator/platform.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/settings «Настройки платформы». Зовёт channels/zernio/connect.server (syncV2Webhook)",
  "input": ""
 },
 {
  "name": "healthHistoryFn",
  "file": "operator/platform.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/health.server (getHealthHistory)",
  "input": "z .object({ botId: z.string().uuid(), days: z.number().int().min(1).max(60).optional() }); где botId = z.string().uuid()"
 },
 {
  "name": "recordHealthNowFn",
  "file": "operator/platform.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/health.server (recordHealthSnapshots)",
  "input": "z.object({ botId: z.string().uuid() }); где botId = z.string().uuid()"
 },
 {
  "name": "sendTestErrorFn",
  "file": "operator/platform.functions",
  "method": "POST",
  "doc": "Пробная ошибка в Sentry — проверить, что SENTRY_DSN рабочий.",
  "hint": "Страница: /operator/settings «Настройки платформы». Зовёт lib/errors (sendTestError)",
  "input": ""
 },
 {
  "name": "receiptAuditInventoryFn",
  "file": "operator/platform.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/receipt-audit.server (receiptAuditInventory)",
  "input": "z.object({ botId }); где botId = z.string().uuid()"
 },
 {
  "name": "receiptAuditScanFn",
  "file": "operator/platform.functions",
  "method": "POST",
  "doc": "Один шаг прогона: следующий чек с новых к старым; ИИ — с ключа платформы.",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/receipt-audit.server (scanNextReceipt)",
  "input": "z .object({ botId, afterId: z.number().int().min(0), seenHashes: z .array( z.object({ hash: z.string().max(128), orderId: z.number().int(), displayNo: z.union([z.number(), z.string().max(32)]), }), ) .max(2000), }); где botId = z.string().uuid()"
 },
 {
  "name": "prodamusRateStateFn",
  "file": "operator/prodamus-rate.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/prodamus-rate.server (prodamusRateState)",
  "input": "z.object({ botId }); где botId = z.string().uuid()"
 },
 {
  "name": "setProdamusRateFn",
  "file": "operator/prodamus-rate.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/clients/$botId. Зовёт app/operator/prodamus-rate.server (setProdamusRate)",
  "input": "z.object({ botId, rate: z.string().max(20) }); где botId = z.string().uuid()"
 },
 {
  "name": "supportInboxFn",
  "file": "operator/support.functions",
  "method": "GET",
  "doc": "Входящие: незакрытые обращения всех клиентов; null — раздел выключен (нет таблиц).",
  "hint": "Страница: /operator; /operator/support «Поддержка». Зовёт app/operator/support.server (supportInbox)",
  "input": "z .object({ status: z.enum([\"new\", \"in_progress\", \"waiting_seller\", \"resolved\"]).optional(), label: z.string().trim().min(1).max(30).optional(), }) .default({})"
 },
 {
  "name": "supportStatusFn",
  "file": "operator/support.functions",
  "method": "POST",
  "doc": "Статус обращения вручную; смена пишется в журнал клиента.",
  "hint": "Страница: /operator/support «Поддержка». Зовёт app/operator/support.server (setThreadStatus)",
  "input": "z .object({ botId, status: z.enum([\"new\", \"in_progress\", \"waiting_seller\", \"resolved\"]), }); где botId = z.string().uuid()"
 },
 {
  "name": "supportLabelsFn",
  "file": "operator/support.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/support «Поддержка». Зовёт app/operator/support.server (setThreadLabels)",
  "input": "z.object({ botId, labels: z.array(z.string().max(60)).max(20) }); где botId = z.string().uuid()"
 },
 {
  "name": "supportNoteFn",
  "file": "operator/support.functions",
  "method": "POST",
  "doc": "Заметка оператора к обращению: продавцу не видна (таблица закрыта от его роли).",
  "hint": "Страница: /operator/support «Поддержка». Зовёт app/operator/support.server (saveThreadNote)",
  "input": "z .object({ botId, note: z.string().max(10_000), expectedAt: z.string().max(40).nullable() }); где botId = z.string().uuid()"
 },
 {
  "name": "supportConversationFn",
  "file": "operator/support.functions",
  "method": "GET",
  "doc": "",
  "hint": "Страница: /operator/support «Поддержка». Зовёт app/operator/support.server (supportConversation)",
  "input": "z.object({ botId }); где botId = z.string().uuid()"
 },
 {
  "name": "supportReplyFn",
  "file": "operator/support.functions",
  "method": "POST",
  "doc": "",
  "hint": "Страница: /operator/support «Поддержка». Зовёт app/admin/support-notify.server (notifySeller); app/operator/support.server (operatorReply)",
  "input": "z.object({ botId, body: z.string().max(10_000) }); где botId = z.string().uuid()"
 }
];

export const LOADERS: Record<string, () => Promise<Record<string, unknown>>> = {
  "admin/about.functions": () => import("@/app/admin/about.functions"),
  "admin/admin-auth.functions": () => import("@/app/admin/admin-auth.functions"),
  "admin/ai-balance.functions": () => import("@/app/admin/ai-balance.functions"),
  "admin/analytics.functions": () => import("@/app/admin/analytics.functions"),
  "admin/api-key.functions": () => import("@/app/admin/api-key.functions"),
  "admin/assistant.functions": () => import("@/app/admin/assistant.functions"),
  "admin/audit.functions": () => import("@/app/admin/audit.functions"),
  "admin/automsg-preview.functions": () => import("@/app/admin/automsg-preview.functions"),
  "admin/batch.functions": () => import("@/app/admin/batch.functions"),
  "admin/bot-look.functions": () => import("@/app/admin/bot-look.functions"),
  "admin/bot-preview.functions": () => import("@/app/admin/bot-preview.functions"),
  "admin/bot-texts.functions": () => import("@/app/admin/bot-texts.functions"),
  "admin/broadcasts.functions": () => import("@/app/admin/broadcasts.functions"),
  "admin/builder-ai.functions": () => import("@/app/admin/builder-ai.functions"),
  "admin/builder-clients.functions": () => import("@/app/admin/builder-clients.functions"),
  "admin/builder-links.functions": () => import("@/app/admin/builder-links.functions"),
  "admin/builder-rows.functions": () => import("@/app/admin/builder-rows.functions"),
  "admin/builder.functions": () => import("@/app/admin/builder.functions"),
  "admin/bundle.functions": () => import("@/app/admin/bundle.functions"),
  "admin/catalog.functions": () => import("@/app/admin/catalog.functions"),
  "admin/channels.functions": () => import("@/app/admin/channels.functions"),
  "admin/chat.functions": () => import("@/app/admin/chat.functions"),
  "admin/collections.functions": () => import("@/app/admin/collections.functions"),
  "admin/community-dm.functions": () => import("@/app/admin/community-dm.functions"),
  "admin/community-promos.functions": () => import("@/app/admin/community-promos.functions"),
  "admin/community.functions": () => import("@/app/admin/community.functions"),
  "admin/connections.functions": () => import("@/app/admin/connections.functions"),
  "admin/consultant-media.functions": () => import("@/app/admin/consultant-media.functions"),
  "admin/consultant-settings.functions": () => import("@/app/admin/consultant-settings.functions"),
  "admin/consultant.functions": () => import("@/app/admin/consultant.functions"),
  "admin/cost.functions": () => import("@/app/admin/cost.functions"),
  "admin/courses.functions": () => import("@/app/admin/courses.functions"),
  "admin/crm.functions": () => import("@/app/admin/crm.functions"),
  "admin/customers.functions": () => import("@/app/admin/customers.functions"),
  "admin/delivery-zones.functions": () => import("@/app/admin/delivery-zones.functions"),
  "admin/design.functions": () => import("@/app/admin/design.functions"),
  "admin/free-delivery.functions": () => import("@/app/admin/free-delivery.functions"),
  "admin/funnel.functions": () => import("@/app/admin/funnel.functions"),
  "admin/gift-wrap.functions": () => import("@/app/admin/gift-wrap.functions"),
  "admin/giveaways.functions": () => import("@/app/admin/giveaways.functions"),
  "admin/grade-subs.functions": () => import("@/app/admin/grade-subs.functions"),
  "admin/helpdesk.functions": () => import("@/app/admin/helpdesk.functions"),
  "admin/homework.functions": () => import("@/app/admin/homework.functions"),
  "admin/instagram.functions": () => import("@/app/admin/instagram.functions"),
  "admin/loyalty.functions": () => import("@/app/admin/loyalty.functions"),
  "admin/marketplace.functions": () => import("@/app/admin/marketplace.functions"),
  "admin/min-order.functions": () => import("@/app/admin/min-order.functions"),
  "admin/news.functions": () => import("@/app/admin/news.functions"),
  "admin/notifications.functions": () => import("@/app/admin/notifications.functions"),
  "admin/notify.functions": () => import("@/app/admin/notify.functions"),
  "admin/offers.functions": () => import("@/app/admin/offers.functions"),
  "admin/onboarding.functions": () => import("@/app/admin/onboarding.functions"),
  "admin/orders.functions": () => import("@/app/admin/orders.functions"),
  "admin/pipeline.functions": () => import("@/app/admin/pipeline.functions"),
  "admin/plan.functions": () => import("@/app/admin/plan.functions"),
  "admin/posts.functions": () => import("@/app/admin/posts.functions"),
  "admin/pricelist.functions": () => import("@/app/admin/pricelist.functions"),
  "admin/products.functions": () => import("@/app/admin/products.functions"),
  "admin/promos.functions": () => import("@/app/admin/promos.functions"),
  "admin/push.functions": () => import("@/app/admin/push.functions"),
  "admin/quiz.functions": () => import("@/app/admin/quiz.functions"),
  "admin/reports.functions": () => import("@/app/admin/reports.functions"),
  "admin/reviews.functions": () => import("@/app/admin/reviews.functions"),
  "admin/sales-analytics.functions": () => import("@/app/admin/sales-analytics.functions"),
  "admin/segments.functions": () => import("@/app/admin/segments.functions"),
  "admin/settings.functions": () => import("@/app/admin/settings.functions"),
  "admin/share.functions": () => import("@/app/admin/share.functions"),
  "admin/shop-assistant.functions": () => import("@/app/admin/shop-assistant.functions"),
  "admin/shop.functions": () => import("@/app/admin/shop.functions"),
  "admin/stock-reports.functions": () => import("@/app/admin/stock-reports.functions"),
  "admin/stock-requests.functions": () => import("@/app/admin/stock-requests.functions"),
  "admin/support.functions": () => import("@/app/admin/support.functions"),
  "admin/team-invite.functions": () => import("@/app/admin/team-invite.functions"),
  "admin/team.functions": () => import("@/app/admin/team.functions"),
  "admin/todos.functions": () => import("@/app/admin/todos.functions"),
  "admin/upload-thumb.functions": () => import("@/app/admin/upload-thumb.functions"),
  "admin/upsell.functions": () => import("@/app/admin/upsell.functions"),
  "admin/vip.functions": () => import("@/app/admin/vip.functions"),
  "admin/warehouse.functions": () => import("@/app/admin/warehouse.functions"),
  "admin/winback.functions": () => import("@/app/admin/winback.functions"),
  "admin/workspace.functions": () => import("@/app/admin/workspace.functions"),
  "operator/apipay-partner.functions": () => import("@/app/operator/apipay-partner.functions"),
  "operator/client-billing.functions": () => import("@/app/operator/client-billing.functions"),
  "operator/client-consultant.functions": () => import("@/app/operator/client-consultant.functions"),
  "operator/client-notes.functions": () => import("@/app/operator/client-notes.functions"),
  "operator/client-plans.functions": () => import("@/app/operator/client-plans.functions"),
  "operator/clients.functions": () => import("@/app/operator/clients.functions"),
  "operator/diagnosis.functions": () => import("@/app/operator/diagnosis.functions"),
  "operator/leads.functions": () => import("@/app/operator/leads.functions"),
  "operator/market-collections.functions": () => import("@/app/operator/market-collections.functions"),
  "operator/moderation.functions": () => import("@/app/operator/moderation.functions"),
  "operator/news.functions": () => import("@/app/operator/news.functions"),
  "operator/observer.functions": () => import("@/app/operator/observer.functions"),
  "operator/operator-assistant.functions": () => import("@/app/operator/operator-assistant.functions"),
  "operator/operator-auth.functions": () => import("@/app/operator/operator-auth.functions"),
  "operator/owner-messages.functions": () => import("@/app/operator/owner-messages.functions"),
  "operator/partners.functions": () => import("@/app/operator/partners.functions"),
  "operator/platform.functions": () => import("@/app/operator/platform.functions"),
  "operator/prodamus-rate.functions": () => import("@/app/operator/prodamus-rate.functions"),
  "operator/support.functions": () => import("@/app/operator/support.functions"),
};
