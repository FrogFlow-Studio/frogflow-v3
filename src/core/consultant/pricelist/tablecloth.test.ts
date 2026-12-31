import { describe, expect, it } from "vitest";
import type { ConsultantProduct } from "./catalog";
import { executeConsultantTool } from "./tools";

/**
 * BOVI 24.12: «какие скатерти на большой стол… размер где-то 3.50-3.60». Бот
 * предложил скатерти 170х350 и «Оформляем?»: на стол такой длины они коротки,
 * а 170х400 в наличии были, в том числе бежевая.
 */
const cloth = (name: string, size: string, colors: string[], price: number, stock = true) =>
  ({
    id: name + size,
    name: `${name} ${size}`,
    category: "Скатерти",
    size,
    colors,
    price_kzt: price,
    stock,
  }) satisfies ConsultantProduct;

const CATALOG: ConsultantProduct[] = [
  cloth("BOVI скатерть GLORIA", "170x350", ["бежевый"], 95_000),
  cloth("BOVI скатерть PALACE", "170x350", ["серый жаккард"], 85_000),
  cloth("BOVI скатерть PALACE", "170x400", ["серый"], 95_000),
  cloth("BOVI скатерть GLORIA", "170x400", ["бежевый"], 105_000, false),
  cloth("SANDER Скатерть Bergamo", "170х400", ["бежевый"], 200_000),
  cloth("SANDER Скатерть Loft", "150x250", ["серый"], 88_000),
  cloth("SANDER Скатерть Loft", "150x200", ["серый"], 75_000),
  {
    id: "pad",
    name: "SANDER Подложка под скатерть Topfit 400 см",
    category: "Покрытие на стол под скатерть",
    size: "150x400",
    colors: [],
    price_kzt: 25_000,
    stock: true,
  },
  {
    id: "towel",
    name: "Feiler Полотенце",
    category: "Полотенца",
    size: "50x100",
    colors: ["бежевый"],
    price_kzt: 45_000,
    stock: true,
  },
];

type Fit = { rule: string; longer: { name: string; price_kzt: number }[] };
async function search(input: Record<string, unknown>) {
  const r = await executeConsultantTool("search_products", input, { catalog: CATALOG });
  return { ...r, fit: (r.result as { tablecloth_fit?: Fit }).tablecloth_fit };
}

describe("скатерть: размер стола — не размер скатерти", () => {
  it.each([
    [{ query: "скатерть", size: "350" }],
    [{ query: "скатерть 3.50-3.60" }],
    [{ category: "Скатерти", size: "3,5 м" }],
    [{ category: "Скатерти", size: "170x350" }],
  ])("%j — рядом скатерти длиннее, что есть в наличии", async (input) => {
    const { fit, products } = await search(input);
    expect(fit?.rule).toMatch(/стол/);
    expect(fit?.longer.map((p) => p.name)).toEqual([
      "BOVI скатерть PALACE 170x400",
      "SANDER Скатерть Bergamo 170х400",
    ]);
    // Их цены модель может назвать: сверка цен знает эти товары.
    const known = products.map((p) => p.name);
    for (const p of fit!.longer) expect(known).toContain(p.name);
  });

  it("назван цвет — длиннее предлагаем в этом же цвете", async () => {
    const { fit } = await search({ query: "скатерть", size: "350", color: "бежевый" });
    expect(fit?.longer.map((p) => p.name)).toEqual(["SANDER Скатерть Bergamo 170х400"]);
  });

  it("точного размера нет — длиннее всё равно видны", async () => {
    const { fit } = await search({ category: "Скатерти", size: "360" });
    expect(fit?.longer).toHaveLength(2);
  });

  it("длина не названа — только напоминание уточнить", async () => {
    const { fit } = await search({ query: "скатерть", color: "серый" });
    expect(fit?.rule).toMatch(/стол/);
    expect(fit?.longer).toEqual([]);
  });

  it("другие товары и подложка под скатерть — без подсказки", async () => {
    expect((await search({ query: "полотенце", size: "50x100" })).fit).toBeUndefined();
    expect((await search({ query: "подложка под скатерть" })).fit).toBeUndefined();
  });
});
