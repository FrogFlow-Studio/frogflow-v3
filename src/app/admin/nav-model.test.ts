import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { adminT, type AdminKey } from "@/app/i18n/admin";
import { SUPPORTED_LOCALES } from "@/core/i18n/locale";
import {
  adminPageAvailable,
  buildAdminNav,
  consultantWorkspace,
  v4PageOf,
  V4_SHARED_PAGES,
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

describe("места панели v4 — настоящие маршруты (разбор 22.1, 22.6)", () => {
  it("каждая страница v4 есть в меню магазина: новая страница без пункта роняет тест", () => {
    const pages = readdirSync("src/routes")
      .filter((f) => /^admin\._authed\.v4-[\w-]+\.tsx$/.test(f))
      .map((f) => `/admin/${f.replace(/^admin\._authed\./, "").replace(/\.tsx$/, "")}`);
    expect(pages.length).toBeGreaterThan(8);
    const all = buildAdminNav(
      shop({
        platform: "v4",
        vertical: "courses",
        modules: {
          broadcasts: true,
          funnel: true,
          coupons: true,
          giveaways: true,
          instagram: true,
          review_request: true,
          helpdesk: true,
          crm_pipeline: true,
        },
      }),
    );
    const inMenu = new Set(all.groups.flatMap((g) => g.items.map((i) => i.to)));
    expect(pages.filter((p) => !inMenu.has(p))).toEqual([]);
  });

  it("старые адреса v3 ведут на свою страницу v4, а не на «Сегодня» по умолчанию", () => {
    const v4 = { platform: "v4" as const };
    expect(v4PageOf(v4, "/admin/warehouse/stocktake")).toBe("/admin/v4-catalog");
    expect(v4PageOf(v4, "/admin/categories")).toBe("/admin/v4-catalog");
    expect(v4PageOf(v4, "/admin/reviews")).toBe("/admin/v4-reviews");
    expect(v4PageOf(v4, "/admin/customers/1")).toBe("/admin/v4-buyers");
    expect(v4PageOf(v4, "/admin/broadcasts")).toBe("/admin/v4-growth");
    expect(v4PageOf(v4, "/admin/help/start")).toBeNull();
  });

  it("страница v3 без пары в v4 магазину v4 не показывается — «Сегодня» (22.4)", () => {
    const v4 = { platform: "v4" as const };
    for (const p of ["/admin/analytics", "/admin/reports", "/admin/consultant", "/admin/vip"])
      expect(v4PageOf(v4, p)).toBe("/admin/v4-today");
    expect(v4PageOf({ ...v4, role: "accountant" }, "/admin/analytics")).toBe("/admin/v4-orders");
    for (const p of [...V4_SHARED_PAGES, "/admin/settings/channels", "/admin/v4-money"])
      expect(v4PageOf(v4, p)).toBeNull();
    expect(v4PageOf({ platform: "v3" as const }, "/admin/analytics")).toBeNull();
  });

  it("каждый пункт меню магазина v4 открывается, а не уводит на «Сегодня»", () => {
    for (const role of ["owner", "admin", "manager", "viewer", "accountant"] as const) {
      const n = buildAdminNav(
        shop({
          platform: "v4",
          role,
          modules: { broadcasts: true, coupons: true, giveaways: true, instagram: true },
        }),
      );
      const items = [n.overview, ...n.groups.flatMap((g) => g.items)];
      expect(items.filter((i) => v4PageOf({ platform: "v4", role }, i.to) !== null)).toEqual([]);
    }
  });
});

describe("меню магазина v4", () => {
  it("разделы новой панели, только страницы v4; телефон: сегодня, заказы, каталог, промокоды", () => {
    const n = buildAdminNav(
      shop({
        platform: "v4",
        modules: {
          manager_chat: true,
          dashboard: true,
          broadcasts: true,
          courses: true,
          instagram: true,
          coupons: true,
        },
        vertical: "courses",
      }),
    );
    expect(n.overview).toMatchObject({ to: "/admin/v4-today", label: "nav.today" });
    expect(n.primary.map((i) => i.to)).toEqual([
      "/admin/v4-today",
      "/admin/v4-orders",
      "/admin/v4-catalog",
      "/admin/v4-promos",
    ]);
    expect(n.groups.map((g) => g.label)).toEqual([
      "nav.today",
      "nav.v4Talks",
      "nav.v4Orders",
      "nav.v4Catalog",
      "nav.v4Buyers",
      "nav.v4Growth",
      "nav.v4Settings",
    ]);
    // Страницы v3 у магазина v4 закрыты — в меню их нет (кроме помощи, тарифа, журнала и
    // настроек: данные платформы; страница настроек показывает ему только общие разделы).
    const paths = n.groups.flatMap((g) => g.items.map((i) => i.to));
    for (const p of paths)
      expect(
        p === "/admin/help/start" ||
          p === "/admin/billing" ||
          // «Ваш план» с «Оплатить» (10.6): тариф — данные платформы.
          p === "/admin/modules" ||
          p === "/admin/log" ||
          p === "/admin/settings" ||
          // Правила комментариев: DM шлёт Zernio, «+» отвечает v4 (решение 06.12).
          p === "/admin/instagram" ||
          p.startsWith("/admin/v4-"),
        p,
      ).toBe(true);
    expect(paths).toContain("/admin/billing");
    expect(paths).toContain("/admin/modules");
    expect(paths).toContain("/admin/settings");
    // Модули тарифа: без промокодов и рассылок/воронок этих пунктов нет.
    const bare = buildAdminNav(shop({ platform: "v4", modules: {}, vertical: "courses" }));
    const barePaths = bare.groups.flatMap((g) => g.items.map((i) => i.to));
    expect(barePaths).not.toContain("/admin/v4-promos");
    expect(barePaths).not.toContain("/admin/v4-growth");
    expect(bare.primary.map((i) => i.to)).not.toContain("/admin/v4-promos");
    const manager = buildAdminNav(shop({ platform: "v4", role: "manager" }));
    expect(manager.groups.flatMap((g) => g.items.map((i) => i.to))).not.toContain("/admin/billing");
    expect(manager.groups.flatMap((g) => g.items.map((i) => i.to))).not.toContain("/admin/modules");
    // Журнал команды (данные платформы) — владельцу и администратору, не менеджеру.
    expect(paths).toContain("/admin/log");
    expect(manager.groups.flatMap((g) => g.items.map((i) => i.to))).not.toContain("/admin/log");
    expect(buildAdminNav(shop()).overview.to).toBe("/admin");
    const v3 = labels(shop({ modules: { dashboard: true, broadcasts: true } }));
    for (const path of ["/admin/orders", "/admin/products", "/admin/customers", "/admin/settings"])
      expect(v3, path).toContain(path);
    expect(buildAdminNav(shop()).overview.to).not.toBe("/admin/v4-today");
  });

  it("консультант без продаж на v4 — меню v4 без заказов, денег и каталога, страниц v3 нет (22.8)", () => {
    for (const extra of [{}, { pricelist: {} }]) {
      const n = buildAdminNav(
        shop({ platform: "v4", vertical: "consultant", sells: false, ...extra }),
      );
      expect(n.overview.to).toBe("/admin/v4-today");
      const paths = n.groups.flatMap((g) => g.items.map((i) => i.to));
      for (const p of [
        "/admin/v4-orders",
        "/admin/v4-money",
        "/admin/v4-catalog",
        "/admin/v4-promos",
      ])
        expect(paths, p).not.toContain(p);
      expect(paths).toContain("/admin/v4-talks");
      for (const p of paths)
        expect(
          p.startsWith("/admin/v4-") ||
            [
              "/admin/help/start",
              "/admin/billing",
              "/admin/modules",
              "/admin/log",
              "/admin/settings",
            ].includes(p),
          p,
        ).toBe(true);
    }
  });

  it("бухгалтер v4 видит «Заказы (v4)» и тариф; начало — заказы, не «Сегодня»", () => {
    const n = buildAdminNav(
      shop({ platform: "v4", role: "accountant", modules: { dashboard: true, warehouse: true } }),
    );
    expect(n.groups.flatMap((g) => g.items.map((i) => i.to))).toEqual([
      "/admin/v4-orders",
      "/admin/v4-money",
      "/admin/billing",
    ]);
    expect(n.overview.to).toBe("/admin/v4-orders");
    expect(v4PageOf({ platform: "v4", role: "accountant" }, "/admin")).toBe("/admin/v4-orders");
    expect(v4PageOf({ platform: "v4", role: "accountant" }, "/admin/v4-today")).toBe(
      "/admin/v4-orders",
    );
    expect(v4PageOf({ platform: "v4", role: "owner" }, "/admin")).toBe("/admin/v4-today");
  });

  it("консультант без продаж на v4 не получает меню v3: его страницы магазину v4 закрыты (22.8)", () => {
    const base = shop({
      sells: false,
      pricelist: { rows: 1 },
      modules: { manager_chat: true, courses: true },
    });
    expect(buildAdminNav({ ...base, platform: "v4" }).overview.to).toBe("/admin/v4-today");
    // На v3 — своё рабочее место, как было.
    expect(buildAdminNav(base).overview.to).not.toBe("/admin/v4-today");
  });
});

describe("магазин на v4: старые адреса", () => {
  it("ведут на готовые страницы v4, прочее v3 — «Сегодня», v3 не трогается", () => {
    const v4 = shop({ platform: "v4" });
    expect(v4PageOf(v4, "/admin")).toBe("/admin/v4-today");
    expect(v4PageOf(v4, "/admin/")).toBe("/admin/v4-today");
    expect(v4PageOf(v4, "/admin/orders")).toBe("/admin/v4-orders");
    expect(v4PageOf(v4, "/admin/orders/123")).toBe("/admin/v4-orders");
    expect(v4PageOf(v4, "/admin/discounts")).toBe("/admin/v4-promos");
    expect(v4PageOf(v4, "/admin/broadcasts")).toBe("/admin/v4-growth");
    expect(v4PageOf(v4, "/admin/customers/abc")).toBe("/admin/v4-buyers");
    expect(v4PageOf(v4, "/admin/chat")).toBe("/admin/v4-talks");
    expect(v4PageOf(v4, "/admin/products")).toBe("/admin/v4-catalog");
    expect(v4PageOf(v4, "/admin/warehouse")).toBe("/admin/v4-catalog");
    expect(v4PageOf(v4, "/admin/students")).toBe("/admin/v4-today");
    expect(v4PageOf(v4, "/admin/ordersx")).toBe("/admin/v4-today");
    expect(v4PageOf(v4, "/admin/v4-orders")).toBeNull();
    expect(v4PageOf(v4, "/admin/help/start")).toBeNull();
    expect(v4PageOf(shop(), "/admin/orders")).toBeNull();
  });
});

describe("меню админки", () => {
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
