import { describe, expect, it } from "vitest";
import { adminT, type AdminKey } from "@/app/i18n/admin";
import { SUPPORTED_LOCALES } from "@/core/i18n/locale";
import {
  adminPageAvailable,
  buildAdminNav,
  builderWorkspace,
  consultantWorkspace,
  navKey,
  WORKSPACE_PAGES,
  type NavShop,
} from "./nav-model";

const shop = (over: Partial<NavShop> = {}): NavShop => ({
  role: "owner",
  vertical: "confectionery",
  modules: {},
  ticketsOpen: 0,
  homeworkWaiting: 0,
  undelivered: 0,
  ...over,
});
const labels = (s: NavShop) =>
  buildAdminNav(s).groups.flatMap((g) =>
    g.items.map((i) => `${i.to}${i.hash ? `#${i.hash}` : ""}`),
  );

describe("меню админки", () => {
  it("магазин подписок по классам: короткое меню, обзор — «Классы и недели»", () => {
    const subs = shop({
      vertical: "digital",
      gradeSubs: true,
      modules: {
        shop: true,
        coupons: true,
        dashboard: true,
        broadcasts: true,
        instagram: true,
        vip: true,
        web_storefront: true,
        courses: true,
      },
    });
    const nav = buildAdminNav(subs);
    const all = labels(subs);
    expect(nav.overview.to).toBe("/admin/grade-subs");
    expect(nav.pinned).not.toContain("/admin/grade-subs");
    expect(all[0]).toBe("/admin/grade-subs");
    for (const p of ["/admin/orders", "/admin/products", "/admin/broadcasts", "/admin/analytics"])
      expect(all).toContain(p);
    for (const p of [
      "/admin/categories",
      "/admin/collections",
      "/admin/instagram",
      "/admin/vip",
      "/admin/students",
      "/admin/share",
    ])
      expect(all).not.toContain(p);
    expect(nav.primary.map((i) => i.to)).toEqual([
      "/admin/grade-subs",
      "/admin/orders",
      "/admin/analytics",
      "/admin/products",
    ]);
  });

  it("«Свой бот» — только магазину с открытым разделом и не ниже менеджера", () => {
    expect(labels(shop())).not.toContain("/admin/builder");
    expect(labels(shop({ builder: true }))).toContain("/admin/builder");
    expect(labels(shop({ builder: true, role: "manager" }))).toContain("/admin/builder");
    expect(labels(shop({ builder: true, role: "viewer" }))).not.toContain("/admin/builder");
  });

  it("«Свой бот» с регистрации: только бот, его данные, настройки, помощь и поддержка", () => {
    const own = shop({
      vertical: "digital",
      builder: true,
      builderOnly: true,
      modules: { shop: true, broadcasts: true, dashboard: true, manager_chat: true, coupons: true },
      undelivered: 3,
    });
    expect(builderWorkspace(own)).toBe(true);
    const nav = buildAdminNav(own);
    expect(nav.groups.flatMap((g) => g.items.map(navKey))).toEqual([
      "/admin/builder",
      "/admin/builder?tab=data",
      "/admin/builder?tab=clients",
      "/admin/builder?tab=mail",
      "/admin/settings",
      "/admin/billing",
      "/admin/ai-balance",
      "/admin/community",
      "/admin/log",
      "/admin/support",
      "/admin/news",
      "/admin/help/start",
      "/admin/help/guide",
      "/admin/help/trouble",
    ]);
    expect(nav.pinned).toEqual([
      "/admin/builder",
      "/admin/builder?tab=data",
      "/admin/builder?tab=clients",
      "/admin/builder?tab=mail",
    ]);
    expect(nav.primary.map(navKey)).toEqual([
      "/admin",
      "/admin/builder",
      "/admin/builder?tab=data",
      "/admin/settings",
    ]);
    expect(nav.assistant?.to).toBe("/admin/assistant");
    // Страницы магазина по прямой ссылке открываются, их просто нет в меню.
    expect(adminPageAvailable(own, "/admin/orders")).toBe(true);
    // Менеджеру — бот и данные, без настроек и оплаты; просмотрщику бота нет.
    expect(labels({ ...own, role: "manager" })).not.toContain("/admin/billing");
    expect(labels({ ...own, role: "manager" })).toContain("/admin/builder");
    expect(labels({ ...own, role: "viewer" })).not.toContain("/admin/builder");
    // Раздел без отметки регистрации (открыт служебно) — меню магазина как было.
    expect(builderWorkspace(shop({ builder: true }))).toBe(false);
    expect(labels(shop({ builder: true }))).toContain("/admin/orders");
    // Отметка без открытого раздела ничего не значит.
    expect(builderWorkspace(shop({ builderOnly: true }))).toBe(false);
    for (const locale of SUPPORTED_LOCALES)
      for (const key of [
        "builder.nav.data",
        "builder.nav.clients",
        "builder.nav.mail",
        "builder.home.title",
        "builder.home.people",
      ] as const)
        expect(adminT(locale)(key as AdminKey), `${locale} ${key}`).not.toBe(key);
  });

  it("3D-студия показывает только рабочие страницы, даже с модулями магазина", () => {
    const studio = shop({
      vertical: "print3d",
      modules: { shop: true, warehouse: true, courses: true, broadcasts: true, dashboard: true },
      undelivered: 4,
      homeworkWaiting: 2,
    });
    expect(labels(studio)).toEqual([
      "/admin/settings",
      "/admin/support",
      "/admin/billing",
      "/admin/log",
    ]);
    expect(buildAdminNav(studio).primary.map((i) => i.to)).toEqual([
      "/admin",
      "/admin/settings",
      "/admin/support",
    ]);
    for (const path of [
      "/admin/orders",
      "/admin/orders/42",
      "/admin/products/new",
      "/admin/warehouse/journal",
    ])
      expect(adminPageAvailable(studio, path), path).toBe(false);
    expect(adminPageAvailable(shop(), "/admin/orders/42")).toBe(true);
    expect(adminPageAvailable(studio, "/admin/settings/")).toBe(true);
    expect(adminPageAvailable(studio, "/admin/help/guide")).toBe(true);
    expect(labels({ ...studio, role: "manager" })).toEqual(["/admin/support"]);
    expect(adminPageAvailable({ ...studio, role: "manager" }, "/admin/settings")).toBe(false);
    expect(labels({ ...studio, role: "accountant" })).toEqual(["/admin/billing"]);
  });

  it("ИИ-консультант — отдельный продукт: у магазина нет ни пункта меню, ни страницы, помощник есть", () => {
    for (const vertical of ["digital", "courses", "confectionery", "flowers"]) {
      const s = shop({ vertical, modules: { instagram: true, manager_chat: true } });
      expect(labels(s), vertical).not.toContain("/admin/consultant");
      expect(adminPageAvailable(s, "/admin/consultant"), vertical).toBe(false);
      expect(adminPageAvailable(s, "/admin/consultant/"), vertical).toBe(false);
      expect(buildAdminNav(s).assistant?.to, vertical).toBe("/admin/assistant");
    }
    for (const vertical of ["consultant", "consultant_universal"]) {
      const s = shop({ vertical });
      expect(labels(s), vertical).toContain("/admin/consultant");
      expect(adminPageAvailable(s, "/admin/consultant"), vertical).toBe(true);
    }
  });

  it("модуль выключен — пункта нет, включён — есть", () => {
    expect(labels(shop())).not.toContain("/admin/warehouse");
    expect(labels(shop())).not.toContain("/admin/broadcasts#giveaways");
    const on = labels(shop({ modules: { warehouse: true, giveaways: true } }));
    expect(on).toContain("/admin/warehouse");
    expect(on).toContain("/admin/broadcasts#giveaways");
  });

  it("группы: продажи, каталог, маркетинг, аналитика, помощь, настройки; пустые не рисуются", () => {
    const n = buildAdminNav(shop({ modules: { dashboard: true } }));
    expect(n.groups.map((g) => g.id)).toEqual([
      "sales",
      "catalog",
      "marketing",
      "analytics",
      "help",
      "settings",
    ]);
    expect(n.groups.find((g) => g.id === "help")!.items.map((i) => i.to)).toEqual([
      "/admin/help/start",
      "/admin/help/guide",
      "/admin/help/trouble",
    ]);
    const bare = buildAdminNav(shop({ role: "manager" }));
    expect(bare.groups.map((g) => g.id)).not.toContain("analytics");
  });

  it("нижняя панель — ровно четыре главных пункта", () => {
    expect(buildAdminNav(shop()).primary).toHaveLength(4);
    const chat = buildAdminNav(shop({ modules: { manager_chat: true } })).primary;
    expect(chat.map((i) => i.to)).toContain("/admin/chat");
  });

  it("консультант без продаж (BOVI): внизу консультант и прайс, не заказы и товары", () => {
    const bovi = shop({
      vertical: "consultant",
      modules: { shop: true, dm_shop: true, manager_chat: true },
      pricelist: {},
      sells: false,
    });
    expect(buildAdminNav(bovi).primary.map((i) => i.to)).toEqual([
      "/admin",
      "/admin/tasks",
      "/admin/chat",
      "/admin/pricelist",
    ]);
    // Без прайса и чата — покупатели.
    const bare = buildAdminNav(shop({ vertical: "consultant", sells: false })).primary;
    expect(bare.map((i) => i.to)).toEqual(["/admin", "/admin/consultant", "/admin/customers"]);
    // Комиссия с продаж — не ему.
    expect(labels(bovi)).not.toContain("/admin/commission");
    // Продаёт или не сказано — как раньше.
    for (const sells of [true, undefined]) {
      const n = buildAdminNav(shop({ vertical: "consultant", sells }));
      expect(n.primary.map((i) => i.to).slice(0, 3)).toEqual([
        "/admin",
        "/admin/orders",
        "/admin/products",
      ]);
      expect(labels(shop({ vertical: "consultant", sells }))).toContain("/admin/commission");
    }
  });

  it("консультант без продаж (BOVI): в меню нет разделов про продажу, его разделы на месте", () => {
    const all = {
      shop: true,
      dm_shop: true,
      manager_chat: true,
      web_storefront: true,
      warehouse: true,
      dashboard: true,
      profit: true,
      coupons: true,
      review_request: true,
      broadcasts: true,
      crm_pipeline: true,
      giveaways: true,
    } as const;
    const bovi = labels(
      shop({ vertical: "consultant", modules: all, pricelist: {}, sells: false }),
    );
    for (const gone of [
      "/admin/orders",
      "/admin/products",
      "/admin/categories",
      "/admin/collections",
      "/admin/warehouse",
      "/admin/analytics",
      "/admin/reports",
      "/admin/cost",
      "/admin/share",
      "/admin/discounts",
      "/admin/reviews",
      "/admin/commission",
      // Лента уведомлений знает только заказы и чеки — у консультанта она пуста.
      "/admin/notifications",
    ])
      expect(bovi, gone).not.toContain(gone);
    for (const kept of [
      "/admin/customers",
      "/admin/chat",
      "/admin/pipeline",
      "/admin/pricelist",
      "/admin/broadcasts",
      "/admin/broadcasts#giveaways",
      "/admin/consultant",
      "/admin/knowledge",
      "/admin/tasks",
      "/admin/settings",
      "/admin/modules",
      "/admin/billing",
    ])
      expect(bovi, kept).toContain(kept);
    // Пустые «Аналитика» и «Каталог» не рисуются; страницы консультанта — своей группой.
    const n = buildAdminNav(
      shop({ vertical: "consultant", modules: all, pricelist: {}, sells: false }),
    );
    expect(n.groups.map((g) => g.id)).not.toContain("analytics");
    expect(n.groups.map((g) => g.id)).not.toContain("catalog");
    // В боковом меню шесть страниц рабочего места закреплены сверху, по порядку.
    expect(n.pinned).toEqual([...WORKSPACE_PAGES]);
    // Каждая страница в меню один раз.
    expect(bovi.length).toBe(new Set(bovi).size);
    expect(buildAdminNav(shop({ vertical: "consultant" })).pinned).toBeUndefined();
    const settingsLabel = (s: NavShop) =>
      buildAdminNav(s)
        .groups.flatMap((g) => g.items)
        .find((i) => i.to === "/admin/settings")?.label;
    expect(settingsLabel(shop({ vertical: "consultant", sells: false }))).toBe("nav.groupSettings");
    expect(settingsLabel(shop({ vertical: "consultant" }))).toBe("nav.settings");
    // Тот же набор модулей у продающего — всё на месте.
    for (const sells of [true, undefined]) {
      const selling = labels(shop({ vertical: "consultant", modules: all, sells }));
      for (const x of ["/admin/orders", "/admin/products", "/admin/analytics", "/admin/share"])
        expect(selling, x).toContain(x);
    }
  });

  it("рабочее место консультанта: только у не продающего с прайсом", () => {
    expect(consultantWorkspace({ sells: false, pricelist: {} })).toBe(true);
    expect(consultantWorkspace({ sells: false })).toBe(false);
    expect(consultantWorkspace({ sells: true, pricelist: {} })).toBe(false);
    expect(consultantWorkspace({ pricelist: {} })).toBe(false);
  });

  it("рабочее место консультанта: бейдж задач, роли, без чата нет «Диалогов»", () => {
    const ws = (over: Partial<NavShop>) =>
      buildAdminNav(
        shop({ vertical: "consultant", pricelist: {}, sells: false, modules: {}, ...over }),
      );
    const owner = ws({ consultantTasksOpen: 3, modules: { manager_chat: true }, chatUnread: 2 });
    const items = owner.groups.flatMap((g) => g.items);
    expect(owner.groups[0]?.id).toBe("consultant");
    expect(items.find((i) => i.to === "/admin/tasks")?.badge).toEqual({ value: 3, tone: "warn" });
    expect(items.find((i) => i.to === "/admin/chat")?.label).toBe("ws.nav.dialogs");
    expect(items.find((i) => i.to === "/admin/chat")?.badge?.value).toBe(2);
    expect(ws({ consultantTasksOpen: 0 }).groups[0]?.items[0]?.badge).toBeUndefined();
    expect(ws({ consultantTasksOpen: null }).groups[0]?.items[0]?.badge).toBeUndefined();
    // Без модуля чата — без «Диалогов»; просмотрщику задачи не видны.
    expect(ws({}).pinned).toEqual([
      "/admin/tasks",
      "/admin/pricelist",
      "/admin/media",
      "/admin/knowledge",
      "/admin/consultant",
    ]);
    expect(ws({ role: "viewer" }).pinned).not.toContain("/admin/tasks");
    expect(ws({ role: "manager" }).pinned).toContain("/admin/tasks");
  });

  it("продающий магазин: меню как раньше, без страниц рабочего места", () => {
    for (const over of [
      { vertical: "confectionery", pricelist: {} },
      { vertical: "consultant", pricelist: {}, sells: true },
      { vertical: "consultant", pricelist: {} },
    ] as Partial<NavShop>[]) {
      const n = buildAdminNav(shop({ modules: { manager_chat: true }, ...over }));
      const l = n.groups.flatMap((g) => g.items.map((i) => i.to));
      expect(l).not.toContain("/admin/tasks");
      expect(l).not.toContain("/admin/knowledge");
      expect(n.groups.map((g) => g.id)).not.toContain("consultant");
      expect(n.pinned).toBeUndefined();
      expect(n.primary.map((i) => i.to)).toEqual([
        "/admin",
        "/admin/orders",
        "/admin/products",
        "/admin/chat",
      ]);
    }
  });

  it("бухгалтер видит только заказы, аналитику и оплату", () => {
    const l = labels(
      shop({ role: "accountant", modules: { dashboard: true, profit: true, broadcasts: true } }),
    );
    expect(l).toEqual([
      "/admin/orders",
      "/admin/notifications",
      "/admin/analytics",
      "/admin/reports",
      "/admin/cost",
      "/admin/billing",
    ]);
  });

  it("не владелец не видит настройки, модули, журнал, оплату тарифа и баланс ИИ", () => {
    for (const role of ["manager", "viewer"] as const) {
      const l = labels(shop({ role }));
      for (const p of [
        "/admin/settings",
        "/admin/modules",
        "/admin/log",
        "/admin/billing",
        "/admin/ai-balance",
      ])
        expect(l).not.toContain(p);
    }
    expect(labels(shop({ role: "owner" }))).toContain("/admin/billing");
  });

  it("школа: курсы и ученики идут вперёд каталога", () => {
    const n = buildAdminNav(shop({ vertical: "courses", modules: { courses: true } }));
    expect(n.groups.map((g) => g.id).slice(0, 3)).toEqual(["sales", "learning", "catalog"]);
  });

  it("бейджи: домашние задания, чат, недоставленное", () => {
    const all = buildAdminNav(
      shop({
        modules: { courses: true, manager_chat: true },
        homeworkWaiting: 2,
        chatUnread: 3,
        undelivered: 1,
      }),
    ).groups.flatMap((g) => g.items);
    expect(all.find((i) => i.to === "/admin/homework")?.badge?.value).toBe(2);
    expect(all.find((i) => i.to === "/admin/chat")?.badge?.value).toBe(3);
    expect(all.find((i) => i.to === "/admin/undelivered")?.badge?.tone).toBe("danger");
  });

  it("все подписи меню переведены на 4 языка", () => {
    const n = buildAdminNav(
      shop({
        modules: {
          warehouse: true,
          giveaways: true,
          manager_chat: true,
          helpdesk: true,
          crm_pipeline: true,
          review_request: true,
          courses: true,
          dashboard: true,
          profit: true,
          instagram: true,
          vip: true,
          quiz: true,
          broadcasts: true,
          coupons: true,
        },
        undelivered: 1,
        pricelist: {},
      }),
    );
    const keys: AdminKey[] = [n.overview, ...n.groups.flatMap((g) => g.items)].map((i) => i.label);
    keys.push(
      ...n.groups.map((g) => g.label),
      "nav.more",
      "nav.moreTitle",
      "nav.close",
      "nav.bottomBar",
    );
    const ws = buildAdminNav(
      shop({
        vertical: "consultant",
        pricelist: {},
        sells: false,
        modules: { manager_chat: true },
      }),
    );
    keys.push(...ws.groups.flatMap((g) => [g.label, ...g.items.map((i) => i.label)]));
    for (const l of SUPPORTED_LOCALES)
      for (const k of keys) expect(adminT(l)(k as AdminKey), `${l}:${k}`).not.toBe(k);
    // не откат на русский там, где слово другое
    expect(adminT("en")("nav.groupSales")).toBe("Sales");
    expect(adminT("kk")("nav.groupSales")).not.toBe(adminT("ru")("nav.groupSales"));
  });
});
