import { describe, expect, it } from "vitest";
import { catalogSearchView } from "./smart-search-view";

const word = [{ id: "pie" }];
const model = [{ id: "cake" }];

describe("что показать на витрине", () => {
  it("модель вернула товары — их и видит покупатель, даже если поиск по словам что-то нашёл", () => {
    expect(catalogSearchView(word, { state: "ok", items: model })).toEqual({
      items: model,
      fromModel: true,
    });
  });

  it.each(["idle", "loading", "busy", "none"] as const)(
    "состояние «%s» — остаётся поиск по словам",
    (state) => {
      expect(catalogSearchView(word, { state, items: [] })).toEqual({
        items: word,
        fromModel: false,
      });
    },
  );

  it("пустой ответ модели — поиск по словам", () => {
    expect(catalogSearchView(word, { state: "ok", items: [] })).toEqual({
      items: word,
      fromModel: false,
    });
  });
});
