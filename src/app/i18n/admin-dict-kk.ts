/** Перевод словаря админки продавца (kk) — грузится отдельным чанком. */
import type { Dict } from "./admin-dict-ru";
import { kk as settings } from "./admin/settings";
import { kk as broadcasts } from "./admin/broadcasts";
import { kk as instagram } from "./admin/instagram";
import { kk as vip } from "./admin/vip";
import { kk as shop4Bulk } from "./admin/shop4-bulk";
import { kk as topics } from "./admin/topics";
import { kk as aiBalance } from "./admin/ai-balance";
import { kk as aiWindow } from "./admin/assistant-window";
import { kk as product } from "./admin/product";
import { kk as discounts } from "./admin/discounts";
import { kk as consultant } from "./admin/consultant";
import { kk as schoolFunnel } from "./admin/school-funnel";
import { kk as giveaways } from "./admin/giveaways";
import { kk as pricelist } from "./admin/pricelist";
import { kk as workspace } from "./admin/workspace";
import { kk as homework } from "./admin/homework";
import { kk as school4 } from "./admin/school4";
import { kk as courseWizard } from "./admin/course-wizard";
import { kk as courseLanding } from "./admin/course-landing";
import { kk as analytics } from "./admin/analytics";
import { kk as chat } from "./admin/chat";
import { kk as outbox } from "./admin/outbox";
import { kk as crmLog } from "./admin/crm-log";
import { kk as apiUse } from "./admin/api-use";
import { kk as freeDelivery } from "./admin/free-delivery";
import { kk as productList } from "./admin/product-list";
import { kk as audit } from "./admin/audit";
import { kk as posts } from "./admin/posts";
import { kk as quiz } from "./admin/quiz";
import { kk as builder } from "./admin/builder";
import { kk as reviews } from "./admin/reviews";
import { kk as botLook } from "./admin/bot-look";
import { kk as gradeSubs } from "./admin/grade-subs";
import { kk as botPreview } from "./admin/bot-preview";
import { kk as botTexts } from "./admin/bot-texts";
import { kk as chatReason } from "./admin/chat-reason";
import { kk as tickets } from "./admin/tickets";
import { kk as customer } from "./admin/customer";
import { kk as pipeline } from "./admin/pipeline";
import { kk as warehouse } from "./admin/warehouse";
import { kk as shop18Requests } from "./admin/shop18-requests";
import { kk as shop18Stale } from "./admin/shop18-stale";
import { kk as shop19Today } from "./admin/shop19-today";
import { kk as shop19Launch } from "./admin/shop19-launch";
import { kk as shop19Collections } from "./admin/shop19-collections";
import { kk as shop19Bell } from "./admin/shop19-bell";
import { kk as shop19Settings } from "./admin/shop19-settings";
import { kk as shop19Reports } from "./admin/shop19-reports";
import { kk as shop21Home } from "./admin/shop21-home";
import { kk as shop22RWeek } from "./admin/shop22-r-week";
import { kk as shop22RShare } from "./admin/shop22-r-share";
import { kk as shop22RTrial } from "./admin/shop22-r-trial";
import { kk as shop22RKinds } from "./admin/shop22-r-kinds";
import { kk as shop22R } from "./admin/shop22-r";
import { kk as kaspiInvoice } from "./admin/kaspi-invoice";
import { kk as shop22Growth } from "./admin/shop22-growth";
import { kk as shop19Segments } from "./admin/shop19-segments";
import { kk as shop19Orders } from "./admin/shop19-orders";
import { kk as shop19Order } from "./admin/shop19-order";
import { kk as shop21ZOrders } from "./admin/shop21-z-orders";
import { kk as shop22XTracking } from "./admin/shop22-x-tracking";
import { kk as shop19States } from "./admin/shop19-states";
import { kk as shop19Search } from "./admin/shop19-search";
import { kk as shop18Forecast } from "./admin/shop18-forecast";
import { kk as help } from "./admin/help";
import { kk as news } from "./admin/news";
import { kk as support } from "./admin/support";
import { kk as takeout } from "./admin/takeout";
import { kk as invites } from "./admin/invites";
import { kk as wizard } from "./admin/wizard";
import { kk as commission } from "./admin/commission";
import { kk as shop4Stock } from "./admin/shop4-stock";
import { kk as shop18Bundles } from "./admin/shop18-bundles";
import { kk as community } from "./admin/community";
import { kk as shop19VAbout } from "./admin/shop19-v-about";
import { kk as shop19VDesign } from "./admin/shop19-v-design";
import { kk as shop19VMarket } from "./admin/shop19-v-market";
import { kk as communityDm } from "./admin/community-dm";
import { kk as communityPromos } from "./admin/community-promos";
import { kk as communityAuthor } from "./admin/community-author";
import { kk as marketAnalytics } from "./admin/market-analytics";
import { kk as physical } from "./admin/physical";
import { kk as refund } from "./admin/refund";
import { kk as igImport } from "./admin/ig-import";
import { kk as deletion } from "./admin/deletion";
import { kk as plan } from "./admin/plan";
import { kk as sheet } from "./admin/sheet";
import { kk as shop4MinOrder } from "./admin/shop4-minorder";
import { kk as similar } from "./admin/similar";
import { kk as schoolQuiz } from "./admin/school-quiz";
import { kk as schoolTutor } from "./admin/school-tutor";
import { kk as errorsCore } from "./admin/errors-core";
import { kk as errorsVip } from "./admin/errors-vip";
import { kk as shop4 } from "./admin/shop4";
import { kk as errorsAdmin } from "./admin/errors-admin";
import { kk as schoolCohort } from "./admin/school-cohort";
import { kk as schoolLive } from "./admin/school-live";
import { kk as catalog } from "./admin/catalog";
import { kk as schoolTasks } from "./admin/school-tasks";
import { kk as cost } from "./admin/cost";

const baseKk: Dict = {
  "nav.assistant": "✨ ЖИ-көмекші",
  "nav.overview": "Шолу",
  "nav.orders": "Тапсырыстар",
  "nav.analytics": "Аналитика",
  "nav.courses": "Курстар",
  "nav.students": "Оқушылар",
  "nav.products": "Тауарлар",
  "nav.categories": "Санаттар",
  "nav.customers": "Сатып алушылар",
  "nav.chat": "Кіріс хаттар",
  "nav.discounts": "Жеңілдіктер",
  "nav.broadcasts": "Хабарламалар",
  "nav.consultant": "ЖИ-кеңесші",
  "nav.instagram": "Instagram",
  "nav.vip": "VIP-жазылымдар",
  "nav.aiBalance": "ЖИ-баланс",
  "nav.settingsPhysical": "Төлем және жеткізу",
  "nav.settings": "Төлем және баптаулар",
  "nav.modules": "Модульдер",
  "nav.undelivered": "Жеткізілмеді",
  "nav.quiz": "Квиз-таңдау",
  "nav.botPreview": "Ботты алдын ала қарау",
  "nav.reviews": "Пікірлер",
  "nav.tickets": "Өтініштер",
  "nav.pipeline": "Воронка",
  "nav.logout": "Шығу",
  "nav.paused": "кідіріс",
  "nav.theme.dark": "☾ Қараңғы",
  "nav.theme.light": "☀︎ Ашық",
  "nav.language": "Панель тілі",
  "nav.shop": "Дүкен",
  "nav.groupSales": "Сатылым",
  "nav.groupCatalog": "Каталог",
  "nav.groupMarketing": "Маркетинг",
  "nav.groupAnalytics": "Талдау",
  "nav.groupSettings": "Баптаулар",
  "nav.groupLearning": "Оқыту",
  "nav.giveaways": "Ұтыс ойындары",
  "nav.more": "Тағы",
  "nav.moreTitle": "Барлық бөлімдер",
  "nav.close": "Жабу",
  "nav.mainMenu": "Негізгі мәзір",
  "nav.bottomBar": "Басты бөлімдер",
  "role.owner": "иесі",
  "role.admin": "әкімші",
  "role.manager": "менеджер",
  "role.viewer": "қарау",
  "role.accountant": "бухгалтер",
  "common.search": "Іздеу",
  "common.save": "Сақтау",
  "common.cancel": "Болдырмау",
  "common.edit": "Өзгерту",
  "common.delete": "Жою",
  "common.close": "Жабу",
  "common.filters": "Сүзгілер",
  "common.hide": "Жасыру",
  "common.all": "Барлығы",
  "common.yes": "иә",
  "common.no": "жоқ",
  "common.total": "Барлығы",
  "common.none": "—",
  "common.exportExcel": "Excel-ге жүктеу",
  "common.downloadCsv": "CSV жүктеу",
  "login.title": "Дүкен панеліне кіру",
  "login.subtitle":
    "Дүкеніңіздің тапсырыстары, тауарлары, сатып алушылары, хабарламалары мен аналитикасы. Тіркелген кезде қойған логин мен құпиясөзді енгізіңіз.",
  "login.username": "Логин",
  "login.usernamePlaceholder": "дүкен логині",
  "login.password": "Құпиясөз",
  "login.wrong":
    "Логин немесе құпиясөз қате. Бірнеше сәтсіз әрекеттен кейін кіру 15 минутқа бұғатталады.",
  "login.busy": "Кіріп жатырмыз…",
  "login.submit": "Кіру",
  "login.noShop": "Дүкеніңіз әлі жоқ па?",
  "login.signup": "Бес минутта тіркелу",
  "login.forgot": "Құпиясөзді ұмыттыңыз ба — FrogFlow қолдау қызметіне жазыңыз, жаңасын береміз.",
  "palette.placeholder": "Тапсырыс, сатып алушы, тауар немесе бөлім…",
  "palette.empty": "Ештеңе табылмады",
  "palette.product": "тауар",
  "palette.hint": "↑↓ — таңдау, Enter — ашу, Esc — жабу · ⌘K / Ctrl+K",
  "login.tg.button": "Telegram арқылы кіру",
  "login.tg.hint": "Дүкен логинін енгізіңіз — дүкен боты иесіне кіру сілтемесін жібереді.",
  "login.tg.send": "Сілтеме жіберу",
  "login.tg.limited":
    "Сілтеме жіберілген: дүкен ботын тексеріңіз. Жаңасын кейінірек, бір сағат ішінде сұрауға болады.",
  "login.tg.sent":
    "Логин дұрыс болса және иесінің Telegram-ы дүкенге байланған болса, сілтеме ботта. Ол 10 минут жарамды.",
  "login.tg.title": "Дүкен панеліне кіру",
  "login.tg.enter": "Панельге кіру",
  "login.tg.expired":
    "Сілтеменің мерзімі өтті немесе ол пайдаланылған. Кіру бетінде жаңасын сұраңыз.",
  "overview.title": "Шолу",
  "overview.steps": "Алғашқы қадамдар",
  "overview.stepsOf": "{total} ішінен {done}",
  "overview.stepsIntro": "Осы қадамдардан кейін дүкен өзі сатады. Қалғанын кейін баптауға болады.",
  "overview.step.telegram": "Telegram-да ботты қосу",
  "overview.step.telegramHint":
    "@BotFather-де бот жасап, токенді баптауларға қойыңыз — дүкен бірден жұмыс істейді.",
  "overview.step.products": "Алғашқы тауарды қосу",
  "overview.template.title": "Өз салаңыздың үлгілерінен бастау",
  "overview.template.hint":
    "Санаттар мен бірнеше жасырын тауар үлгісін қосамыз. Сатып алушылар оларды көрмейді: фото, баға мен мәтінді ауыстырып, қосыңыз.",
  "overview.template.apply": "Үлгілерді қосу",
  "overview.starter.banner":
    "Бұл — үлгілер: карточканың қалай көрінетінін қараңыз. Сатып алушылар оларды көрмейді: суретті, бағаны және мәтінді өзгертіп, өзіңіздікін қосыңыз.",
  "overview.starter.open": "Тауарларды ашу",
  "overview.starter.remove": "Үлгілерді алып тастау",
  "overview.step.productsHint":
    "Атауы, бағасы, фотосы; цифрлық материал үшін — сатып алушы алатын файл.",
  "overview.step.payment": "Төлемді қалай қабылдайтыныңызды көрсету",
  "overview.step.paymentHint":
    "Елдер бойынша аудару деректемелері немесе Robokassa арқылы картамен төлеу.",
  "overview.step.notifications": "Тапсырыстар мен чектерді қайда жіберу",
  "overview.step.notificationsHint":
    "Хабарландыру баптауларындағы Telegram-id: бот әр жаңа тапсырысты «растау» және «қабылдамау» түймелерімен жібереді. Өз id-іңізді бот /id командасымен айтады.",
  "overview.step.legal": "Сатушы деректемелерін толтыру",
  "overview.step.legalHint":
    "Оферта мен деректемелер сатып алушыға ботта және витринада көрсетіледі — бұл сенім және заң.",
  "overview.step.firstOrder": "Өзіңізге сынақ тапсырысы жасау",
  "overview.step.firstOrderHint":
    "Ботты ашып, тауарды себетке салыңыз, рәсімдеп, кез келген чек жіберіңіз — тапсырыс осында пайда болып, сатып алушының бүкіл жолын көресіз.",
  "overview.next": "Келесі қадам",
  "overview.testOrder.open": "Өзіңізге сынақ тапсырыс",
  "overview.testOrder.how":
    "Ботыңыз тауар карточкасында ашылады. Тапсырысты рәсімдеп, чектің орнына кез келген скриншот жіберіңіз, содан кейін осы жерде, «Тапсырыстарда» растаңыз — бот сізге сатып алушыға сияқты жібереді.",
  "overview.testOrder.needTelegram": "Алдымен ботты қосыңыз — сынақ тапсырыс сонда жасалады.",
  "overview.testOrder.needProducts":
    "Алдымен кемінде бір тауарды қосыңыз — сынақ тапсырысты сонымен жасайсыз.",
  "overview.moved.title": "Сіз FrogFlow-тың жаңа панеліндесіз",
  "overview.moved.intro":
    "Тапсырыстар, тауарлар, сатып алушылар мен баптаулар көшірілді, сатып алушылардағы бот сол күйі. Үш нәрсені тексеріп, өзіңізге сынақ тапсырыс жасаңыз.",
  "overview.moved.where": "Не қайда енді",
  "overview.moved.from.orders": "Тапсырыстар",
  "overview.moved.from.catalog": "Санаттар мен тауарлар",
  "overview.moved.from.payment": "Деректемелер, Robokassa, жеткізу аймақтары",
  "overview.moved.from.promo": "Промокодтар мен сертификаттар",
  "overview.moved.from.broadcast": "Хабарлама тарату",
  "overview.moved.from.chat": "Менеджермен чат",
  "overview.moved.from.blocked": "Бұғаттау",
  "overview.moved.from.instagram": "Instagram: пікірлерге жауап (қосу — баптауларда)",
  "overview.moved.from.whatsapp": "WhatsApp: аккаунт және бот",
  "overview.moved.from.vip": "VIP-топ",
  "overview.moved.from.settings": "Баптаулар: хабарламалар, дүкен, бот",
  "overview.moved.check": "Алғашқы тапсырыстарға дейін тексеріңіз",
  "overview.moved.introNoSales":
    "Сатып алушылар, кеңесші мен баптаулар көшірілді, сатып алушылардағы бот сол күйі. Екі нәрсені тексеріңіз.",
  "overview.moved.checkNoSales": "Алғашқы сұрақтарға дейін тексеріңіз",
  "overview.moved.check.payment": "Елдер бойынша төлем деректемелері — бұрынғы панельдегідей.",
  "overview.moved.check.texts":
    "Бот мәтіндері: атауы, сатып алушыға нұсқаулық, беру хабарламасының соңы. Сатып алушыға қалай көрінетінін — «Ботты алдын ала қарау» бөлімінде.",
  "overview.moved.check.chat":
    "Растау чаты: жаңа тапсырыстар мен чектерді кім алады (хабарламаларға арналған Telegram ID).",
  "overview.moved.open": "Ашу",
  "overview.moved.done": "Бәрін тексердім, жасыру",
  "overview.storefront": "Дүкен витринасы:",
  "overview.bot": "бот:",
  "overview.attention": "Әрекет қажет",
  "overview.attentionHint": "тексерудегі чектер мен дайын тапсырыстар",
  "overview.revenue30": "30 күндегі түсім",
  "overview.paidOrders": "{n} төленген тапсырыс",
  "overview.productsOnSale": "Сатылымдағы тауарлар",
  "overview.customers": "Сатып алушылар",
  "overview.recentOrders": "Соңғы тапсырыстар",
  "overview.allOrders": "барлық тапсырыстар",
  "overview.noOrders": "Тапсырыстар әзірге жоқ.",
  "overview.byStatus": "Тапсырыстар мәртебе бойынша",
  "orders.title": "Тапсырыстар",
  "orders.tab.awaiting_confirmation": "Чек тексеруде",
  "orders.tab.awaiting_payment": "Төлем күтуде",
  "orders.tab.accepted": "Жұмыста",
  "orders.tab.ready": "Дайын",
  "orders.tab.delivered": "Берілді",
  "orders.tab.rejected": "Қабылданбады",
  "orders.searchPlaceholder": "№, аты, телефон",
  "orders.empty": "Тапсырыстар жоқ.",
  "orders.col.no": "№",
  "orders.col.customer": "Сатып алушы",
  "orders.col.items": "Құрамы",
  "orders.col.total": "Сома",
  "orders.col.status": "Мәртебе",
  "orders.col.channel": "Арна",
  "orders.col.when": "Қашан",
  "orders.export.from": "Басталу күні",
  "orders.export.to": "Аяқталу күні (қоса)",
  "orders.export.hint": "Күнсіз — барлық тапсырыстар. Файл Excel және Google Кестелерде ашылады.",
  "orders.export.payments": "Төлемдер (CSV)",
  "orders.export.paymentsHint":
    "Кезеңдегі әр төлем бір жолда, төлем күні бойынша. Сатып алушылардың байланыстарынсыз — бухгалтерге. Кірмейді: түбіртексіз берілгендер, 28.09.2026 дейінгі физикалық тапсырыстардың онлайн төлемдері және 180 күннен ескі тапсырыстар.",
  "orders.export.all": "Барлық деректер (ZIP)",
  "orders.export.allHint":
    "Тапсырыстар, олардың позициялары, сатып алушылар және каталог бір архивте.",
  "orders.status.awaiting_payment": "төлем күтуде",
  "orders.status.awaiting_confirmation": "чек тексеруде",
  "orders.status.delivering": "беріліп жатыр",
  "orders.status.delivered": "берілді",
  "orders.status.paid": "төленді",
  "orders.status.accepted": "қабылданды",
  "orders.status.in_production": "дайындалуда",
  "orders.status.ready": "дайын",
  "orders.status.rejected": "қабылданбады",
  "orders.status.cancelled": "болдырылмады",
  "order.title": "Тапсырыс #{no}",
  "order.origin": "Тапсырыс көзі",
  "order.origin.why": "Бот неге бұлай жауап берді",
  "order.platformWeb": "сайттан · байланыстар тексерілмеген",
  "order.physical": "физикалық",
  "order.digital": "цифрлық",
  "order.acceptPhysical": "✅ Тапсырысты қабылдау",
  "order.confirmDeliver": "✅ Растау және беру",
  "order.toProduction": "→ Өндіріске",
  "order.toReady": "→ Дайын",
  "order.toDelivered": "→ Берілді",
  "order.toShipped": "→ Жөнелтілді",
  "order.stepBack": "← Бір қадам артқа",
  "order.remind": "⏰ Төлем туралы еске салу",
  "order.copyLink": "🔗 Тапсырыс сілтемесін көшіру",
  "order.linkCopied": "Сілтеме көшірілді",
  "order.reject": "Қабылдамау",
  "order.rejectConfirm": "Тапсырысты қабылдамайсыз ба? Сатып алушы хабарлама алады.",
  "order.customer": "Сатып алушы",
  "order.name": "Аты",
  "order.phone": "Телефон",
  "order.email": "Пошта",
  "order.country": "Ел",
  "order.fulfillment": "Алу тәсілі",
  "order.delivery": "🚚 Жеткізу",
  "order.pickup": "🏠 Өзі алып кету",
  "order.items": "Құрамы",
  "order.files": "файлдар: {langs}",
  "order.noFiles": "жоқ",
  "order.discount": "Жеңілдік: {sum}",
  "order.proof": "Төлем чегі",
  "order.openPdf": "PDF ашу",
  "order.balanceProof": "Қалған сомаға чек",
  "order.balanceReject": "Қалған сома чегін қабылдамау",
  "order.balancePendingNote":
    "Сатып алушы қалған сомаға чек жіберді — тексеріп, төлемді енгізіңіз немесе чекті қабылдамаңыз.",
  "order.noProof": "Чек әлі жіберілмеген.",
  "order.history": "Тарих",
  "order.noEvents": "Оқиғалар әзірге жоқ.",
  "order.note": "Жазба",
  "order.noteHint": "Тек сізге көрінеді",
  "products.titleCourses": "Курстар",
  "products.typeTabs": "Түрі",
  "products.typeAll": "Барлығы",
  "products.typeGoods": "Тауарлар",
  "products.typeCourses": "Курстар",
  "products.newCourse": "+ Жаңа курс",
  "products.emptyCourses": "Әзірге курс жоқ.",
  "products.addFirstCourse": "Алғашқы курсты жасау",
  "students.title": "Оқушылар",
  "students.subtitle": "Барлық оқушы: {n}",
  "students.allCourses": "Барлық курс",
  "students.noCourses": "Сабақтары бар курс әзірге жоқ.",
  "school.title": "Мектеп",
  "school.courses": "Курстар",
  "school.students": "Оқушылар",
  "school.homework": "Тексерілетін жұмыстар",
  "school.behind": "Қалып қойғандар",
  "school.nextStart": "Жақын басталу: «{course}», «{cohort}» ағыны — {date}",
  "school.noStart": "Жоспарланған ағын басталуы жоқ — курс карточкасына ағын қосыңыз.",
  "school.noCourses": "Алғашқы курсты жасаңыз: «Курстар» → «Жаңа курс».",
  "launch.title": "Мектепті іске қосу",
  "launch.progress": "Орындалды: {done} / {total}",
  "launch.slug": "Витрина қосылған",
  "launch.slugHint": "Витринаның қысқа мекенжайын платформа операторы береді — оған жазыңыз.",
  "launch.course": "Курс жасалған",
  "launch.courseHint": "«Тауарлар» → «Жаңа курс»: атауы, бағасы, «Бұл курс» белгісі.",
  "launch.lessons": "Сабақтар қосылған",
  "launch.lessonsHint":
    "Курс карточкасында: кесте және сабақтар — мәтін, файлдар, бейне сілтемесі, тапсырма.",
  "launch.channel": "Жабық арна қосылған",
  "launch.channelHint":
    "Дүкен ботын арнаның әкімшісі етіп, шақыру құқығымен қосыңыз, курс карточкасына id немесе @атауын салып, «Тексеру» түймесін басыңыз.",
  "launch.purchase": "Сынақ сатып алу жасалған",
  "launch.purchaseHint":
    "Курсты өзіңіз сатып алыңыз: ботта «🎓 Менің курстарым» ішінде сабақтар, «Тапсырма тапсыру» және арнаға қосылу пайда болады.",
  "launch.liveNoLinkHint":
    "Сілтемесіз эфирлер: {n}. Оқушылар оларды кестеден көреді, бірақ кіре алмайды: курс карточкасындағы «Ағын эфирлері» блогына Zoom, Google Meet немесе Telegram сілтемесін қосыңыз (сілтеме оқушыға басталуына 15 минут қалғанда ашылады).",
  "products.title": "Тауарлар",
  "products.count": "{n} позиция",
  "products.importExport": "Импорт / экспорт",
  "products.new": "+ Тауар",
  "products.searchPlaceholder": "Атауы немесе кілт сөздер",
  "products.allCategories": "Барлық санаттар",
  "products.onlyHidden": "тек жасырындар",
  "products.empty": "Тауарлар жоқ.",
  "products.showMore": "Тағы көрсету",
  "products.shown": "{total} ішінен {n} көрсетілді",
  "picker.search": "Тауарды атауы бойынша табу",
  "picker.nothing": "Ештеңе табылмады.",
  "picker.change": "Ауыстыру",
  "picker.more": "Алғашқы {n} көрсетілді. Қалғанын табу үшін атауын нақтылаңыз.",
  "products.addFirst": "Біріншісін қосу",
  "products.col.name": "Атауы",
  "products.col.categories": "Санаттар",
  "products.col.price": "Бағасы",
  "products.col.files": "Файлдар",
  "products.col.onSale": "Сатылымда",
  "products.variants": "{n} нұсқа",
  "products.stock": "қалдық {n}",
  "products.import.title": "Каталогты импорттау және экспорттау",
  "products.import.intro":
    "Каталогты CSV-ге жүктеп, Excel немесе Google Кестелерде түзетіп, кері жүктеңіз: id-і бар жолдар жаңарады, жаңа атаулар жасалады. Бағандар: Атауы, Бағасы, Валюта, Санат, Сипаттама, Кілт сөздер, Сатылымда, Қалдық, Түрі, Сілтеме, Сілтеме kz.",
  "products.import.download": "Каталогты жүктеу (CSV)",
  "products.import.reading": "Оқып жатырмыз…",
  "products.import.file": "Файл: {name}",
  "products.import.choose": "Импорт үшін CSV таңдау",
  "products.import.create": "Жасау:",
  "products.import.update": "жаңарту:",
  "products.import.newCategories": "жаңа санаттар:",
  "products.import.unknown": "Түсініксіз бағандар (өткізілді): {cols}",
  "products.import.line": "{line}-жол: {message}",
  "products.import.rowNew": "жаңа",
  "products.import.rowUpdate": "жаңарту",
  "products.import.apply": "Импортты қолдану",
  "products.import.applying": "Жүктеп жатырмыз…",
  "products.import.confirm": "{create} тауар жасап, {update} тауарды жаңартамыз ба?",
  "products.import.done": "Дайын: жасалды {created}, жаңартылды {updated}",
  "products.import.doneCategories": ", жаңа санаттар {n}",
  "customers.title": "Сатып алушылар",
  "customers.shown": "{n} көрсетілді",
  "customers.shownOf":
    "{total} ішінен ең жаңа {n} көрсетілді. Қалғандарын табу үшін іздеуді нақтылаңыз.",
  "customers.searchPlaceholder": "Аты, @username, телефон",
  "customers.empty": "Ешкім табылмады.",
  "customers.col.customer": "Сатып алушы",
  "customers.col.channel": "Арна",
  "customers.col.contacts": "Байланыс",
  "customers.col.points": "Ұпайлар",
  "customers.col.since": "Бізбен",
  "customers.blocked": "бұғатталған",
  "customers.block": "Бұғаттау",
  "customers.unblock": "Бұғаттан шығару",
  "customers.blockedList": "Бұғатталғандар: {n}",
  "customers.blockedListHint":
    "Бұғатталғандарға бот жауап бермейді, сондықтан олар төмендегі тізімде болмауы мүмкін. «Бұғаттан шығару» бұғатты алады, бот қайта жауап береді.",
  "categories.title": "Санаттар",
  "categories.subtitle": "Боттағы және витринадағы каталог ағашы",
  "categories.new": "+ Санат",
  "categories.empty":
    "Санаттар әзірге жоқ. Санатсыз тауарлар каталогтың бірінші экранында көрсетіледі.",
  "categories.col.name": "Атауы",
  "categories.col.order": "Реті",
  "categories.col.visible": "Көрінеді",
  "categories.deleteConfirm": "Санатты жоясыз ба?",
  "categories.edit": "Санатты өзгерту",
  "categories.create": "Жаңа санат",
  "categories.parent": "Ата санат",
  "categories.root": "— каталог түбірі —",
  "categories.showToCustomers": "Сатып алушыларға көрсету",
  "categories.layout.title": "Витринадағы жоғарғы қатар",
  "categories.layout.hint": "Сатып алушы Mini App пен витринада алдымен қай санаттарды көреді.",
  "categories.layout.tree": "Түбір қалталар, боттағыдай",
  "categories.layout.flat": "Барлық санат бір қатарда",
  "categories.layout.custom": "Өз тізімі мен реті",
  "categories.layout.add": "Санат қосу…",
  "categories.layout.empty": "Тізім бос — түбір қалталарды көрсетеміз.",
  "categories.layout.up": "Жоғары",
  "categories.layout.down": "Төмен",
  "categories.layout.remove": "Алып тастау",
  "categories.layout.saved": "Сақталды",
  "modules.title": "Модульдер",
  "modules.subtitle":
    "Дүкеніңізде не жұмыс істеп тұр және не қосуға болады. Бағасы — бір реттік қосылым; өтінімнен кейін сізбен байланысып, модульді қосамыз.",
  "modules.on": "қосылған",
  "modules.soon": "жақында",
  "modules.included": "қосымша төлемсіз",
  "modules.askEnable": "Қосуды сұрау",
  "locked.title": "«{module}» қосылмаған",
  "locked.text": "Бұл бөлім модуль дүкеніңізге қосылғанда жұмыс істейді.",
  "locked.price": "Қосу — бір реттік {price} ₸.",
  "locked.free": "Тарифке қосымша төлемсіз кіреді: өтінім қалдырыңыз, біз қосамыз.",
  "locked.open": "«Модульдер» бөлімін ашу",
  "locked.back": "«Шолу» бетіне",
  "locked.pricelist.title": "Прайс бойынша кеңесші қосылмаған",
  "locked.pricelist.text":
    "Білім базасы, каталог фотолары, прайс және тапсырмалар прайс бойынша кеңесшімен бірге жұмыс істейді. Оны FrogFlow операторы қосады — қолдауға жазыңыз.",
  "locked.support": "Қолдауға жазу",
  "modules.requested": "Өтінім жіберілді",
  "modules.connectFor": "{price} ₸-ге қосу",
  "modules.connect": "Қосу",
};

export const kk: Dict = {
  ...baseKk,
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
};

export default kk;
