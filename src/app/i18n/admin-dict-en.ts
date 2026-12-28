/** Перевод словаря админки продавца (en) — грузится отдельным чанком. */
import type { Dict } from "./admin-dict-ru";
import { en as settings } from "./admin/settings";
import { en as broadcasts } from "./admin/broadcasts";
import { en as instagram } from "./admin/instagram";
import { en as vip } from "./admin/vip";
import { en as shop4Bulk } from "./admin/shop4-bulk";
import { en as topics } from "./admin/topics";
import { en as aiBalance } from "./admin/ai-balance";
import { en as aiWindow } from "./admin/assistant-window";
import { en as product } from "./admin/product";
import { en as discounts } from "./admin/discounts";
import { en as consultant } from "./admin/consultant";
import { en as schoolFunnel } from "./admin/school-funnel";
import { en as giveaways } from "./admin/giveaways";
import { en as pricelist } from "./admin/pricelist";
import { en as workspace } from "./admin/workspace";
import { en as homework } from "./admin/homework";
import { en as school4 } from "./admin/school4";
import { en as courseWizard } from "./admin/course-wizard";
import { en as courseLanding } from "./admin/course-landing";
import { en as analytics } from "./admin/analytics";
import { en as chat } from "./admin/chat";
import { en as outbox } from "./admin/outbox";
import { en as crmLog } from "./admin/crm-log";
import { en as apiUse } from "./admin/api-use";
import { en as freeDelivery } from "./admin/free-delivery";
import { en as productList } from "./admin/product-list";
import { en as audit } from "./admin/audit";
import { en as posts } from "./admin/posts";
import { en as quiz } from "./admin/quiz";
import { en as builder } from "./admin/builder";
import { en as reviews } from "./admin/reviews";
import { en as botLook } from "./admin/bot-look";
import { en as gradeSubs } from "./admin/grade-subs";
import { en as botPreview } from "./admin/bot-preview";
import { en as botTexts } from "./admin/bot-texts";
import { en as chatReason } from "./admin/chat-reason";
import { en as tickets } from "./admin/tickets";
import { en as customer } from "./admin/customer";
import { en as pipeline } from "./admin/pipeline";
import { en as warehouse } from "./admin/warehouse";
import { en as shop18Requests } from "./admin/shop18-requests";
import { en as shop18Stale } from "./admin/shop18-stale";
import { en as shop19Today } from "./admin/shop19-today";
import { en as shop19Launch } from "./admin/shop19-launch";
import { en as shop19Collections } from "./admin/shop19-collections";
import { en as shop19Bell } from "./admin/shop19-bell";
import { en as shop19Settings } from "./admin/shop19-settings";
import { en as shop19Reports } from "./admin/shop19-reports";
import { en as shop21Home } from "./admin/shop21-home";
import { en as shop22RWeek } from "./admin/shop22-r-week";
import { en as shop22RShare } from "./admin/shop22-r-share";
import { en as shop22RTrial } from "./admin/shop22-r-trial";
import { en as shop22RKinds } from "./admin/shop22-r-kinds";
import { en as shop22R } from "./admin/shop22-r";
import { en as kaspiInvoice } from "./admin/kaspi-invoice";
import { en as shop22Growth } from "./admin/shop22-growth";
import { en as shop19Segments } from "./admin/shop19-segments";
import { en as shop19Orders } from "./admin/shop19-orders";
import { en as shop19Order } from "./admin/shop19-order";
import { en as shop21ZOrders } from "./admin/shop21-z-orders";
import { en as shop22XTracking } from "./admin/shop22-x-tracking";
import { en as shop19States } from "./admin/shop19-states";
import { en as shop19Search } from "./admin/shop19-search";
import { en as shop18Forecast } from "./admin/shop18-forecast";
import { en as help } from "./admin/help";
import { en as news } from "./admin/news";
import { en as support } from "./admin/support";
import { en as takeout } from "./admin/takeout";
import { en as invites } from "./admin/invites";
import { en as wizard } from "./admin/wizard";
import { en as commission } from "./admin/commission";
import { en as shop4Stock } from "./admin/shop4-stock";
import { en as shop18Bundles } from "./admin/shop18-bundles";
import { en as community } from "./admin/community";
import { en as shop19VAbout } from "./admin/shop19-v-about";
import { en as shop19VDesign } from "./admin/shop19-v-design";
import { en as shop19VMarket } from "./admin/shop19-v-market";
import { en as communityDm } from "./admin/community-dm";
import { en as communityPromos } from "./admin/community-promos";
import { en as communityAuthor } from "./admin/community-author";
import { en as marketAnalytics } from "./admin/market-analytics";
import { en as physical } from "./admin/physical";
import { en as refund } from "./admin/refund";
import { en as igImport } from "./admin/ig-import";
import { en as deletion } from "./admin/deletion";
import { en as plan } from "./admin/plan";
import { en as sheet } from "./admin/sheet";
import { en as shop4MinOrder } from "./admin/shop4-minorder";
import { en as similar } from "./admin/similar";
import { en as schoolQuiz } from "./admin/school-quiz";
import { en as schoolTutor } from "./admin/school-tutor";
import { en as errorsCore } from "./admin/errors-core";
import { en as errorsVip } from "./admin/errors-vip";
import { en as shop4 } from "./admin/shop4";
import { en as errorsAdmin } from "./admin/errors-admin";
import { en as schoolCohort } from "./admin/school-cohort";
import { en as schoolLive } from "./admin/school-live";
import { en as catalog } from "./admin/catalog";
import { en as schoolTasks } from "./admin/school-tasks";
import { en as cost } from "./admin/cost";

const baseEn: Dict = {
  "nav.assistant": "✨ AI assistant",
  "nav.overview": "Overview",
  "nav.orders": "Orders",
  "nav.analytics": "Analytics",
  "nav.courses": "Courses",
  "nav.students": "Students",
  "nav.products": "Products",
  "nav.categories": "Categories",
  "nav.customers": "Customers",
  "nav.chat": "Inbox",
  "nav.discounts": "Discounts",
  "nav.broadcasts": "Broadcasts",
  "nav.consultant": "AI consultant",
  "nav.instagram": "Instagram",
  "nav.vip": "VIP subscriptions",
  "nav.aiBalance": "AI balance",
  "nav.settingsPhysical": "Payment & delivery",
  "nav.settings": "Payment & settings",
  "nav.modules": "Modules",
  "nav.undelivered": "Undelivered",
  "nav.quiz": "Product quiz",
  "nav.botPreview": "Bot preview",
  "nav.reviews": "Reviews",
  "nav.tickets": "Requests",
  "nav.pipeline": "Pipeline",
  "nav.logout": "Log out",
  "nav.paused": "paused",
  "nav.theme.dark": "☾ Dark",
  "nav.theme.light": "☀︎ Light",
  "nav.language": "Panel language",
  "nav.shop": "Shop",
  "nav.groupSales": "Sales",
  "nav.groupCatalog": "Catalog",
  "nav.groupMarketing": "Marketing",
  "nav.groupAnalytics": "Analytics",
  "nav.groupSettings": "Settings",
  "nav.groupLearning": "Learning",
  "nav.giveaways": "Giveaways",
  "nav.more": "More",
  "nav.moreTitle": "All sections",
  "nav.close": "Close",
  "nav.mainMenu": "Main menu",
  "nav.bottomBar": "Main sections",
  "role.owner": "owner",
  "role.admin": "administrator",
  "role.manager": "manager",
  "role.viewer": "view only",
  "role.accountant": "accountant",
  "common.search": "Search",
  "common.save": "Save",
  "common.cancel": "Cancel",
  "common.edit": "Edit",
  "common.delete": "Delete",
  "common.close": "Close",
  "common.filters": "Filters",
  "common.hide": "Hide",
  "common.all": "All",
  "common.yes": "yes",
  "common.no": "no",
  "common.total": "Total",
  "common.none": "—",
  "common.exportExcel": "Export to Excel",
  "common.downloadCsv": "Download CSV",
  "login.title": "Sign in to your shop panel",
  "login.subtitle":
    "Orders, products, customers, broadcasts and analytics of your shop. Enter the login and password you set when registering.",
  "login.username": "Login",
  "login.usernamePlaceholder": "shop login",
  "login.password": "Password",
  "login.wrong":
    "Wrong login or password. After several failed attempts sign-in is locked for 15 minutes.",
  "login.busy": "Signing in…",
  "login.submit": "Sign in",
  "login.noShop": "No shop yet?",
  "login.signup": "Register in five minutes",
  "login.forgot": "Forgot your password? Write to FrogFlow support and we will issue a new one.",
  "palette.placeholder": "Order, buyer, product or section…",
  "palette.empty": "Nothing found",
  "palette.product": "product",
  "palette.hint": "↑↓ — select, Enter — open, Esc — close · ⌘K / Ctrl+K",
  "login.tg.button": "Sign in with Telegram",
  "login.tg.hint": "Enter the shop login — the shop bot will send the owner a sign-in link.",
  "login.tg.send": "Send the link",
  "login.tg.limited":
    "The link was already sent: check the shop’s bot. You can ask for a new one a bit later, within the hour.",
  "login.tg.sent":
    "If the login is right and the owner’s Telegram is linked to the shop, the link is in the bot. It is valid for 10 minutes.",
  "login.tg.title": "Shop panel sign-in",
  "login.tg.enter": "Open the panel",
  "login.tg.expired":
    "The link has expired or was already used. Request a new one on the sign-in page.",
  "overview.title": "Overview",
  "overview.steps": "First steps",
  "overview.stepsOf": "{done} of {total}",
  "overview.stepsIntro":
    "The steps after which the shop sells on its own. Everything else can wait.",
  "overview.step.telegram": "Connect a Telegram bot",
  "overview.step.telegramHint":
    "Create a bot in @BotFather and paste the token in settings — the shop starts working right away.",
  "overview.step.products": "Add the first product",
  "overview.template.title": "Start with examples for your niche",
  "overview.template.hint":
    "We will add categories and a few hidden sample products. Buyers do not see them: change the photo, price and text, then switch them on.",
  "overview.template.apply": "Add examples",
  "overview.starter.banner":
    "These are examples — see how a product card looks. Buyers cannot see them: change the photo, price and text and turn on your own.",
  "overview.starter.open": "Open products",
  "overview.starter.remove": "Remove examples",
  "overview.step.productsHint":
    "Name, price, photo; for a digital product — the file the customer will receive.",
  "overview.step.payment": "Tell customers how to pay you",
  "overview.step.paymentHint": "Bank details per country or card payments via Robokassa.",
  "overview.step.notifications": "Where to send orders and receipts",
  "overview.step.notificationsHint":
    "Your Telegram id in notification settings: the bot sends every new order with “confirm” and “reject” buttons. The bot tells your id on the /id command.",
  "overview.step.legal": "Fill in seller details",
  "overview.step.legalHint":
    "The offer and details are shown to customers in the bot and storefront — trust and the law.",
  "overview.step.firstOrder": "Place a test order on yourself",
  "overview.step.firstOrderHint":
    "Open the bot, add a product to the cart, check out and send any receipt — the order appears here and you see the whole customer journey.",
  "overview.next": "Next step",
  "overview.testOrder.open": "Test order to yourself",
  "overview.testOrder.how":
    "Your bot opens on the product card. Place the order, send any screenshot as the receipt, then confirm the order here in Orders — the bot delivers it to you like to a customer.",
  "overview.testOrder.needTelegram": "Connect the bot first — the test order is placed in it.",
  "overview.testOrder.needProducts":
    "Turn on at least one product first — you'll place the test order on it.",
  "overview.moved.title": "You are on the new FrogFlow panel",
  "overview.moved.intro":
    "Orders, products, customers and settings have been moved, and buyers keep using the same bot. Check three things and place a test order for yourself.",
  "overview.moved.where": "Where things are now",
  "overview.moved.from.orders": "Orders",
  "overview.moved.from.catalog": "Categories and products",
  "overview.moved.from.payment": "Payment details, Robokassa, delivery zones",
  "overview.moved.from.promo": "Promo codes and gift certificates",
  "overview.moved.from.broadcast": "Broadcast",
  "overview.moved.from.chat": "Manager chat",
  "overview.moved.from.blocked": "Blocking",
  "overview.moved.from.instagram": "Instagram: comment replies (connection is in settings)",
  "overview.moved.from.whatsapp": "WhatsApp: account and bot",
  "overview.moved.from.vip": "VIP group",
  "overview.moved.from.settings": "Settings: notifications, shop, bot",
  "overview.moved.check": "Check before the first orders",
  "overview.moved.introNoSales":
    "Customers, the consultant and settings have been moved, and buyers keep using the same bot. Check two things.",
  "overview.moved.checkNoSales": "Check before the first questions",
  "overview.moved.check.payment": "Payment details by country are the same as in the old panel.",
  "overview.moved.check.texts":
    "Bot texts: name, buyer instructions, the note on delivery messages. See how buyers get them in «Bot preview».",
  "overview.moved.check.chat":
    "Confirmation chat: who receives new orders and receipts (Telegram IDs for notifications).",
  "overview.moved.open": "Open",
  "overview.moved.done": "All checked, hide",
  "overview.storefront": "Storefront:",
  "overview.bot": "bot:",
  "overview.attention": "Need action",
  "overview.attentionHint": "receipts under review and ready orders",
  "overview.revenue30": "Revenue, 30 days",
  "overview.paidOrders": "{n} paid orders",
  "overview.productsOnSale": "Products on sale",
  "overview.customers": "Customers",
  "overview.recentOrders": "Recent orders",
  "overview.allOrders": "all orders",
  "overview.noOrders": "No orders yet.",
  "overview.byStatus": "Orders by status",
  "orders.title": "Orders",
  "orders.tab.awaiting_confirmation": "Receipt review",
  "orders.tab.awaiting_payment": "Awaiting payment",
  "orders.tab.accepted": "In progress",
  "orders.tab.ready": "Ready",
  "orders.tab.delivered": "Delivered",
  "orders.tab.rejected": "Rejected",
  "orders.searchPlaceholder": "No., name, phone",
  "orders.empty": "No orders.",
  "orders.col.no": "No.",
  "orders.col.customer": "Customer",
  "orders.col.items": "Items",
  "orders.col.total": "Total",
  "orders.col.status": "Status",
  "orders.col.channel": "Channel",
  "orders.col.when": "When",
  "orders.export.from": "From date",
  "orders.export.to": "To date (inclusive)",
  "orders.export.hint": "Without dates — all orders. The file opens in Excel and Google Sheets.",
  "orders.export.payments": "Payments (CSV)",
  "orders.export.paymentsHint":
    "One row per payment in the period, by payment date. No customer contacts — for the accountant. Not included: deliveries without a receipt, online payments for physical orders before 28.09.2026, and orders older than 180 days.",
  "orders.export.all": "All data (ZIP)",
  "orders.export.allHint": "Orders, their items, customers and catalog in one archive.",
  "orders.status.awaiting_payment": "awaiting payment",
  "orders.status.awaiting_confirmation": "receipt review",
  "orders.status.delivering": "delivering",
  "orders.status.delivered": "delivered",
  "orders.status.paid": "paid",
  "orders.status.accepted": "accepted",
  "orders.status.in_production": "in progress",
  "orders.status.ready": "ready",
  "orders.status.rejected": "rejected",
  "orders.status.cancelled": "cancelled",
  "order.title": "Order #{no}",
  "order.origin": "Order origin",
  "order.origin.why": "Why bot responded this way",
  "order.platformWeb": "from the website · contacts not verified",
  "order.physical": "physical",
  "order.digital": "digital",
  "order.acceptPhysical": "✅ Accept order",
  "order.confirmDeliver": "✅ Confirm and deliver",
  "order.toProduction": "→ In production",
  "order.toReady": "→ Ready",
  "order.toDelivered": "→ Delivered",
  "order.toShipped": "→ Shipped",
  "order.stepBack": "← Step back",
  "order.remind": "⏰ Payment reminder",
  "order.copyLink": "🔗 Copy order link",
  "order.linkCopied": "Link copied",
  "order.reject": "Reject",
  "order.rejectConfirm": "Reject the order? The customer will be notified.",
  "order.customer": "Customer",
  "order.name": "Name",
  "order.phone": "Phone",
  "order.email": "Email",
  "order.country": "Country",
  "order.fulfillment": "Fulfilment",
  "order.delivery": "🚚 Delivery",
  "order.pickup": "🏠 Pickup",
  "order.items": "Items",
  "order.files": "files: {langs}",
  "order.noFiles": "none",
  "order.discount": "Discount: {sum}",
  "order.proof": "Payment receipt",
  "order.openPdf": "Open PDF",
  "order.balanceProof": "Balance receipt",
  "order.balanceReject": "Reject balance receipt",
  "order.balancePendingNote":
    "The buyer sent a balance receipt — check it and record the payment, or reject the receipt.",
  "order.noProof": "No receipt yet.",
  "order.history": "History",
  "order.noEvents": "No events yet.",
  "order.note": "Note",
  "order.noteHint": "Visible only to you",
  "products.titleCourses": "Courses",
  "products.typeTabs": "Type",
  "products.typeAll": "All",
  "products.typeGoods": "Products",
  "products.typeCourses": "Courses",
  "products.newCourse": "+ New course",
  "products.emptyCourses": "No courses yet.",
  "products.addFirstCourse": "Create your first course",
  "students.title": "Students",
  "students.subtitle": "Students in total: {n}",
  "students.allCourses": "All courses",
  "students.noCourses": "No courses with lessons yet.",
  "school.title": "School",
  "school.courses": "Courses",
  "school.students": "Students",
  "school.homework": "Works to review",
  "school.behind": "Falling behind",
  "school.nextStart": "Next start: “{course}”, cohort “{cohort}” — {date}",
  "school.noStart": "No cohort starts planned — add a cohort in the course card.",
  "school.noCourses": "Create your first course: “Courses” → “New course”.",
  "launch.title": "School launch",
  "launch.progress": "Done {done} of {total}",
  "launch.slug": "Storefront connected",
  "launch.slugHint": "The short storefront address is set by the platform operator — message them.",
  "launch.course": "Course created",
  "launch.courseHint": "“Products” → “New course”: name, price, the “This is a course” checkbox.",
  "launch.lessons": "Lessons added",
  "launch.lessonsHint":
    "In the course card: schedule and lessons — text, files, a video link, homework.",
  "launch.channel": "Private channel connected",
  "launch.channelHint":
    "Add the shop bot as a channel admin with the right to invite, paste the id or @name in the course card and press “Check”.",
  "launch.purchase": "Test purchase made",
  "launch.purchaseHint":
    "Buy the course yourself: the bot’s “🎓 My courses” will show the lessons, “Submit homework” and joining the channel.",
  "launch.liveNoLinkHint":
    "Live sessions without a link: {n}. Students see them in the schedule but cannot join: add a Zoom, Google Meet or Telegram link in the course card, in the live sessions block (the link opens for students 15 minutes before the start).",
  "products.title": "Products",
  "products.count": "{n} items",
  "products.importExport": "Import / export",
  "products.new": "+ Product",
  "products.searchPlaceholder": "Name or keywords",
  "products.allCategories": "All categories",
  "products.onlyHidden": "hidden only",
  "products.empty": "No products.",
  "products.showMore": "Show more",
  "products.shown": "Showing {n} of {total}",
  "picker.search": "Find a product by name",
  "picker.nothing": "Nothing found.",
  "picker.change": "Change",
  "picker.more": "Showing the first {n}. Refine the name to find the rest.",
  "products.addFirst": "Add the first one",
  "products.col.name": "Name",
  "products.col.categories": "Categories",
  "products.col.price": "Price",
  "products.col.files": "Files",
  "products.col.onSale": "On sale",
  "products.variants": "{n} var.",
  "products.stock": "stock {n}",
  "products.import.title": "Catalog import and export",
  "products.import.intro":
    "Export the catalog to CSV, edit it in Excel or Google Sheets and upload it back: rows with an id are updated, new names are created. Columns: Name, Price, Currency, Category, Description, Keywords, Active, Stock, Type, Link, Link kz.",
  "products.import.download": "Download catalog (CSV)",
  "products.import.reading": "Reading…",
  "products.import.file": "File: {name}",
  "products.import.choose": "Choose a CSV to import",
  "products.import.create": "Create:",
  "products.import.update": "update:",
  "products.import.newCategories": "new categories:",
  "products.import.unknown": "Unrecognised columns (skipped): {cols}",
  "products.import.line": "line {line}: {message}",
  "products.import.rowNew": "new",
  "products.import.rowUpdate": "update",
  "products.import.apply": "Apply import",
  "products.import.applying": "Importing…",
  "products.import.confirm": "Create {create} and update {update} products?",
  "products.import.done": "Done: created {created}, updated {updated}",
  "products.import.doneCategories": ", new categories {n}",
  "customers.title": "Customers",
  "customers.shown": "{n} shown",
  "customers.shownOf": "Showing the {n} newest of {total}. Refine the search to find the rest.",
  "customers.searchPlaceholder": "Name, @username, phone",
  "customers.empty": "Nobody found.",
  "customers.col.customer": "Customer",
  "customers.col.channel": "Channel",
  "customers.col.contacts": "Contacts",
  "customers.col.points": "Points",
  "customers.col.since": "Since",
  "customers.blocked": "blocked",
  "customers.block": "Block",
  "customers.unblock": "Unblock",
  "customers.blockedList": "Blocked: {n}",
  "customers.blockedListHint":
    "The bot does not reply to blocked people, so they may be missing from the list below. «Unblock» lifts the block and the bot replies again.",
  "categories.title": "Categories",
  "categories.subtitle": "Catalog tree in the bot and storefront",
  "categories.new": "+ Category",
  "categories.empty":
    "No categories yet. Products without a category appear on the first catalog screen.",
  "categories.col.name": "Name",
  "categories.col.order": "Order",
  "categories.col.visible": "Visible",
  "categories.deleteConfirm": "Delete the category?",
  "categories.edit": "Edit category",
  "categories.create": "New category",
  "categories.parent": "Parent category",
  "categories.root": "— catalog root —",
  "categories.showToCustomers": "Show to customers",
  "categories.layout.title": "Top row on the storefront",
  "categories.layout.hint":
    "Which categories buyers see first in the Mini App and on the storefront.",
  "categories.layout.tree": "Root folders, like in the bot",
  "categories.layout.flat": "All categories in one row",
  "categories.layout.custom": "Custom list and order",
  "categories.layout.add": "Add a category…",
  "categories.layout.empty": "The list is empty — root folders will be shown.",
  "categories.layout.up": "Up",
  "categories.layout.down": "Down",
  "categories.layout.remove": "Remove",
  "categories.layout.saved": "Saved",
  "modules.title": "Modules",
  "modules.subtitle":
    "What already works in your shop and what can be added. The price is a one-time setup; after a request we contact you and enable the module.",
  "modules.on": "enabled",
  "modules.soon": "soon",
  "modules.included": "no extra charge",
  "modules.askEnable": "Ask to enable",
  "locked.title": "“{module}” is not connected",
  "locked.text": "This section starts working once the module is connected to your shop.",
  "locked.price": "Connection is a one-time {price} ₸.",
  "locked.free": "Included in your plan at no extra charge: send a request and we will turn it on.",
  "locked.open": "Open “Modules”",
  "locked.back": "Back to “Overview”",
  "locked.pricelist.title": "Price-list consultant is off",
  "locked.pricelist.text":
    "The knowledge base, catalog photos, price list and tasks work together with the price-list consultant. The FrogFlow operator turns it on — write to support.",
  "locked.support": "Write to support",
  "modules.requested": "Request sent",
  "modules.connectFor": "Enable for {price} ₸",
  "modules.connect": "Enable",
};

export const en: Dict = {
  ...baseEn,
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

export default en;
