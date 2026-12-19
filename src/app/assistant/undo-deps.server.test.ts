import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CatalogEntry } from "@/core/assistant/agent/catalog-types";
import { fakeDb, type FakeDb } from "../../../tests/fake-db";

let db: FakeDb;
vi.mock("@/core/db/client.server", () => ({ serviceDb: () => db }));

/** Функции панели в памяти: тот же путь, что у браузера, без сети. */
const state = { lowStock: { threshold: 3, notify: true } };
const calls: { name: string; data: unknown }[] = [];
vi.mock("./invoke.server", () => ({
  invokeEntry: async (e: CatalogEntry, data: unknown) => {
    calls.push({ name: e.name, data });
    if (e.name === "lowStockFn") return structuredClone(state.lowStock);
    if (e.name === "saveLowStockFn") Object.assign(state.lowStock, data);
    return null;
  },
}));

const { undoDeps } = await import("./undo-deps.server");

const entry = (name: string, method: "GET" | "POST", input = ""): CatalogEntry => ({
  name,
  file: "admin/low-stock.functions",
  method,
  doc: "",
  hint: "",
  input,
});
const CATALOG = [
  entry("lowStockFn", "GET"),
  entry("saveLowStockFn", "POST", "z.object({ threshold: z.number(), notify: z.boolean() })"),
  entry("orderActionFn", "POST", "z.object({ id: z.number(), action: z.string() })"),
  entry("deletePromoCodeFn", "POST", "z.object({ id: z.string() })"),
];
const WHO = "admin:bot1:anna";

/** Как callEntry в run.ts: снимок до, вызов, запись в журнал после. */
async function act(d: ReturnType<typeof undoDeps>, name: string, data: unknown) {
  const e = CATALOG.find((x) => x.name === name)!;
  const commit = await d.prepare(e, data);
  const { invokeEntry } = await import("./invoke.server");
  const result = await invokeEntry(e, data);
  return commit ? commit(result) : null;
}

beforeEach(() => {
  db = fakeDb({ unique: { operator_settings: [["key"]] } });
  db.tables.operator_settings = [];
  state.lowStock = { threshold: 3, notify: true };
  calls.length = 0;
});

describe("журнал и общий откат помощника", () => {
  it("настройка без своего рецепта откатывается общим снимком; в журнале — просьба", async () => {
    const d = undoDeps(WHO, "admin", CATALOG, "порог остатка 10, без уведомлений");
    const note = await act(d, "saveLowStockFn", { threshold: 10, notify: false });
    expect(note).not.toBeNull();
    expect(state.lowStock).toEqual({ threshold: 10, notify: false });
    expect(await d.run(note!.id)).toEqual({ ok: true });
    expect(state.lowStock).toEqual({ threshold: 3, notify: true });
    const [row] = await (await import("@/core/assistant/agent/undo.server")).listUndo(WHO);
    expect(row).toBeUndefined(); // отменённое уходит из журнала
  });

  it("заказ: в журнале, но без кнопки отмены; модели в list_undo не показывается", async () => {
    const d = undoDeps(WHO, "admin", CATALOG, "подтверди заказ 152");
    expect(await act(d, "orderActionFn", { id: 152, action: "confirm" })).toBeNull();
    const { listUndo } = await import("@/core/assistant/agent/undo.server");
    expect(await listUndo(WHO)).toEqual([
      expect.objectContaining({
        name: "orderActionFn",
        undoable: false,
        ask: "подтверди заказ 152",
      }),
    ]);
    expect(await d.list()).toEqual([]);
  });

  it("после помощника поле поменяли руками — откат отказывает и ничего не пишет", async () => {
    const d = undoDeps(WHO, "admin", CATALOG);
    const note = await act(d, "saveLowStockFn", { threshold: 10, notify: false });
    state.lowStock.threshold = 20;
    calls.length = 0;
    expect(await d.run(note!.id)).toEqual({ ok: false, reason: "changed" });
    expect(calls.map((c) => c.name)).toEqual(["lowStockFn"]);
    expect(state.lowStock.threshold).toBe(20);
  });

  it("действие под «Да» общим снимком не откатывается, а после «Да» попадает в журнал", async () => {
    const d = undoDeps(WHO, "admin", CATALOG);
    expect(await act(d, "deletePromoCodeFn", { id: "p1" })).toBeNull();
    await d.journal(CATALOG[3]!);
    const { listUndo } = await import("@/core/assistant/agent/undo.server");
    const rows = await listUndo(WHO);
    expect(rows.every((r) => !r.undoable)).toBe(true);
    expect(rows.map((r) => r.name)).toContain("deletePromoCodeFn");
  });
});
