/** Перевод словаря админки продавца (uz) — грузится отдельным чанком. */
import type { Dict } from "./admin-dict-ru";
import { uz as settings } from "./admin/settings";
import { uz as broadcasts } from "./admin/broadcasts";
import { uz as instagram } from "./admin/instagram";
import { uz as vip } from "./admin/vip";
import { uz as shop4Bulk } from "./admin/shop4-bulk";
import { uz as topics } from "./admin/topics";
import { uz as aiBalance } from "./admin/ai-balance";
import { uz as aiWindow } from "./admin/assistant-window";
import { uz as product } from "./admin/product";
import { uz as discounts } from "./admin/discounts";
import { uz as consultant } from "./admin/consultant";
import { uz as schoolFunnel } from "./admin/school-funnel";
import { uz as giveaways } from "./admin/giveaways";
import { uz as pricelist } from "./admin/pricelist";
import { uz as workspace } from "./admin/workspace";
import { uz as homework } from "./admin/homework";
import { uz as school4 } from "./admin/school4";
import { uz as courseWizard } from "./admin/course-wizard";
import { uz as courseLanding } from "./admin/course-landing";
import { uz as analytics } from "./admin/analytics";
import { uz as chat } from "./admin/chat";
import { uz as outbox } from "./admin/outbox";
import { uz as crmLog } from "./admin/crm-log";
import { uz as apiUse } from "./admin/api-use";
import { uz as freeDelivery } from "./admin/free-delivery";
import { uz as productList } from "./admin/product-list";
import { uz as audit } from "./admin/audit";
import { uz as posts } from "./admin/posts";
import { uz as quiz } from "./admin/quiz";
import { uz as builder } from "./admin/builder";
import { uz as reviews } from "./admin/reviews";
import { uz as botLook } from "./admin/bot-look";
import { uz as gradeSubs } from "./admin/grade-subs";
import { uz as botPreview } from "./admin/bot-preview";
import { uz as botTexts } from "./admin/bot-texts";
import { uz as chatReason } from "./admin/chat-reason";
import { uz as tickets } from "./admin/tickets";
import { uz as customer } from "./admin/customer";
import { uz as pipeline } from "./admin/pipeline";
import { uz as warehouse } from "./admin/warehouse";
import { uz as shop18Requests } from "./admin/shop18-requests";
import { uz as shop18Stale } from "./admin/shop18-stale";
import { uz as shop19Today } from "./admin/shop19-today";
import { uz as shop19Launch } from "./admin/shop19-launch";
import { uz as shop19Collections } from "./admin/shop19-collections";
import { uz as shop19Bell } from "./admin/shop19-bell";
import { uz as shop19Settings } from "./admin/shop19-settings";
import { uz as shop19Reports } from "./admin/shop19-reports";
import { uz as shop21Home } from "./admin/shop21-home";
import { uz as shop22RWeek } from "./admin/shop22-r-week";
import { uz as shop22RShare } from "./admin/shop22-r-share";
import { uz as shop22RTrial } from "./admin/shop22-r-trial";
import { uz as shop22RKinds } from "./admin/shop22-r-kinds";
import { uz as shop22R } from "./admin/shop22-r";
import { uz as kaspiInvoice } from "./admin/kaspi-invoice";
import { uz as shop22Growth } from "./admin/shop22-growth";
import { uz as shop19Segments } from "./admin/shop19-segments";
import { uz as shop19Orders } from "./admin/shop19-orders";
import { uz as shop19Order } from "./admin/shop19-order";
import { uz as shop21ZOrders } from "./admin/shop21-z-orders";
import { uz as shop22XTracking } from "./admin/shop22-x-tracking";
import { uz as shop19States } from "./admin/shop19-states";
import { uz as shop19Search } from "./admin/shop19-search";
import { uz as shop18Forecast } from "./admin/shop18-forecast";
import { uz as help } from "./admin/help";
import { uz as news } from "./admin/news";
import { uz as support } from "./admin/support";
import { uz as takeout } from "./admin/takeout";
import { uz as invites } from "./admin/invites";
import { uz as wizard } from "./admin/wizard";
import { uz as commission } from "./admin/commission";
import { uz as shop4Stock } from "./admin/shop4-stock";
import { uz as shop18Bundles } from "./admin/shop18-bundles";
import { uz as community } from "./admin/community";
import { uz as shop19VAbout } from "./admin/shop19-v-about";
import { uz as shop19VDesign } from "./admin/shop19-v-design";
import { uz as shop19VMarket } from "./admin/shop19-v-market";
import { uz as communityDm } from "./admin/community-dm";
import { uz as communityPromos } from "./admin/community-promos";
import { uz as communityAuthor } from "./admin/community-author";
import { uz as marketAnalytics } from "./admin/market-analytics";
import { uz as physical } from "./admin/physical";
import { uz as refund } from "./admin/refund";
import { uz as igImport } from "./admin/ig-import";
import { uz as deletion } from "./admin/deletion";
import { uz as plan } from "./admin/plan";
import { uz as sheet } from "./admin/sheet";
import { uz as shop4MinOrder } from "./admin/shop4-minorder";
import { uz as similar } from "./admin/similar";
import { uz as schoolQuiz } from "./admin/school-quiz";
import { uz as schoolTutor } from "./admin/school-tutor";
import { uz as errorsCore } from "./admin/errors-core";
import { uz as errorsVip } from "./admin/errors-vip";
import { uz as shop4 } from "./admin/shop4";
import { uz as errorsAdmin } from "./admin/errors-admin";
import { uz as schoolCohort } from "./admin/school-cohort";
import { uz as schoolLive } from "./admin/school-live";
import { uz as catalog } from "./admin/catalog";
import { uz as schoolTasks } from "./admin/school-tasks";
import { uz as cost } from "./admin/cost";

const baseUz: Dict = {
  "nav.assistant": "✨ SI-yordamchi",
  "nav.overview": "Umumiy",
  "nav.orders": "Buyurtmalar",
  "nav.analytics": "Tahlil",
  "nav.courses": "Kurslar",
  "nav.students": "O‘quvchilar",
  "nav.products": "Mahsulotlar",
  "nav.categories": "Kategoriyalar",
  "nav.customers": "Xaridorlar",
  "nav.chat": "Kiruvchi",
  "nav.discounts": "Chegirmalar",
  "nav.broadcasts": "Xabarnomalar",
  "nav.consultant": "SI-maslahatchi",
  "nav.instagram": "Instagram",
  "nav.vip": "VIP obunalar",
  "nav.aiBalance": "SI balansi",
  "nav.settingsPhysical": "To‘lov va yetkazib berish",
  "nav.settings": "To‘lov va sozlamalar",
  "nav.modules": "Modullar",
  "nav.undelivered": "Yetkazilmagan",
  "nav.quiz": "Kviz-tanlash",
  "nav.botPreview": "Botni oldindan ko‘rish",
  "nav.reviews": "Sharhlar",
  "nav.tickets": "Murojaatlar",
  "nav.pipeline": "Voronka",
  "nav.logout": "Chiqish",
  "nav.paused": "pauza",
  "nav.theme.dark": "☾ Qorong‘i",
  "nav.theme.light": "☀︎ Yorug‘",
  "nav.language": "Panel tili",
  "nav.shop": "Doʻkon",
  "nav.groupSales": "Sotuvlar",
  "nav.groupCatalog": "Katalog",
  "nav.groupMarketing": "Marketing",
  "nav.groupAnalytics": "Tahlil",
  "nav.groupSettings": "Sozlamalar",
  "nav.groupLearning": "O‘qitish",
  "nav.giveaways": "Sovg‘a o‘yinlari",
  "nav.more": "Yana",
  "nav.moreTitle": "Barcha bo‘limlar",
  "nav.close": "Yopish",
  "nav.mainMenu": "Asosiy menyu",
  "nav.bottomBar": "Asosiy bo‘limlar",
  "role.owner": "egasi",
  "role.admin": "administrator",
  "role.manager": "menejer",
  "role.viewer": "faqat ko‘rish",
  "role.accountant": "buxgalter",
  "common.search": "Qidirish",
  "common.save": "Saqlash",
  "common.cancel": "Bekor qilish",
  "common.edit": "Tahrirlash",
  "common.delete": "O‘chirish",
  "common.close": "Yopish",
  "common.filters": "Filtrlar",
  "common.hide": "Yashirish",
  "common.all": "Barchasi",
  "common.yes": "ha",
  "common.no": "yo‘q",
  "common.total": "Jami",
  "common.none": "—",
  "common.exportExcel": "Excel-ga yuklash",
  "common.downloadCsv": "CSV yuklab olish",
  "login.title": "Do‘kon paneliga kirish",
  "login.subtitle":
    "Do‘koningiz buyurtmalari, mahsulotlari, xaridorlari, xabarnomalari va tahlili. Ro‘yxatdan o‘tishda belgilagan login va parolni kiriting.",
  "login.username": "Login",
  "login.usernamePlaceholder": "do‘kon logini",
  "login.password": "Parol",
  "login.wrong":
    "Login yoki parol noto‘g‘ri. Bir necha muvaffaqiyatsiz urinishdan so‘ng kirish 15 daqiqaga bloklanadi.",
  "login.busy": "Kirmoqdamiz…",
  "login.submit": "Kirish",
  "login.noShop": "Hali do‘koningiz yo‘qmi?",
  "login.signup": "Besh daqiqada ro‘yxatdan o‘tish",
  "login.forgot":
    "Parolni unutdingizmi — FrogFlow qo‘llab-quvvatlashiga yozing, yangisini beramiz.",
  "palette.placeholder": "Buyurtma, xaridor, mahsulot yoki boʻlim…",
  "palette.empty": "Hech narsa topilmadi",
  "palette.product": "tovar",
  "palette.hint": "↑↓ — tanlash, Enter — ochish, Esc — yopish · ⌘K / Ctrl+K",
  "login.tg.button": "Telegram orqali kirish",
  "login.tg.hint": "Doʻkon loginini kiriting — doʻkon boti egasiga kirish havolasini yuboradi.",
  "login.tg.send": "Havola yuborish",
  "login.tg.limited":
    "Havola allaqachon yuborilgan: doʻkon botini tekshiring. Yangisini birozdan keyin, bir soat ichida soʻrash mumkin.",
  "login.tg.sent":
    "Login toʻgʻri boʻlsa va egasining Telegrami doʻkonga bogʻlangan boʻlsa, havola botda. U 10 daqiqa amal qiladi.",
  "login.tg.title": "Doʻkon paneliga kirish",
  "login.tg.enter": "Panelga kirish",
  "login.tg.expired":
    "Havola eskirgan yoki allaqachon ishlatilgan. Kirish sahifasida yangisini soʻrang.",
  "overview.title": "Umumiy",
  "overview.steps": "Birinchi qadamlar",
  "overview.stepsOf": "{total} dan {done}",
  "overview.stepsIntro":
    "Shu qadamlardan keyin do‘kon o‘zi sotadi. Qolganini keyin sozlash mumkin.",
  "overview.step.telegram": "Telegram-da botni ulash",
  "overview.step.telegramHint":
    "@BotFather-da bot yarating va tokenni sozlamalarga qo‘ying — do‘kon darhol ishlaydi.",
  "overview.step.products": "Birinchi mahsulotni qo‘shish",
  "overview.template.title": "Sohangiz namunalaridan boshlash",
  "overview.template.hint":
    "Toifalar va bir nechta yashirin mahsulot namunalarini qo‘shamiz. Xaridorlar ularni ko‘rmaydi: rasm, narx va matnni almashtirib, yoqing.",
  "overview.template.apply": "Namunalarni qo‘shish",
  "overview.starter.banner":
    "Bu namunalar — mahsulot kartochkasi qanday ko‘rinishini ko‘ring. Xaridorlar ularni ko‘rmaydi: rasm, narx va matnni o‘zgartirib, o‘zingizniki yoqing.",
  "overview.starter.open": "Mahsulotlarni ochish",
  "overview.starter.remove": "Namunalarni olib tashlash",
  "overview.step.productsHint":
    "Nomi, narxi, rasmi; raqamli material uchun — xaridor oladigan fayl.",
  "overview.step.payment": "Qanday to‘lashni ko‘rsatish",
  "overview.step.paymentHint":
    "Mamlakatlar bo‘yicha o‘tkazma rekvizitlari yoki Robokassa orqali karta bilan to‘lov.",
  "overview.step.notifications": "Buyurtma va cheklarni qayerga yuborish",
  "overview.step.notificationsHint":
    "Bildirishnoma sozlamalaridagi Telegram-id: bot har bir yangi buyurtmani «tasdiqlash» va «rad etish» tugmalari bilan yuboradi. O‘z id-ingizni bot /id buyrug‘ida aytadi.",
  "overview.step.legal": "Sotuvchi rekvizitlarini to‘ldirish",
  "overview.step.legalHint":
    "Oferta va rekvizitlar xaridorga botda va vitrinada ko‘rsatiladi — bu ishonch va qonun.",
  "overview.step.firstOrder": "O‘zingizga sinov buyurtmasi berish",
  "overview.step.firstOrderHint":
    "Botni oching, mahsulotni savatga soling, rasmiylashtiring va istalgan chekni yuboring — buyurtma shu yerda paydo bo‘ladi va xaridorning butun yo‘lini ko‘rasiz.",
  "overview.next": "Keyingi qadam",
  "overview.testOrder.open": "O‘zingizga sinov buyurtmasi",
  "overview.testOrder.how":
    "Botingiz mahsulot kartochkasida ochiladi. Buyurtma bering, chek o‘rniga istalgan skrinshotni yuboring, so‘ng shu yerda, «Buyurtmalar»da tasdiqlang — bot sizga xaridorga kabi yetkazib beradi.",
  "overview.testOrder.needTelegram": "Avval botni ulang — sinov buyurtmasi unda beriladi.",
  "overview.testOrder.needProducts":
    "Avval kamida bitta mahsulotni yoqing — sinov buyurtmasini shunda berasiz.",
  "overview.moved.title": "Siz FrogFlow’ning yangi panelidasiz",
  "overview.moved.intro":
    "Buyurtmalar, mahsulotlar, xaridorlar va sozlamalar ko‘chirildi, xaridorlardagi bot o‘sha-o‘sha. Uchta narsani tekshiring va o‘zingizga sinov buyurtma bering.",
  "overview.moved.where": "Endi nima qayerda",
  "overview.moved.from.orders": "Buyurtmalar",
  "overview.moved.from.catalog": "Kategoriyalar va mahsulotlar",
  "overview.moved.from.payment": "Rekvizitlar, Robokassa, yetkazish hududlari",
  "overview.moved.from.promo": "Promokodlar va sertifikatlar",
  "overview.moved.from.broadcast": "Xabar yuborish",
  "overview.moved.from.chat": "Menejer bilan chat",
  "overview.moved.from.blocked": "Bloklash",
  "overview.moved.from.instagram": "Instagram: izohlarga javob (ulash — sozlamalarda)",
  "overview.moved.from.whatsapp": "WhatsApp: akkaunt va bot",
  "overview.moved.from.vip": "VIP-guruh",
  "overview.moved.from.settings": "Sozlamalar: bildirishnomalar, do‘kon, bot",
  "overview.moved.check": "Birinchi buyurtmalardan oldin tekshiring",
  "overview.moved.introNoSales":
    "Xaridorlar, maslahatchi va sozlamalar ko‘chirildi, xaridorlardagi bot o‘sha-o‘sha. Ikki narsani tekshiring.",
  "overview.moved.checkNoSales": "Birinchi savollardan oldin tekshiring",
  "overview.moved.check.payment":
    "Mamlakatlar bo‘yicha to‘lov rekvizitlari — avvalgi paneldagidek.",
  "overview.moved.check.texts":
    "Bot matnlari: nomi, xaridorga yo‘riqnoma, topshirish xabari oxiridagi izoh. Xaridorga qanday ko‘rinishini «Botni oldindan ko‘rish» bo‘limida ko‘ring.",
  "overview.moved.check.chat":
    "Tasdiqlash chati: yangi buyurtma va cheklarni kim oladi (bildirishnoma uchun Telegram ID).",
  "overview.moved.open": "Ochish",
  "overview.moved.done": "Hammasi tekshirildi, yashirish",
  "overview.storefront": "Do‘kon vitrinasi:",
  "overview.bot": "bot:",
  "overview.attention": "Harakat talab qiladi",
  "overview.attentionHint": "tekshiruvdagi cheklar va tayyor buyurtmalar",
  "overview.revenue30": "30 kunlik tushum",
  "overview.paidOrders": "{n} to‘langan buyurtma",
  "overview.productsOnSale": "Sotuvdagi mahsulotlar",
  "overview.customers": "Xaridorlar",
  "overview.recentOrders": "So‘nggi buyurtmalar",
  "overview.allOrders": "barcha buyurtmalar",
  "overview.noOrders": "Hozircha buyurtmalar yo‘q.",
  "overview.byStatus": "Holat bo‘yicha buyurtmalar",
  "orders.title": "Buyurtmalar",
  "orders.tab.awaiting_confirmation": "Chek tekshiruvda",
  "orders.tab.awaiting_payment": "To‘lov kutilmoqda",
  "orders.tab.accepted": "Jarayonda",
  "orders.tab.ready": "Tayyor",
  "orders.tab.delivered": "Berilgan",
  "orders.tab.rejected": "Rad etilgan",
  "orders.searchPlaceholder": "№, ism, telefon",
  "orders.empty": "Buyurtmalar yo‘q.",
  "orders.col.no": "№",
  "orders.col.customer": "Xaridor",
  "orders.col.items": "Tarkibi",
  "orders.col.total": "Summa",
  "orders.col.status": "Holat",
  "orders.col.channel": "Kanal",
  "orders.col.when": "Qachon",
  "orders.export.from": "Sanadan",
  "orders.export.to": "Sanagacha (shu jumladan)",
  "orders.export.hint":
    "Sanalarsiz — barcha buyurtmalar. Fayl Excel va Google Jadvallarda ochiladi.",
  "orders.export.payments": "To‘lovlar (CSV)",
  "orders.export.paymentsHint":
    "Davrdagi har bir to‘lov alohida qatorda, to‘lov sanasi bo‘yicha. Xaridor kontaktlarisiz — buxgalter uchun. Kirmaydi: cheksiz berilganlar, 28.09.2026 gacha jismoniy buyurtmalarning onlayn to‘lovlari va 180 kundan eski buyurtmalar.",
  "orders.export.all": "Barcha ma’lumotlar (ZIP)",
  "orders.export.allHint":
    "Buyurtmalar, ularning pozitsiyalari, xaridorlar va katalog bitta arxivda.",
  "orders.status.awaiting_payment": "to‘lov kutilmoqda",
  "orders.status.awaiting_confirmation": "chek tekshiruvda",
  "orders.status.delivering": "berilmoqda",
  "orders.status.delivered": "berilgan",
  "orders.status.paid": "to‘langan",
  "orders.status.accepted": "qabul qilingan",
  "orders.status.in_production": "tayyorlanmoqda",
  "orders.status.ready": "tayyor",
  "orders.status.rejected": "rad etilgan",
  "orders.status.cancelled": "bekor qilingan",
  "order.title": "Buyurtma #{no}",
  "order.origin": "Buyurtma manbasi",
  "order.origin.why": "Bot nega bunday javob berdi",
  "order.platformWeb": "saytdan · kontaktlar tekshirilmagan",
  "order.physical": "jismoniy",
  "order.digital": "raqamli",
  "order.acceptPhysical": "✅ Buyurtmani qabul qilish",
  "order.confirmDeliver": "✅ Tasdiqlash va berish",
  "order.toProduction": "→ Ishlab chiqarishga",
  "order.toReady": "→ Tayyor",
  "order.toDelivered": "→ Berildi",
  "order.toShipped": "→ Joʻnatildi",
  "order.stepBack": "← Bir qadam orqaga",
  "order.remind": "⏰ To‘lov haqida eslatish",
  "order.copyLink": "🔗 Buyurtma havolasini nusxalash",
  "order.linkCopied": "Havola nusxalandi",
  "order.reject": "Rad etish",
  "order.rejectConfirm": "Buyurtmani rad etasizmi? Xaridor bildirishnoma oladi.",
  "order.customer": "Xaridor",
  "order.name": "Ism",
  "order.phone": "Telefon",
  "order.email": "Pochta",
  "order.country": "Mamlakat",
  "order.fulfillment": "Olish usuli",
  "order.delivery": "🚚 Yetkazib berish",
  "order.pickup": "🏠 O‘zi olib ketish",
  "order.items": "Tarkibi",
  "order.files": "fayllar: {langs}",
  "order.noFiles": "yo‘q",
  "order.discount": "Chegirma: {sum}",
  "order.proof": "To‘lov cheki",
  "order.openPdf": "PDF ochish",
  "order.balanceProof": "Qolgan summa cheki",
  "order.balanceReject": "Qolgan summa chekini rad etish",
  "order.balancePendingNote":
    "Xaridor qolgan summa chekini yubordi — tekshirib, toʻlovni kiriting yoki chekni rad eting.",
  "order.noProof": "Chek hali yuborilmagan.",
  "order.history": "Tarix",
  "order.noEvents": "Hozircha voqealar yo‘q.",
  "order.note": "Eslatma",
  "order.noteHint": "Faqat sizga ko‘rinadi",
  "products.titleCourses": "Kurslar",
  "products.typeTabs": "Turi",
  "products.typeAll": "Hammasi",
  "products.typeGoods": "Mahsulotlar",
  "products.typeCourses": "Kurslar",
  "products.newCourse": "+ Yangi kurs",
  "products.emptyCourses": "Hozircha kurslar yo‘q.",
  "products.addFirstCourse": "Birinchi kursni yaratish",
  "students.title": "O‘quvchilar",
  "students.subtitle": "Jami o‘quvchilar: {n}",
  "students.allCourses": "Barcha kurslar",
  "students.noCourses": "Darsli kurslar hozircha yo‘q.",
  "school.title": "Maktab",
  "school.courses": "Kurslar",
  "school.students": "O‘quvchilar",
  "school.homework": "Tekshiriladigan ishlar",
  "school.behind": "Orqada qolganlar",
  "school.nextStart": "Eng yaqin start: «{course}», «{cohort}» oqimi — {date}",
  "school.noStart": "Rejalashtirilgan oqim startlari yo‘q — kurs kartasiga oqim qo‘shing.",
  "school.noCourses": "Birinchi kursni yarating: «Kurslar» → «Yangi kurs».",
  "launch.title": "Maktabni ishga tushirish",
  "launch.progress": "Bajarildi: {done} / {total}",
  "launch.slug": "Vitrina ulangan",
  "launch.slugHint": "Vitrinaning qisqa manzilini platforma operatori belgilaydi — unga yozing.",
  "launch.course": "Kurs yaratilgan",
  "launch.courseHint": "«Mahsulotlar» → «Yangi kurs»: nomi, narxi, «Bu kurs» belgisi.",
  "launch.lessons": "Darslar qo‘shilgan",
  "launch.lessonsHint":
    "Kurs kartochkasida: jadval va darslar — matn, fayllar, video havolasi, topshiriq.",
  "launch.channel": "Yopiq kanal ulangan",
  "launch.channelHint":
    "Do‘kon botini kanal administratori sifatida taklif qilish huquqi bilan qo‘shing, kurs kartochkasiga id yoki @nomni kiriting va «Tekshirish» tugmasini bosing.",
  "launch.purchase": "Sinov xaridi qilingan",
  "launch.purchaseHint":
    "Kursni o‘zingiz sotib oling: botda «🎓 Mening kurslarim» ichida darslar, «Topshiriqni topshirish» va kanalga qo‘shilish paydo bo‘ladi.",
  "launch.liveNoLinkHint":
    "Havolasiz efirlar: {n}. O'quvchilar ularni jadvalda ko'radi, lekin kira olmaydi: kurs kartasidagi efirlar blokiga Zoom, Google Meet yoki Telegram havolasini qo'shing (havola o'quvchiga boshlanishiga 15 daqiqa qolganda ochiladi).",
  "products.title": "Mahsulotlar",
  "products.count": "{n} ta pozitsiya",
  "products.importExport": "Import / eksport",
  "products.new": "+ Mahsulot",
  "products.searchPlaceholder": "Nomi yoki kalit so‘zlar",
  "products.allCategories": "Barcha kategoriyalar",
  "products.onlyHidden": "faqat yashirinlar",
  "products.empty": "Mahsulotlar yo‘q.",
  "products.showMore": "Yana ko‘rsatish",
  "products.shown": "{total} tadan {n} tasi ko‘rsatildi",
  "picker.search": "Mahsulotni nomi bo‘yicha topish",
  "picker.nothing": "Hech narsa topilmadi.",
  "picker.change": "O‘zgartirish",
  "picker.more": "Birinchi {n} tasi ko‘rsatildi. Qolganlarini topish uchun nomini aniqlashtiring.",
  "products.addFirst": "Birinchisini qo‘shish",
  "products.col.name": "Nomi",
  "products.col.categories": "Kategoriyalar",
  "products.col.price": "Narxi",
  "products.col.files": "Fayllar",
  "products.col.onSale": "Sotuvda",
  "products.variants": "{n} variant",
  "products.stock": "qoldiq {n}",
  "products.import.title": "Katalogni import va eksport qilish",
  "products.import.intro":
    "Katalogni CSV-ga yuklab oling, Excel yoki Google Jadvallarda tuzating va qayta yuklang: id-li qatorlar yangilanadi, yangi nomlar yaratiladi. Ustunlar: Nomi, Narxi, Valyuta, Kategoriya, Tavsif, Kalit so‘zlar, Sotuvda, Qoldiq, Turi, Havola, Havola kz.",
  "products.import.download": "Katalogni yuklab olish (CSV)",
  "products.import.reading": "O‘qilmoqda…",
  "products.import.file": "Fayl: {name}",
  "products.import.choose": "Import uchun CSV tanlash",
  "products.import.create": "Yaratish:",
  "products.import.update": "yangilash:",
  "products.import.newCategories": "yangi kategoriyalar:",
  "products.import.unknown": "Tushunilmagan ustunlar (o‘tkazib yuborildi): {cols}",
  "products.import.line": "{line}-qator: {message}",
  "products.import.rowNew": "yangi",
  "products.import.rowUpdate": "yangilash",
  "products.import.apply": "Importni qo‘llash",
  "products.import.applying": "Yuklanmoqda…",
  "products.import.confirm": "{create} ta yaratib, {update} ta mahsulotni yangilaymizmi?",
  "products.import.done": "Tayyor: yaratildi {created}, yangilandi {updated}",
  "products.import.doneCategories": ", yangi kategoriyalar {n}",
  "customers.title": "Xaridorlar",
  "customers.shown": "{n} ko‘rsatildi",
  "customers.shownOf":
    "{total} tadan eng yangi {n} tasi ko‘rsatildi. Qolganlarini topish uchun qidiruvni aniqlashtiring.",
  "customers.searchPlaceholder": "Ism, @username, telefon",
  "customers.empty": "Hech kim topilmadi.",
  "customers.col.customer": "Xaridor",
  "customers.col.channel": "Kanal",
  "customers.col.contacts": "Aloqa",
  "customers.col.points": "Ballar",
  "customers.col.since": "Biz bilan",
  "customers.blocked": "bloklangan",
  "customers.block": "Bloklash",
  "customers.unblock": "Blokdan chiqarish",
  "customers.blockedList": "Bloklanganlar: {n}",
  "customers.blockedListHint":
    "Bloklanganlarga bot javob bermaydi, shuning uchun ular quyidagi ro‘yxatda bo‘lmasligi mumkin. «Blokdan chiqarish» blokni olib tashlaydi, bot yana javob beradi.",
  "categories.title": "Kategoriyalar",
  "categories.subtitle": "Botdagi va vitrinadagi katalog daraxti",
  "categories.new": "+ Kategoriya",
  "categories.empty":
    "Hozircha kategoriyalar yo‘q. Kategoriyasiz mahsulotlar katalogning birinchi ekranida ko‘rsatiladi.",
  "categories.col.name": "Nomi",
  "categories.col.order": "Tartib",
  "categories.col.visible": "Ko‘rinadi",
  "categories.deleteConfirm": "Kategoriyani o‘chirasizmi?",
  "categories.edit": "Kategoriyani tahrirlash",
  "categories.create": "Yangi kategoriya",
  "categories.parent": "Ota kategoriya",
  "categories.root": "— katalog ildizi —",
  "categories.showToCustomers": "Xaridorlarga ko‘rsatish",
  "categories.layout.title": "Vitrinadagi yuqori qator",
  "categories.layout.hint": "Xaridor Mini App va vitrinada qaysi kategoriyalarni birinchi ko‘radi.",
  "categories.layout.tree": "Ildiz papkalar, botdagidek",
  "categories.layout.flat": "Barcha kategoriyalar bir qatorda",
  "categories.layout.custom": "O‘z ro‘yxati va tartibi",
  "categories.layout.add": "Kategoriya qo‘shish…",
  "categories.layout.empty": "Ro‘yxat bo‘sh — ildiz papkalar ko‘rsatiladi.",
  "categories.layout.up": "Yuqoriga",
  "categories.layout.down": "Pastga",
  "categories.layout.remove": "Olib tashlash",
  "categories.layout.saved": "Saqlandi",
  "modules.title": "Modullar",
  "modules.subtitle":
    "Do‘koningizda nima ishlayapti va nimani qo‘shish mumkin. Narx — bir martalik ulanish; so‘rovdan keyin siz bilan bog‘lanib, modulni yoqamiz.",
  "modules.on": "ulangan",
  "modules.soon": "tez orada",
  "modules.included": "qoʻshimcha toʻlovsiz",
  "modules.askEnable": "Yoqishni soʻrash",
  "locked.title": "«{module}» ulanmagan",
  "locked.text": "Bu boʻlim modul doʻkoningizga ulanganda ishlaydi.",
  "locked.price": "Ulash — bir martalik {price} ₸.",
  "locked.free": "Tarifga qoʻshimcha toʻlovsiz kiradi: ariza qoldiring, biz yoqamiz.",
  "locked.open": "«Modullar»ni ochish",
  "locked.back": "«Umumiy koʻrinish»ga",
  "locked.pricelist.title": "Prays boʻyicha maslahatchi yoqilmagan",
  "locked.pricelist.text":
    "Bilimlar bazasi, katalog fotolari, prays va vazifalar prays boʻyicha maslahatchi bilan birga ishlaydi. Uni FrogFlow operatori yoqadi — qoʻllab-quvvatlashga yozing.",
  "locked.support": "Qoʻllab-quvvatlashga yozish",
  "modules.requested": "So‘rov yuborildi",
  "modules.connectFor": "{price} ₸ ga ulash",
  "modules.connect": "Ulash",
};

export const uz: Dict = {
  ...baseUz,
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

export default uz;
