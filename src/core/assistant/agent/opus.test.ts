import { describe, expect, it, vi } from "vitest";
import { forcedToolChoice, modelParams } from "@/core/ai/pure";
import { callUsd } from "@/core/consultant/engine.server";
import type { CatalogEntry } from "./catalog-types";
import { ASSISTANT_MODEL, scriptedAgentModel, withHistoryCache } from "./model";
import { RECIPES } from "./recipes";
import { catalogMemo, runAssistant, type AssistantDeps } from "./run";

/** Помощник на Opus 5.5 (решение Якова 19.12): модель, цена, круги, память функций. */

const CATALOG: CatalogEntry[] = [
  {
    name: "productsFn",
    file: "admin/products.functions",
    method: "GET",
    doc: "Список товаров.",
    hint: "Страница: /admin/products. Зовёт core/catalog/admin (listProductsForAdmin)",
    input: "z.object({ q: z.string().optional() })",
  },
  {
    name: "editProductFn",
    file: "admin/products.functions",
    method: "POST",
    doc: "Правка товара по частям.",
    hint: "",
    input: "z.object({ id: uuid, changes: z.object({ price: z.number() }).partial() })",
  },
  {
    name: "deleteProductFn",
    file: "admin/products.functions",
    method: "POST",
    doc: "Удалить товар.",
    hint: "",
    input: "z.object({ id: uuid })",
  },
];

function deps(): AssistantDeps {
  return {
    catalog: CATALOG,
    invoke: vi.fn(async (e: CatalogEntry) =>
      e.name === "productsFn" ? { products: [{ id: "p1", name: "001 Полотенце" }] } : { ok: true },
    ),
    propose: vi.fn(async () => "y1"),
    pay: { hold: vi.fn(async () => "ok" as const), settle: vi.fn(), release: vi.fn() },
  };
}

const input = (
  model: ReturnType<typeof scriptedAgentModel>,
  lang: "ru" | "kk" = "ru",
  about = "Магазин «Тест».",
) => ({
  scope: "admin" as const,
  model,
  text: "Измени стоимость товара 001 на 700 тг",
  history: [],
  lang,
  about,
});

describe("Opus 5.5 у помощника", () => {
  it("модель по умолчанию — Opus 5.5: effort medium, размышления не выключаем, принудительного инструмента нет", () => {
    expect(ASSISTANT_MODEL).toBe("claude-opus-5-5");
    expect(modelParams("claude-opus-5-5")).toEqual({ output_config: { effort: "medium" } });
    expect(forcedToolChoice("claude-opus-5-5")).toBe(false);
  });

  it("цена Opus 5.5 в расходе: $4/$20, чтение кэша $0,20, запись на час вдвое дороже входа", () => {
    const usd = callUsd("claude-opus-5-5", {
      input_tokens: 1_000_000,
      output_tokens: 100_000,
      cache_read_input_tokens: 1_000_000,
      cache_creation_input_tokens: 1_000_000,
      cache_creation: { ephemeral_5m_input_tokens: 0 },
    });
    expect(usd).toBeCloseTo(4 + 2 + 0.2 + 8, 6);
  });

  it("точка кэша истории — на последнем блоке последней реплики; строка становится блоком", () => {
    const m = withHistoryCache([
      { role: "user", content: "привет" },
      { role: "assistant", content: "да" },
      { role: "user", content: "цена 700" },
    ]);
    expect(m[0]).toEqual({ role: "user", content: "привет" });
    expect(m[2]).toEqual({
      role: "user",
      content: [{ type: "text", text: "цена 700", cache_control: { type: "ephemeral" } }],
    });
  });

  it("находит товар и меняет цену за два вызова; блоки ответа (с размышлениями) возвращаются в круг как есть", async () => {
    const thinking = { type: "thinking" as const, thinking: "", signature: "sig-1" };
    const call1 = {
      id: "t1",
      name: "call_function",
      input: { name: "productsFn", data: { q: "001" } },
    };
    const call2 = {
      id: "t2",
      name: "call_function",
      input: { name: "editProductFn", data: { id: "p1", changes: { price: 700 } } },
    };
    const model = scriptedAgentModel([
      {
        toolCalls: [call1],
        content: [thinking, { type: "tool_use", ...call1 }],
      },
      { toolCalls: [call2] },
      { text: "Готово: цена «001 Полотенце» теперь 700 ₸ (было 650)." },
    ]);
    const d = deps();
    const r = await runAssistant(input(model), d);
    expect(r.kind === "reply" && r.text).toContain("700");
    expect(r.kind === "reply" && r.calls).toEqual([
      { name: "productsFn", ok: true },
      { name: "editProductFn", ok: true },
    ]);
    expect(d.invoke).toHaveBeenLastCalledWith(CATALOG[1], { id: "p1", changes: { price: 700 } });
    // Второй круг: ответ модели вернулся тем же списком блоков — thinking с подписью первым.
    expect(model.requests[1]!.messages.at(-2)).toEqual({
      role: "assistant",
      content: [thinking, { type: "tool_use", ...call1 }],
    });
    // Без блоков (сценарий без content) — собираем из вызовов.
    expect(model.requests[2]!.messages.at(-2)).toEqual({
      role: "assistant",
      content: [{ type: "tool_use", ...call2 }],
    });
  });

  it("отказ модели (refusal) — «не получилось», а не пустой ответ", async () => {
    const model = scriptedAgentModel([{ text: "", stopReason: "refusal" }]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await runAssistant(input(model), deps())).toEqual({ kind: "failed" });
    warn.mockRestore();
  });

  it("память функций: общий блок с кэшем на час одинаков для всех магазинов и языков, язык и магазин — отдельно", async () => {
    const a = scriptedAgentModel([{ text: "ok" }]);
    const b = scriptedAgentModel([{ text: "ok" }]);
    await runAssistant(input(a, "ru", "Магазин «А»."), deps());
    await runAssistant(input(b, "kk", "Магазин «Б»."), deps());
    const [sa, sb] = [a.requests[0]!.system, b.requests[0]!.system];
    expect(sa[0]).toEqual(sb[0]);
    expect(sa[0]!.cache).toBe("1h");
    expect(sa[0]!.text).toContain("<functions>");
    expect(sa[0]!.text).toContain("- editProductFn [запись]");
    expect(sa[0]!.text).toContain("- deleteProductFn [запись, «Да»: delete]");
    expect(sa[1]).toEqual({ text: "Магазин «А».\nОтвечай на русском языке.", cache: false });
    expect(sb[1]!.text).toContain("казахском");
  });

  it("памятка без служебного «Зовёт core/…», разделы по файлам", () => {
    const memo = catalogMemo(CATALOG);
    expect(memo).toContain(
      "## products\n- productsFn [чтение] Список товаров. Страница: /admin/products. | вход:",
    );
    expect(memo).not.toContain("Зовёт");
  });
});

describe("откат правки товара по частям", () => {
  it("возвращает прежние значения ровно изменённых полей; цена из базы строкой — числом", async () => {
    const read = vi.fn(async () => ({
      product: { id: "p1", price: "650", stock_quantity: 4, is_active: true, name: "001" },
    }));
    const after = await RECIPES.editProductFn!(
      { id: "p1", changes: { price: 700, stockQuantity: 12 } },
      read,
    );
    expect(read).toHaveBeenCalledWith("productFn", { id: "p1" });
    expect(await after!(null)).toEqual({
      name: "editProductFn",
      data: { id: "p1", changes: { price: 650, stockQuantity: 4 } },
    });
  });

  it("товар не прочитан — отката нет (не обещаем)", async () => {
    expect(
      await RECIPES.editProductFn!({ id: "p1", changes: { price: 1 } }, async () => ({})),
    ).toBeNull();
  });
});
