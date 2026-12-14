/**
 * Меню админки продавца: группы и пункты по модулям, роли и нише. Чистая
 * функция — страница только рисует результат, а тест проверяет состав.
 * Разделы выключенных модулей не рисуются совсем (не «серые»).
 */
import type { AdminKey } from "@/app/i18n/admin";
import { roleAllows, type AdminRole } from "@/core/auth/roles";
import type { ModuleKey } from "@/core/modules/registry";
import { notificationsInNav } from "@/app/admin/notifications-visible";

export type NavItem = {
  /** Путь маршрута. */
  to: string;
  /** Ключ подписи в словаре админки (`nav.*`, `warehouse.nav` …). */
  label: AdminKey;
  /** Якорь внутри страницы (раздел «Розыгрыши» живёт в «Рассылках»). */
  hash?: string;
  /** Число рядом с подписью (непрочитанное, ждёт проверки). */
  badge?: { value: number; tone: "accent" | "warn" | "danger" };
  /** Подсвечивать только на точном совпадении пути. */
  exact?: boolean;
};

export type NavGroup = { id: string; label: AdminKey; items: NavItem[] };

export type NavShop = {
  role: string;
  vertical: string;
  modules: Partial<Record<ModuleKey, boolean>>;
  pricelist?: unknown;
  /**
   * Продаёт ли клиент (`sellsNow`). Консультант без продаж (BOVI) не начинает
   * с заказов и товаров: внизу — консультант и прайс, а в меню нет разделов
   * про продажу (заказы, товары, склад, аналитика продаж, скидки, отзывы о
   * покупках, «Поделиться магазином»). Страницы по прямой ссылке открываются.
   * Нет значения — продаёт.
   */
  sells?: boolean;
  /** Магазин смотрит в v4: меню из десяти экранов. Нет значения — меню v3. */
  platform?: "v3" | "v4";
  chatUnread?: number | null;
  /**
   * Открытые задачи консультанта (передачи менеджеру) — бейдж «Задачи» в
   * рабочем месте консультанта. null/нет — не известно, бейджа нет.
   */
  consultantTasksOpen?: number | null;
  /**
   * Число моделей каталога, по которым покупатели просили фото/видео, а медиа нет.
   * Бейдж «Фото и видео» в рабочем месте консультанта.
   */
  consultantMediaDemands?: number | null;
  ticketsOpen: number;
  /** Непрочитанные новости платформы — бейдж «Что нового». */
  newsUnread?: number;
  /** Непрочитанные ответы поддержки — бейдж «Поддержка». */
  supportUnread?: number;
  homeworkWaiting: number;
  undelivered: number;
};

export type AdminNav = {
  overview: NavItem;
  groups: NavGroup[];
  /** Четыре главных пункта нижней панели телефона (остальное — за «Ещё»). */
  primary: NavItem[];
  /**
   * Закреплённые под «Обзором» в боковом меню (в группах их тогда нет):
   * магазину — «Заказы» и «Входящие», консультанту без продаж — консультант,
   * прайс и «Входящие». Нет значения — как у магазина.
   */
  pinned?: string[];
};

const PHYSICAL = new Set(["confectionery", "flowers"]);

/**
 * Рабочее место консультанта: клиент не продаёт (`sells === false`) и
 * отвечает по прайсу (BOVI). Тогда меню — страницы сверху: «Обзор»,
 * «Задачи», «Диалоги», «Прайс», «Фото и видео», «База знаний», «Настройки бота».
 */
export function consultantWorkspace(shop: { sells?: boolean; pricelist?: unknown }): boolean {
  return shop.sells === false && Boolean(shop.pricelist);
}

/** Страницы рабочего места консультанта под «Обзором», по порядку. */
export const WORKSPACE_PAGES = [
  "/admin/tasks",
  "/admin/chat",
  "/admin/pricelist",
  "/admin/media",
  "/admin/knowledge",
  "/admin/consultant",
] as const;

function compact<T>(xs: (T | false | null | undefined)[]): T[] {
  return xs.filter((x): x is T => Boolean(x));
}

export function buildAdminNav(shop: NavShop): AdminNav {
  const m = shop.modules;
  const owner = shop.role === "owner";
  // Настройки, тексты бота и журнал — владельцу и администратору; тариф и платежи — только владельцу.
  const admin = roleAllows(shop.role as AdminRole, "admin");
  const school = shop.vertical === "courses";
  const physical = PHYSICAL.has(shop.vertical);
  const sells = shop.sells !== false;
  const overview: NavItem = { to: "/admin", label: "nav.overview", exact: true };
  const orders: NavItem = { to: "/admin/orders", label: "nav.orders" };

  if (shop.vertical === "print3d") {
    const settings = admin && { to: "/admin/settings", label: "nav.groupSettings" as const };
    const support = shop.role !== "accountant" && {
      to: "/admin/support",
      label: "support.nav" as const,
      badge:
        (shop.supportUnread ?? 0) > 0
          ? { value: shop.supportUnread!, tone: "accent" as const }
          : undefined,
    };
    const billing = (owner || shop.role === "accountant") && {
      to: "/admin/billing",
      label: "billing.nav" as const,
    };
    const items = compact<NavItem>([
      settings,
      support,
      billing,
      admin && { to: "/admin/log", label: "audit.nav" },
    ]);
    return {
      overview,
      groups: [{ id: "settings", label: "nav.groupSettings", items }],
      primary: compact<NavItem>([
        overview,
        settings,
        support,
        shop.role === "accountant" && billing,
      ]),
      pinned: items.map((i) => i.to),
    };
  }

  if (shop.platform === "v4" && shop.role === "accountant") {
    // Бухгалтеру магазина v4 — «Заказы (v4)» без имён покупателей, сверка дня и
    // оплата тарифа. Страницы v3 (аналитика, отчёты) у магазина v4 закрыты.
    const v4Orders: NavItem = { to: "/admin/v4-orders", label: "nav.v4Orders" };
    const items: NavItem[] = [
      v4Orders,
      { to: "/admin/v4-money", label: "nav.v4Money" },
      { to: "/admin/billing", label: "billing.nav" },
    ];
    return {
      overview: v4Orders,
      groups: [{ id: "sales", label: "nav.groupSales", items }],
      primary: items,
      pinned: ["/admin/v4-orders"],
    };
  }

  // Магазин на v4 — всегда меню v4: страницы v3 у него закрыты. Консультант без
  // продаж получает его без заказов, денег, каталога и промокодов (разбор 22.8).
  if (shop.platform === "v4") {
    return v4AdminNav(shop, sells && !consultantWorkspace(shop));
  }

  if (shop.role === "accountant") {
    // Бухгалтеру — обзор, заказы, аналитика, прибыль, журнал склада и оплата тарифа.
    const groups: NavGroup[] = [
      {
        id: "sales",
        label: "nav.groupSales",
        items: [orders, { to: "/admin/notifications", label: "bell.nav" }],
      },
      {
        id: "analytics",
        label: "nav.groupAnalytics",
        items: compact<NavItem>([
          m.dashboard && { to: "/admin/analytics", label: "nav.analytics" },
          m.dashboard && { to: "/admin/reports", label: "reports.nav" },
          m.profit && { to: "/admin/cost", label: "cost.nav" },
          m.warehouse && { to: "/admin/warehouse/journal", label: "journal.nav" },
        ]),
      },
      {
        id: "settings",
        label: "nav.groupSettings",
        items: [{ to: "/admin/billing", label: "billing.nav" }],
      },
    ];
    return { overview, groups, primary: [overview, orders, ...groups[1]!.items].slice(0, 4) };
  }

  const homework: NavItem = {
    to: "/admin/homework",
    label: "homework.nav",
    badge: shop.homeworkWaiting > 0 ? { value: shop.homeworkWaiting, tone: "warn" } : undefined,
  };
  const chat: NavItem = {
    to: "/admin/chat",
    label: "nav.chat",
    badge: (shop.chatUnread ?? 0) > 0 ? { value: shop.chatUnread!, tone: "accent" } : undefined,
  };
  const products: NavItem = {
    to: "/admin/products",
    label: school ? "nav.courses" : "nav.products",
  };
  const customers: NavItem = { to: "/admin/customers", label: "nav.customers" };
  const consultant: NavItem = { to: "/admin/consultant", label: "nav.consultant" };
  const pricelist: NavItem = { to: "/admin/pricelist", label: "pricelist.nav" };

  const sales: NavGroup = {
    id: "sales",
    label: "nav.groupSales",
    items: compact<NavItem>([
      sells && orders,
      notificationsInNav(shop) && { to: "/admin/notifications", label: "bell.nav" },
      customers,
      m.manager_chat && chat,
      m.helpdesk &&
        m.manager_chat && {
          to: "/admin/tickets",
          label: "nav.tickets",
          badge: shop.ticketsOpen > 0 ? { value: shop.ticketsOpen, tone: "accent" } : undefined,
        },
      m.crm_pipeline && { to: "/admin/pipeline", label: "nav.pipeline" },
      sells && m.review_request && { to: "/admin/reviews", label: "nav.reviews" },
      shop.undelivered > 0 && {
        to: "/admin/undelivered",
        label: "nav.undelivered",
        badge: { value: shop.undelivered, tone: "danger" },
      },
    ]),
  };

  const learning: NavGroup = {
    id: "learning",
    label: "nav.groupLearning",
    items: compact<NavItem>([
      m.courses && { to: "/admin/students", label: "nav.students" },
      m.courses && homework,
    ]),
  };

  const catalog: NavGroup = {
    id: "catalog",
    label: "nav.groupCatalog",
    items: compact<NavItem>([
      sells && products,
      sells && { to: "/admin/categories", label: "nav.categories" },
      sells && m.web_storefront && { to: "/admin/collections", label: "collections.nav" },
      sells && m.warehouse && { to: "/admin/warehouse", label: "warehouse.nav" },
      Boolean(shop.pricelist) && pricelist,
    ]),
  };

  const marketing: NavGroup = {
    id: "marketing",
    label: "nav.groupMarketing",
    items: compact<NavItem>([
      sells && { to: "/admin/share", label: "share.nav" },
      (m.broadcasts || m.wa_broadcasts || m.winback || m.funnel) && {
        to: "/admin/broadcasts",
        label: "nav.broadcasts",
      },
      sells &&
        (m.coupons || m.gift_certificates || m.referral || m.limited_offers) && {
          to: "/admin/discounts",
          label: "nav.discounts",
        },
      m.giveaways && { to: "/admin/broadcasts", label: "nav.giveaways", hash: "giveaways" },
      m.instagram && { to: "/admin/instagram", label: "nav.instagram" },
      m.instagram && { to: "/admin/posts", label: "nav.posts" },
      m.vip && { to: "/admin/vip", label: "nav.vip" },
      m.quiz && { to: "/admin/quiz", label: "nav.quiz" },
      consultant,
    ]),
  };

  const analytics: NavGroup = {
    id: "analytics",
    label: "nav.groupAnalytics",
    items: compact<NavItem>([
      // Аналитика, отчёты и прибыль считают заказы и товары: без продаж там пусто.
      sells && m.dashboard && { to: "/admin/analytics", label: "nav.analytics" },
      sells && m.dashboard && { to: "/admin/reports", label: "reports.nav" },
      sells && m.profit && { to: "/admin/cost", label: "cost.nav" },
    ]),
  };

  const settings: NavGroup = {
    id: "settings",
    label: "nav.groupSettings",
    items: compact<NavItem>([
      admin && {
        to: "/admin/settings",
        // Без продаж в настройках нет оплаты — подпись не обещает её.
        label: physical ? "nav.settingsPhysical" : sells ? "nav.settings" : "nav.groupSettings",
      },
      owner && { to: "/admin/modules", label: "nav.modules" },
      owner && { to: "/admin/billing", label: "billing.nav" },
      owner && sells && { to: "/admin/commission", label: "commission.nav" },
      owner && { to: "/admin/ai-balance", label: "nav.aiBalance" },
      { to: "/admin/bot-preview", label: "nav.botPreview" },
      admin && { to: "/admin/bot-texts", label: "botTexts.nav" },
      { to: "/admin/community", label: "nav.community" },
      admin && { to: "/admin/log", label: "audit.nav" },
      {
        to: "/admin/support",
        label: "support.nav",
        badge:
          (shop.supportUnread ?? 0) > 0
            ? { value: shop.supportUnread!, tone: "accent" }
            : undefined,
      },
      {
        to: "/admin/news",
        label: "news.nav",
        badge: (shop.newsUnread ?? 0) > 0 ? { value: shop.newsUnread!, tone: "accent" } : undefined,
      },
    ]),
  };

  // «Помощь» — перед «Настройками»: быстрый старт, справочник по разделам, «что делать, если».
  const help: NavGroup = {
    id: "help",
    label: "help.nav",
    items: [
      { to: "/admin/help/start", label: "help.start" },
      { to: "/admin/help/guide", label: "help.guide" },
      { to: "/admin/help/trouble", label: "help.trouble" },
    ],
  };

  if (consultantWorkspace(shop)) {
    // Рабочее место консультанта: его страницы — своей группой, закреплённой сверху;
    // из «Продаж», «Каталога» и «Маркетинга» они уходят, чтобы не повторяться.
    const tasks: NavItem | null = roleAllows(shop.role as AdminRole, "manager")
      ? {
          to: "/admin/tasks",
          label: "ws.nav.tasks",
          badge:
            (shop.consultantTasksOpen ?? 0) > 0
              ? { value: shop.consultantTasksOpen!, tone: "warn" }
              : undefined,
        }
      : null;
    const dialogs: NavItem | null = m.manager_chat ? { ...chat, label: "ws.nav.dialogs" } : null;
    const price: NavItem = { to: "/admin/pricelist", label: "ws.nav.price" };
    const media: NavItem = {
      to: "/admin/media",
      label: "ws.nav.media",
      badge:
        (shop.consultantMediaDemands ?? 0) > 0
          ? { value: shop.consultantMediaDemands!, tone: "danger" }
          : undefined,
    };
    const knowledge: NavItem = { to: "/admin/knowledge", label: "ws.nav.knowledge" };
    const botSettings: NavItem = { to: "/admin/consultant", label: "ws.nav.botSettings" };
    const workspace: NavGroup = {
      id: "consultant",
      label: "ws.nav.group",
      items: compact<NavItem>([tasks, dialogs, price, media, knowledge, botSettings]),
    };
    const mine = new Set<string>(WORKSPACE_PAGES);
    const without = (g: NavGroup): NavGroup => ({
      ...g,
      items: g.items.filter((i) => i.hash || !mine.has(i.to)),
    });
    const groups = [
      workspace,
      ...[sales, catalog, learning, marketing, analytics, help, settings].map(without),
    ].filter((g) => g.items.length > 0);
    // «Фото и видео» — в меню; нижняя панель телефона прежняя, «База знаний» в ней остаётся.
    const primary = compact<NavItem>([overview, tasks, dialogs, price, knowledge]).slice(0, 4);
    return { overview, groups, primary, pinned: workspace.items.map((i) => i.to) };
  }

  const groups = (school ? [sales, learning, catalog] : [sales, catalog, learning])
    .concat([marketing, analytics, help, settings])
    .filter((g) => g.items.length > 0);
  const fourth = m.manager_chat ? chat : customers;
  if (!sells) {
    // Консультанту без продаж заказы и товары пусты: внизу — то, с чем он работает.
    const primary = compact<NavItem>([
      overview,
      consultant,
      Boolean(shop.pricelist) && pricelist,
      m.manager_chat && chat,
      customers,
    ]).slice(0, 4);
    const pinned = ["/admin/consultant", "/admin/pricelist", "/admin/chat"];
    return { overview, groups, primary, pinned };
  }
  return { overview, groups, primary: [overview, orders, products, fourth] };
}

/**
 * Магазин на v4: старый адрес, у которого уже есть страница v4, ведёт туда.
 * Страницы v3 читают данные v3, а у перенесённого магазина они не живые
 * (сервер их и так не откроет: guards.server, `{ v4: true }`). null — адрес
 * остаётся как есть.
 */
export function v4PageOf(
  shop: Pick<NavShop, "platform"> & { role?: string },
  pathname: string,
): string | null {
  if (shop.platform !== "v4") return null;
  const path = pathname.replace(/\/+$/, "") || "/admin";
  const under = (p: string) => path === p || path.startsWith(`${p}/`);
  // Бухгалтеру «Сегодня» закрыто: его начало — «Заказы (v4)».
  if (
    shop.role === "accountant" &&
    (path === "/admin" || under("/admin/v4-today") || under("/admin/v4-room"))
  )
    return "/admin/v4-orders";
  if (path === "/admin") return "/admin/v4-room";
  if (under("/admin/orders")) return "/admin/v4-orders";
  if (under("/admin/discounts")) return "/admin/v4-promos";
  if (under("/admin/reviews")) return "/admin/v4-reviews";
  if (under("/admin/broadcasts")) return "/admin/v4-growth";
  if (under("/admin/customers")) return "/admin/v4-buyers";
  if (under("/admin/tickets")) return "/admin/v4-tickets";
  if (under("/admin/pipeline")) return "/admin/v4-pipeline";
  if (under("/admin/chat")) return "/admin/v4-talks";
  if (
    ["/admin/products", "/admin/categories", "/admin/collections", "/admin/warehouse"].some(under)
  )
    return "/admin/v4-catalog";
  if (["/admin/students", "/admin/homework"].some(under)) return "/admin/v4-today";
  // Остальные страницы v3 магазину v4 не показываем вовсе (22.4): их серверные
  // функции закрыты (`err.auth.v4Closed`), и вместо смеси двух панелей — «Сегодня».
  if (path.startsWith("/admin/v4-") || V4_SHARED_PAGES.some(under)) return null;
  return shop.role === "accountant" ? "/admin/v4-orders" : "/admin/v4-room";
}

/**
 * Общие страницы, открытые магазину на v4: настройки (каналы, команда, выдача,
 * ключи), тариф и модули, журнал команды, помощь, правила Instagram и экран
 * «модуль не подключён». Их серверные функции принимают `{ v4: true }`.
 */
export const V4_SHARED_PAGES = [
  "/admin/settings",
  "/admin/billing",
  "/admin/modules",
  "/admin/locked",
  "/admin/log",
  "/admin/help",
  "/admin/instagram",
] as const;

/**
 * Меню магазина на v4 — разделы новой панели (большой план v4, 7 разделов). В меню
 * только страницы, которые магазин v4 действительно открывает: страницы v3 для
 * served_by=v4 закрыты (guards, `{ v4: true }`) и ведут на «Сегодня».
 */
function v4AdminNav(shop: NavShop, sells: boolean): AdminNav {
  const room: NavItem = { to: "/admin/v4-room", label: "nav.room", exact: true };
  const today: NavItem = { to: "/admin/v4-today", label: "nav.today", exact: true };
  const talks: NavItem = { to: "/admin/v4-talks", label: "nav.v4Talks" };
  const orders: NavItem = { to: "/admin/v4-orders", label: "nav.v4Orders" };
  const money: NavItem = { to: "/admin/v4-money", label: "nav.v4Money" };
  const catalog: NavItem = { to: "/admin/v4-catalog", label: "nav.v4Catalog" };
  const buyers: NavItem = { to: "/admin/v4-buyers", label: "nav.v4Buyers" };
  // Модули тарифа: рассылки и воронки, промокоды. Нет модуля — нет пункта.
  const growth: NavItem | false = (shop.modules.broadcasts === true ||
    shop.modules.funnel === true) && { to: "/admin/v4-growth", label: "nav.v4Broadcasts" };
  // Промокоды и баллы (121) на одной странице: пункт есть, если включён хоть один модуль.
  const promos: NavItem | false = (shop.modules.coupons === true ||
    shop.modules.loyalty === true ||
    shop.modules.limited_offers === true) && {
    to: "/admin/v4-promos",
    label: "nav.v4Promos",
  };
  const giveaways: NavItem | false = shop.modules.giveaways === true && {
    to: "/admin/v4-giveaways",
    label: "nav.giveaways",
  };
  // Обращения (127) — модуль helpdesk.
  const tickets: NavItem | false = shop.modules.helpdesk === true && {
    to: "/admin/v4-tickets",
    label: "nav.tickets",
  };
  // Воронка сделок (131) — модуль crm_pipeline.
  const pipeline: NavItem | false = shop.modules.crm_pipeline === true && {
    to: "/admin/v4-pipeline",
    label: "nav.pipeline",
  };
  // Оценки покупателей (124) — модуль review_request.
  const reviews: NavItem | false = shop.modules.review_request === true && {
    to: "/admin/v4-reviews",
    label: "nav.reviews",
  };
  const seller: NavItem = { to: "/admin/v4-seller", label: "nav.v4Seller" };
  const help: NavItem = { to: "/admin/help/start", label: "help.nav" };
  // Правила комментариев Instagram: DM шлёт автоматизация Zernio, вторую ступень — v4.
  const instagram: NavItem | false = shop.modules.instagram === true && {
    to: "/admin/instagram",
    label: "nav.instagram",
  };
  // Оплата тарифа — данные платформы, открыта и магазину на v4; видит только владелец.
  const billing: NavItem | false = shop.role === "owner" && {
    to: "/admin/billing",
    label: "billing.nav",
  };
  // «Ваш план»: тариф, срок и «Оплатить» (10.6) — тоже данные платформы, только владельцу.
  const plan: NavItem | false = shop.role === "owner" && {
    to: "/admin/modules",
    label: "nav.modules",
  };
  // Журнал команды — данные платформы (bot_events), владельцу и администратору.
  const log: NavItem | false = (shop.role === "owner" || shop.role === "admin") && {
    to: "/admin/log",
    label: "audit.nav",
  };
  // Настройки магазина (каналы, команда, выдача, юр. документы, ключи шлюзов) — общие
  // для обеих версий: страница v3 показывает магазину на v4 только их (settings/registry).
  const settings: NavItem | false = (shop.role === "owner" || shop.role === "admin") && {
    to: "/admin/settings",
    label: "nav.groupSettings",
  };
  if (!sells) {
    return {
      overview: room,
      groups: [
        { id: "v4-today", label: "nav.today", items: [room, today] },
        { id: "v4-talks", label: "nav.v4Talks", items: compact<NavItem>([talks, tickets]) },
        { id: "v4-buyers", label: "nav.v4Buyers", items: compact<NavItem>([buyers, pipeline]) },
        {
          id: "v4-growth",
          label: "nav.v4Growth",
          items: compact<NavItem>([growth, giveaways, instagram]),
        },
        {
          id: "v4-settings",
          label: "nav.v4Settings",
          items: compact<NavItem>([seller, settings, plan, billing, log, help]),
        },
      ],
      primary: [room, talks, buyers, seller],
      pinned: ["/admin/v4-talks"],
    };
  }
  return {
    overview: room,
    groups: [
      { id: "v4-today", label: "nav.today", items: [room, today] },
      { id: "v4-talks", label: "nav.v4Talks", items: compact<NavItem>([talks, tickets]) },
      { id: "v4-orders", label: "nav.v4Orders", items: [orders, money] },
      { id: "v4-catalog", label: "nav.v4Catalog", items: compact<NavItem>([catalog, reviews]) },
      { id: "v4-buyers", label: "nav.v4Buyers", items: compact<NavItem>([buyers, pipeline]) },
      {
        id: "v4-growth",
        label: "nav.v4Growth",
        items: compact<NavItem>([growth, promos, giveaways, instagram]),
      },
      {
        id: "v4-settings",
        label: "nav.v4Settings",
        items: compact<NavItem>([seller, settings, plan, billing, log, help]),
      },
    ],
    primary: compact<NavItem>([room, orders, catalog, promos]),
    pinned: ["/admin/v4-orders", "/admin/v4-catalog"],
  };
}

/** Старые ссылки на страницы магазина возвращают студию к её рабочему обзору. */
export function adminPageAvailable(shop: NavShop, pathname: string): boolean {
  if (shop.vertical !== "print3d") return true;
  const path = pathname.replace(/\/+$/, "");
  if (path === "/admin/help" || path.startsWith("/admin/help/")) return true;
  const nav = buildAdminNav(shop);
  return path === nav.overview.to || nav.groups.some((g) => g.items.some((i) => i.to === path));
}
