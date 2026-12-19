import { describe, expect, it, vi } from "vitest";
import { blocksNote, cleanBlock, panelHref } from "./blocks";
import type { CatalogEntry } from "./catalog-types";
import { scriptedAgentModel } from "./model";
import { runAssistant } from "./run";

describe("блоки ответа помощника", () => {
  it("ссылка — только страница своей панели, без адреса сайта, параметров и выхода вверх", () => {
    expect(panelHref("/admin/products", "admin")).toBe("/admin/products");
    expect(panelHref("/operator/clients", "operator")).toBe("/operator/clients");
    expect(panelHref("/operator/clients", "admin")).toBeNull();
    expect(panelHref("https://evil.example/admin", "admin")).toBeNull();
    expect(panelHref("//evil.example/admin", "admin")).toBeNull();
    expect(panelHref("/admin/orders?q=1", "admin")).toBeNull();
    expect(panelHref("/admin/../operator", "admin")).toBeNull();
    expect(panelHref("javascript:alert(1)", "admin")).toBeNull();
  });

  it("таблица: колонки обязательны, строки обрезаются по колонкам и до 30, числа остаются числами", () => {
    const rows = Array.from({ length: 40 }, (_, i) => [`№${i}`, i * 100, "лишнее"]);
    const t = cleanBlock(
      { type: "table", title: "Заказы", columns: ["Заказ", "Сумма"], rows },
      "admin",
    );
    expect(t).toMatchObject({ type: "table", title: "Заказы", columns: ["Заказ", "Сумма"] });
    expect("rows" in t && t.rows).toHaveLength(30);
    expect("rows" in t && t.rows[1]).toEqual(["№1", 100]);
    expect(cleanBlock({ type: "table", columns: [], rows: [[1]] }, "admin")).toHaveProperty(
      "error",
    );
    expect(
      cleanBlock({ type: "table", columns: Array(7).fill("x"), rows: [[1]] }, "admin"),
    ).toHaveProperty("error");
  });

  it("карточка с чужой ссылкой — отказ модели, а не тихая подмена", () => {
    expect(
      cleanBlock({ type: "card", title: "Заказ 152", lines: [], href: "https://x.y" }, "admin"),
    ).toHaveProperty("error");
    expect(
      cleanBlock(
        {
          type: "card",
          title: "Заказ 152",
          lines: [{ label: "Сумма", value: "4200 ₸" }, { label: "" }],
          href: "/admin/orders",
        },
        "admin",
      ),
    ).toEqual({
      type: "card",
      title: "Заказ 152",
      lines: [{ label: "Сумма", value: "4200 ₸" }],
      href: "/admin/orders",
    });
  });

  it("заметка для памяти разговора", () => {
    expect(
      blocksNote([
        { type: "table", title: "Заказы", columns: ["a"], rows: [[1], [2]] },
        { type: "link", label: "Каталог", href: "/admin/products" },
      ]),
    ).toBe("[таблица «Заказы»: 2 строк] [ссылка «Каталог»]");
  });

  it("show в разговоре: блоки уходят под ответ, ошибочный блок видит модель", async () => {
    const catalog: CatalogEntry[] = [];
    const model = scriptedAgentModel([
      {
        toolCalls: [
          {
            id: "1",
            name: "show",
            input: {
              blocks: [
                { type: "table", columns: ["Товар", "Остаток"], rows: [["001 Полотенце", 2]] },
                { type: "link", label: "Сайт", href: "https://evil.example" },
              ],
            },
          },
        ],
      },
      { text: "Мало осталось одного товара." },
    ]);
    const r = await runAssistant(
      { scope: "admin", model, text: "что заканчивается?", history: [], lang: "ru", about: "" },
      {
        catalog,
        invoke: vi.fn(),
        propose: vi.fn(),
        pay: { hold: async () => "ok", settle: async () => {}, release: async () => {} },
      },
    );
    expect(r.kind === "reply" && r.blocks).toEqual([
      { type: "table", columns: ["Товар", "Остаток"], rows: [["001 Полотенце", 2]] },
    ]);
    const seen = JSON.stringify(model.requests[1]!.messages.at(-1));
    expect(seen).toContain("link: нужны label и href");
    expect(model.requests[0]!.tools.map((t) => t.name)).toContain("show");
  });
});
