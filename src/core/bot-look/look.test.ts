import { describe, expect, it } from "vitest";
import type { Tenant } from "@/core/tenant/types";
import {
  arrangeMenu,
  lookAction,
  menuProblem,
  offeredLocales,
  ownText,
  parseBotLook,
  startLocale,
  withPast,
  type BotMenu,
  type MenuCell,
} from "./look";

const rows: MenuCell[][] = [
  [
    { key: "catalog", text: "📚 Каталог" },
    { key: "search", text: "🔍 Поиск" },
  ],
  [
    { key: "cart", text: "🛒 Корзина" },
    { key: "myOrders", text: "📋 Мои заказы" },
  ],
  [{ key: "contact", text: "💬 Написать" }],
];
const keys = (menu: BotMenu | undefined, locale: "ru" | "kk" = "ru") =>
  arrangeMenu(rows, menu, locale).map((r) => r.map((c) => c.key));
const tenant = (settings: object, multi = true) =>
  ({ settings, modules: { multi_language: multi } }) as unknown as Tenant;

describe("языки бота", () => {
  it("без настройки — все четыре при «Мультиязычности», один основной без неё", () => {
    expect(offeredLocales(tenant({}))).toEqual(["ru", "kk", "en", "uz"]);
    expect(offeredLocales(tenant({ default_locale: "kk" }, false))).toEqual(["kk"]);
  });
  it("предлагаются только выбранные и в выбранном порядке", () => {
    const t = tenant({ bot_look: { languages: ["kk", "ru"] } });
    expect(offeredLocales(t)).toEqual(["kk", "ru"]);
  });
  it("без «Мультиязычности» остаётся один язык, даже если раньше выбрали два", () => {
    expect(offeredLocales(tenant({ bot_look: { languages: ["kk", "ru"] } }, false))).toEqual([
      "ru",
    ]);
    expect(offeredLocales(tenant({ bot_look: { languages: ["kk"] } }, false))).toEqual(["kk"]);
  });
  it("язык по умолчанию, которого бот больше не предлагает, уступает первому выбранному", () => {
    expect(
      startLocale(tenant({ default_locale: "ru", bot_look: { languages: ["uz", "kk"] } })),
    ).toBe("uz");
    expect(
      startLocale(tenant({ default_locale: "kk", bot_look: { languages: ["uz", "kk"] } })),
    ).toBe("kk");
  });
});

describe("меню бота", () => {
  it("без настройки меню прежнее", () => {
    expect(arrangeMenu(rows, undefined, "ru")).toEqual(rows);
  });
  it("порядок, скрытые и свои названия по языкам", () => {
    const menu: BotMenu = {
      rows: [["contact"], ["cart", "catalog"]],
      hidden: ["search"],
      labels: { catalog: { ru: "Духи" } },
    };
    expect(keys(menu)).toEqual([["contact"], ["cart", "catalog"], ["myOrders"]]);
    expect(arrangeMenu(rows, menu, "ru")[1]![1]!.text).toBe("Духи");
    expect(arrangeMenu(rows, menu, "kk")[1]![1]!.text).toBe("📚 Каталог");
  });
  it("кнопка выключенного модуля не появляется, новая — встаёт в конец", () => {
    expect(keys({ rows: [["quiz", "catalog"], ["search"], ["cart"], ["myOrders"]] })).toEqual([
      ["catalog"],
      ["search"],
      ["cart"],
      ["myOrders"],
      ["contact"],
    ]);
  });
  it("скрыли всё — меню прежнее: покупатель без кнопок не останется", () => {
    expect(keys({ hidden: ["catalog", "search", "cart", "myOrders", "contact"] })).toHaveLength(3);
  });
  it("своя кнопка: название и ответ на языке покупателя, нет перевода — на том, что есть", () => {
    const own = [{ id: "a1", label: { ru: "Адрес" }, text: { ru: "Абая, 1", kk: "Абай, 1" } }];
    expect(keys({ own })).toEqual([...rows.map((r) => r.map((c) => c.key)), ["own:a1"]]);
    expect(arrangeMenu(rows, { own }, "kk").at(-1)![0]!.text).toBe("Адрес");
    expect(ownText(own[0]!, "kk")).toBe("Абай, 1");
    expect(ownText(own[0]!, "uz")).toBe("Абая, 1");
  });
});

describe("нажатие", () => {
  it("узнаёт новое название на любом языке и прежнее со старой клавиатуры", () => {
    const menu: BotMenu = {
      labels: { catalog: { ru: "Ароматы", kk: "Иіссулар" } },
      own: [{ id: "a1", label: { ru: "Адрес" }, text: { ru: "Абая, 1" } }],
      past: [{ text: "Духи", key: "catalog" }],
    };
    expect(lookAction(menu, "Ароматы")).toBe("catalog");
    expect(lookAction(menu, "Иіссулар")).toBe("catalog");
    expect(lookAction(menu, " Адрес ")).toBe("own:a1");
    expect(lookAction(menu, "Духи")).toBe("catalog");
    expect(lookAction(menu, "Привет")).toBeNull();
  });
  it("после переименования прежнее название запоминается, занятое другой кнопкой — нет", () => {
    const prev: BotMenu = { labels: { catalog: { ru: "Духи" }, cart: { ru: "Сумка" } } };
    const next: BotMenu = { labels: { catalog: { ru: "Ароматы" }, search: { ru: "Сумка" } } };
    expect(withPast(prev, next).past).toEqual([{ text: "Духи", key: "catalog" }]);
  });
  it("удалённая своя кнопка тоже запоминается: бот ответит меню, а не поиском", () => {
    const prev: BotMenu = { own: [{ id: "a1", label: { ru: "Адрес" }, text: { ru: "Абая" } }] };
    expect(lookAction(withPast(prev, {}), "Адрес")).toBe("own:a1");
  });
});

describe("проверка перед сохранением", () => {
  const standard = { catalog: ["📚 Каталог", "📚 Katalog"], search: ["🔍 Поиск"] };
  it("два одинаковых названия или чужое стандартное — ошибка", () => {
    expect(
      menuProblem({ labels: { catalog: { ru: "Меню" }, search: { kk: "меню" } } }, standard),
    ).toEqual({ kind: "same", text: "меню" });
    expect(menuProblem({ labels: { search: { ru: "📚 Каталог" } } }, standard)?.kind).toBe("same");
  });
  it("одно название у одной кнопки на разных языках — можно", () => {
    expect(menuProblem({ labels: { catalog: { ru: "Menu", kk: "Menu" } } }, standard)).toBeNull();
  });
  it("название командой и слова отписки не проходят", () => {
    expect(menuProblem({ labels: { catalog: { ru: "/start" } } }, standard)?.kind).toBe("reserved");
    expect(menuProblem({ labels: { catalog: { ru: "Отписаться" } } }, standard)?.kind).toBe(
      "reserved",
    );
  });
  it("своя кнопка без названия или без ответа — ошибка", () => {
    expect(menuProblem({ own: [{ id: "a", label: {}, text: { ru: "x" } }] }, standard)?.kind).toBe(
      "ownLabel",
    );
    expect(menuProblem({ own: [{ id: "a", label: { ru: "А" }, text: {} }] }, standard)?.kind).toBe(
      "ownText",
    );
  });
});

describe("разбор настроек", () => {
  it("чужое и лишнее отбрасывается", () => {
    expect(
      parseBotLook({
        languages: ["kk", "de", "kk"],
        menu: {
          rows: [["catalog", "xx", "catalog"], [], ["own:zz", "cart"]],
          hidden: ["search", 5],
          labels: { catalog: { ru: "  Ду\nхи ", de: "x" }, xx: { ru: "y" } },
          own: [{ id: "a1", label: { ru: "Сайт" }, text: { ru: "Вот" }, url: "javascript:1" }, 7],
          past: [
            { text: "Б", key: "cart" },
            { text: "", key: "cart" },
          ],
        },
      }),
    ).toEqual({
      languages: ["kk"],
      menu: {
        rows: [["catalog"], ["cart"]],
        hidden: ["search"],
        labels: { catalog: { ru: "Ду хи" } },
        own: [{ id: "a1", label: { ru: "Сайт" }, text: { ru: "Вот" } }],
        past: [{ text: "Б", key: "cart" }],
      },
    });
    expect(parseBotLook({ languages: [], menu: null })).toBeUndefined();
    expect(parseBotLook("x")).toBeUndefined();
  });
});
