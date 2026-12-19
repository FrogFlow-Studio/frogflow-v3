import { describe, expect, it } from "vitest";
import type { CatalogEntry } from "./catalog-types";
import { genericPrepare, locate, readerFor, same, stillOurs } from "./generic-undo";

const entry = (name: string, method: "GET" | "POST", input = ""): CatalogEntry => ({
  name,
  file: "admin/x.functions",
  method,
  doc: "",
  hint: "",
  input,
});

const CATALOG = [
  entry("lowStockFn", "GET"),
  entry("saveLowStockFn", "POST", "z.object({ threshold: z.number(), notify: z.boolean() })"),
  entry("offersFn", "GET"),
  entry(
    "saveOfferFn",
    "POST",
    "z.object({ id: z.string(), title: z.string(), price: z.number() })",
  ),
  entry("courseFn", "GET", "z.object({ id: z.string() })"),
  entry("saveCourseFn", "POST", "z.object({ id: z.string(), title: z.string() })"),
  entry("saveSecretThingFn", "POST", "z.object({ a: z.string() })"),
];

/** Магазин в памяти: чтение отдаёт копию, запись меняет состояние, как функции панели. */
function shop() {
  const state = {
    lowStock: { threshold: 3, notify: true, updatedBy: "anna" },
    offers: [
      { id: "o1", title: "Скидка", price: "100" },
      { id: "o2", title: "Набор", price: "250" },
    ],
    course: { course: { id: "c1", title: "Ресницы", lessons: 4 } },
  };
  const read = async (name: string) => {
    if (name === "lowStockFn") return structuredClone(state.lowStock);
    if (name === "offersFn") return { offers: structuredClone(state.offers) };
    if (name === "courseFn") return structuredClone(state.course);
    throw new Error(`нет ${name}`);
  };
  return { state, read };
}

describe("общий откат: снимок той же функцией чтения", () => {
  it("находит чтение раздела: без входа, по id, во множественном числе", () => {
    expect(readerFor("saveLowStockFn", {}, CATALOG)?.reader.name).toBe("lowStockFn");
    expect(readerFor("saveOfferFn", { id: "o1" }, CATALOG)?.reader.name).toBe("offersFn");
    expect(readerFor("saveCourseFn", { id: "c1" }, CATALOG)).toMatchObject({
      reader: { name: "courseFn" },
      input: { id: "c1" },
    });
    expect(readerFor("saveCourseFn", {}, CATALOG)).toBeNull();
    expect(readerFor("saveSecretThingFn", {}, CATALOG)).toBeNull();
  });

  it("настройка целиком: откат возвращает прежние поля и только их", async () => {
    const s = shop();
    const data = { threshold: 10, notify: false };
    const done = await genericPrepare(CATALOG[1]!, data, s.read, CATALOG);
    Object.assign(s.state.lowStock, data);
    const u = await done!(null);
    expect(u!.call).toEqual({ name: "saveLowStockFn", data: { threshold: 3, notify: true } });
    expect(await stillOurs(u!.check, s.read)).toBe(true);
  });

  it("элемент списка по id; цена numeric строкой равна числу", async () => {
    const s = shop();
    const data = { id: "o2", title: "Набор", price: 300 };
    const done = await genericPrepare(CATALOG[3]!, data, s.read, CATALOG);
    s.state.offers[1] = { id: "o2", title: "Набор", price: "300" };
    const u = await done!(null);
    expect(u!.call.data).toEqual({ id: "o2", title: "Набор", price: "250" });
    expect(u!.check.where).toEqual({ path: "offers", id: "o2" });
  });

  it("объект внутри ответа (course.course)", async () => {
    const s = shop();
    const done = await genericPrepare(CATALOG[5]!, { id: "c1", title: "Брови" }, s.read, CATALOG);
    s.state.course.course.title = "Брови";
    const u = await done!(null);
    expect(u!.call.data).toEqual({ id: "c1", title: "Ресницы" });
  });

  it("после записи поля не такие, как просили (функция пересчитала) — отката нет", async () => {
    const s = shop();
    const done = await genericPrepare(
      CATALOG[1]!,
      { threshold: 10, notify: false },
      s.read,
      CATALOG,
    );
    Object.assign(s.state.lowStock, { threshold: 5, notify: false });
    expect(await done!(null)).toBeNull();
  });

  it("поля запроса нет в ответе чтения (названо иначе) — отката нет", async () => {
    const s = shop();
    const done = await genericPrepare(CATALOG[1]!, { minQty: 10 }, s.read, CATALOG);
    expect(done).toBeNull();
  });

  it("ничего не меняется — отменять нечего", async () => {
    const s = shop();
    expect(
      await genericPrepare(CATALOG[1]!, { threshold: 3, notify: true }, s.read, CATALOG),
    ).toBeNull();
  });

  it("кто-то поменял после помощника — откат не затирает", async () => {
    const s = shop();
    const done = await genericPrepare(
      CATALOG[1]!,
      { threshold: 10, notify: false },
      s.read,
      CATALOG,
    );
    Object.assign(s.state.lowStock, { threshold: 10, notify: false });
    const u = await done!(null);
    s.state.lowStock.threshold = 20; // продавец поправил вручную
    expect(await stillOurs(u!.check, s.read)).toBe(false);
  });

  it("было пусто, а функция пустого не принимает — отката нет", async () => {
    const read = async () => ({ threshold: null, notify: true });
    expect(
      await genericPrepare(CATALOG[1]!, { threshold: 4, notify: true }, read, CATALOG),
    ).toBeNull();
  });

  it("locate и same: список без id не берётся, null равен отсутствию", () => {
    expect(locate({ offers: [{ id: "o1", title: "x" }] }, ["title"], undefined)).toBeNull();
    expect(same({ a: null }, {})).toBe(true);
    expect(same("100", 100)).toBe(true);
    expect(same("", 0)).toBe(false);
    expect(same([1, "2"], [1, 2])).toBe(true);
  });
});
