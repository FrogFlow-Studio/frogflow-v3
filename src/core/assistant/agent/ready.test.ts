import { describe, expect, it, vi } from "vitest";
import type { CatalogEntry } from "./catalog-types";
import { scriptedAgentModel } from "./model";
import { pickProduct, productBrief, productChanges } from "./ready";
import { runAssistant, type AssistantDeps } from "./run";

/**
 * Готовые действия (шаг 2 развития, Яков 19.12): «товар 001 — цена 700» и
 * «заказ 152 — трек» одним вызовом. Внутри — функции панели через тот же путь,
 * что call_function: видно, какие функции позваны и с каким входом.
 */

const fn = (name: string, method: "GET" | "POST"): CatalogEntry => ({
  name,
  file:
    name.startsWith("order") || name === "recordPaymentFn"
      ? "admin/orders.functions"
      : "admin/products.functions",
  method,
  doc: name,
  hint: "",
  input: "",
});

const CATALOG: CatalogEntry[] = [
  fn("productsFn", "GET"),
  fn("editProductFn", "POST"),
  fn("orderFn", "GET"),
  fn("orderActionFn", "POST"),
  fn("orderTrackingFn", "POST"),
  fn("orderNoteFn", "POST"),
  fn("recordPaymentFn", "POST"),
];

const ROWS = [
  {
    id: "p1",
    name: "001 Полотенце синее",
    price: 650,
    currency: "KZT",
    stock_quantity: 4,
    is_active: true,
  },
  {
    id: "p2",
    name: "002 Полотенце белое",
    price: 650,
    currency: "KZT",
    stock_quantity: 0,
    is_active: true,
  },
];

function deps(rows = ROWS) {
  const invoke = vi.fn(async (e: CatalogEntry, data: unknown) => {
    if (e.name === "productsFn") {
      const q = String((data as { q: string }).q).toLowerCase();
      return { products: rows.filter((r) => r.name.toLowerCase().includes(q)), categories: [] };
    }
    if (e.name === "orderFn") return { id: (data as { id: number }).id, status: "paid" };
    return { ok: true };
  });
  const d: AssistantDeps = {
    catalog: CATALOG,
    invoke,
    propose: vi.fn(async () => "y1"),
    pay: { hold: vi.fn(async () => "ok" as const), settle: vi.fn(), release: vi.fn() },
  };
  return { d, invoke };
}

const ask = (model: ReturnType<typeof scriptedAgentModel>, d: AssistantDeps) =>
  runAssistant(
    {
      scope: "admin",
      model,
      text: "товар 001 — цена 700",
      history: [],
      lang: "ru",
      about: "Магазин.",
    },
    d,
  );

const called = (invoke: ReturnType<typeof deps>["invoke"]) =>
  invoke.mock.calls.map(([e, data]) => [e.name, data]);

describe("готовые действия помощника", () => {
  it("товар по номеру: найден и изменён одним вызовом, без лишних полей", async () => {
    const model = scriptedAgentModel([
      {
        toolCalls: [
          {
            id: "1",
            name: "product",
            input: { find: "001", changes: { price: 700, id: "чужой", hack: true } },
          },
        ],
      },
      { text: "Цена 001 теперь 700 тг." },
    ]);
    const { d, invoke } = deps();
    const r = await ask(model, d);
    expect(r).toMatchObject({ kind: "reply", text: "Цена 001 теперь 700 тг." });
    expect(called(invoke)).toEqual([
      ["productsFn", { q: "001" }],
      ["editProductFn", { id: "p1", changes: { price: 700 } }],
    ]);
    // Модель видит товар коротко и что поменялось.
    const seen = JSON.stringify(model.requests[1]!.messages.at(-1));
    expect(seen).toContain('\\"product\\":{\\"id\\":\\"p1\\"');
    expect(seen).toContain('\\"changes\\":{\\"price\\":700}');
  });

  it("несколько похожих товаров: ничего не меняется, модель получает выбор", async () => {
    const model = scriptedAgentModel([
      {
        toolCalls: [
          { id: "1", name: "product", input: { find: "полотенце", changes: { price: 700 } } },
        ],
      },
      { text: "Какое полотенце: синее или белое?" },
    ]);
    const { d, invoke } = deps();
    await ask(model, d);
    expect(called(invoke).map(([n]) => n)).toEqual(["productsFn"]);
    expect(JSON.stringify(model.requests[1]!.messages.at(-1))).toContain("choose_one");
  });

  it("товар не найден — not_found, без записи", async () => {
    const model = scriptedAgentModel([
      { toolCalls: [{ id: "1", name: "product", input: { find: "999", changes: { price: 1 } } }] },
      { text: "Такого товара нет." },
    ]);
    const { d, invoke } = deps();
    await ask(model, d);
    expect(called(invoke).map(([n]) => n)).toEqual(["productsFn"]);
    expect(JSON.stringify(model.requests[1]!.messages.at(-1))).toContain("not_found");
  });

  it("заказ: шаг, трек и заметка одним вызовом, оплата — под «Да», в конце карточка", async () => {
    const model = scriptedAgentModel([
      {
        toolCalls: [
          {
            id: "1",
            name: "order",
            input: { number: 152, action: "next", tracking: "KZ123", note: "звонить", paid: 5000 },
          },
        ],
      },
      { text: "Готово." },
    ]);
    const { d, invoke } = deps();
    await ask(model, d);
    expect(called(invoke)).toEqual([
      ["orderActionFn", { id: 152, action: "next" }],
      ["orderTrackingFn", { id: 152, text: "KZ123" }],
      ["orderNoteFn", { id: 152, note: "звонить" }],
      ["orderFn", { id: 152 }],
    ]);
    // Деньги — один из 4 случаев «Да»: оплата стала предложением, не записана.
    expect(d.propose).toHaveBeenCalledTimes(1);
  });

  it("заказ: неизвестное действие — без вызовов", async () => {
    const model = scriptedAgentModel([
      { toolCalls: [{ id: "1", name: "order", input: { number: 152, action: "drop" } }] },
      { text: "Не понял." },
    ]);
    const { d, invoke } = deps();
    await ask(model, d);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("без нужных функций в каталоге готовых действий нет", async () => {
    const model = scriptedAgentModel([{ text: "Привет." }]);
    const { d } = deps();
    await runAssistant(
      { scope: "admin", model, text: "привет", history: [], lang: "ru", about: "Магазин." },
      { ...d, catalog: CATALOG.filter((e) => e.name !== "orderNoteFn") },
    );
    expect(model.requests[0]!.tools.map((t) => t.name)).not.toContain("order");
  });

  it("выбор товара: точное название или единственное начало", () => {
    const rows = ROWS.map(productBrief);
    expect(pickProduct(rows, "001")).toEqual({ one: rows[0] });
    expect(pickProduct(rows, "002 полотенце белое")).toEqual({ one: rows[1] });
    expect("many" in pickProduct(rows, "полотенце")).toBe(true);
    expect(productChanges({ hack: 1 })).toBeNull();
  });
});
