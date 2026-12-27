import { describe, expect, it } from "vitest";
import type { MenuCell } from "@/core/bot-look/look";
import type { BotLookView } from "../bot-look.server";
import { addOwn, draftOf, hide, menuOf, move, removeOwn, show, toggleJoin } from "./draft";

const cells: MenuCell[][] = [
  [
    { key: "catalog", text: "Каталог" },
    { key: "search", text: "Поиск" },
  ],
  [{ key: "cart", text: "Корзина" }],
  [{ key: "contact", text: "Написать" }],
];
const view = (menu: BotLookView["menu"] = {}) =>
  ({
    languages: ["ru", "kk"],
    start: "ru",
    rows: { ru: cells, kk: cells, en: cells, uz: cells },
    menu,
    welcome: { standard: {}, custom: {} },
  }) as unknown as BotLookView;

describe("правка меню на странице", () => {
  it("ничего не меняли — сохраняется обычное меню", () => {
    expect(menuOf(draftOf(view()), view())).toEqual({});
  });
  it("кнопка меняется местами с соседней, форма рядов остаётся", () => {
    const d = move(draftOf(view()), "cart", -1);
    expect(menuOf(d, view()).rows).toEqual([["catalog", "cart"], ["search"], ["contact"]]);
  });
  it("рядом с верхней и снова отдельно; больше трёх в ряд не встаёт", () => {
    const two = toggleJoin(draftOf(view()), "cart");
    expect(menuOf(two, view()).rows).toEqual([["catalog", "search", "cart"], ["contact"]]);
    expect(toggleJoin(two, "contact")).toEqual(two);
    expect(menuOf(toggleJoin(two, "cart"), view())).toEqual({});
  });
  it("скрыли первую в ряду — вторая встаёт на её место; вернули — в конец", () => {
    const d = hide(draftOf(view()), "catalog");
    expect(menuOf(d, view())).toEqual({ hidden: ["catalog"] });
    expect(menuOf(show(d, "catalog"), view()).rows).toEqual([
      ["search"],
      ["cart"],
      ["contact"],
      ["catalog"],
    ]);
  });
  it("последнюю кнопку скрыть нельзя", () => {
    let d = draftOf(view());
    for (const k of ["catalog", "search", "cart", "contact"] as const) d = hide(d, k);
    expect(d.items.map((i) => i.key)).toEqual(["contact"]);
  });
  it("своя кнопка добавляется в конец и удаляется целиком", () => {
    const d = addOwn(draftOf(view()), "a1");
    expect(d.items.at(-1)).toEqual({ key: "own:a1", join: false });
    expect(removeOwn(d, "a1")).toEqual(draftOf(view()));
  });
  it("скрытая кнопка выключенного модуля остаётся скрытой", () => {
    const v = view({ hidden: ["quiz"], labels: { catalog: { ru: "Духи" } } });
    expect(menuOf(draftOf(v), v)).toEqual({
      hidden: ["quiz"],
      labels: { catalog: { ru: "Духи" } },
    });
  });
});
