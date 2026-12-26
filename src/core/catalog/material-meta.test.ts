import { describe, expect, it } from "vitest";
import {
  checkVariantFiles,
  fileForVariant,
  parseMaterialMeta,
  serializeMaterialMeta,
} from "./material-meta";
import { editableMaterials, materialLanguages, materialsForProduct } from "./materials";
import { materialLabel } from "@/core/orders/pure";

/** Товар «Наглядность» с вариантами «1 класс» и «2 класс» — как на скрине Якова (26.12). */
const product = {
  fulfillment_kind: "digital",
  product_material_files: [
    { language: "ru", file_path: "all-ru.pdf", file_name: "Обложка РУС.pdf", sort_order: 0 },
    { language: "ru", file_path: "g1-ru.pdf", file_name: "1 класс РУС.pdf", sort_order: 1 },
    { language: "kk", file_path: "g1-kk.pdf", file_name: "1 сынып ҚАЗ.pdf", sort_order: 2 },
    { language: "ru", file_path: "g2-ru.pdf", file_name: "2 класс РУС.pdf", sort_order: 3 },
  ],
  material_meta: parseMaterialMeta(
    serializeMaterialMeta([
      { filePath: "all-ru.pdf", note: "Обложка для всех" },
      { filePath: "g1-ru.pdf", variant: "1 класс", note: "Цифры, наглядность" },
      { filePath: "g1-kk.pdf", variant: "1 класс" },
      { filePath: "g2-ru.pdf", variant: "2 класс" },
    ]),
  ),
  product_variants: [
    { id: "v1", name: "1 класс" },
    { id: "v2", name: "2 класс" },
  ],
};

describe("material-meta: файлы по вариантам и описания", () => {
  it("покупатель варианта получает свои файлы и файлы «для всех», на своём языке", () => {
    expect(materialsForProduct(product, "ru", "1 класс").map((m) => m.path)).toEqual([
      "all-ru.pdf",
      "g1-ru.pdf",
    ]);
    expect(materialsForProduct(product, "kk", "1 класс").map((m) => m.path)).toEqual(["g1-kk.pdf"]);
    expect(materialsForProduct(product, "ru", "2 класс").map((m) => m.path)).toEqual([
      "all-ru.pdf",
      "g2-ru.pdf",
    ]);
    // У «2 класса» нет казахского файла — языка в выборе нет.
    expect(materialLanguages(product, "2 класс")).toEqual(["ru"]);
    expect(materialLanguages(product, "1 класс")).toEqual(["ru", "kk"]);
  });

  it("файл чужого варианта не достаётся; без варианта — только общие файлы", () => {
    expect(materialsForProduct(product, "kk", "2 класс")).toEqual([]);
    expect(materialsForProduct(product, "ru", null).map((m) => m.path)).toEqual(["all-ru.pdf"]);
    // Без указания варианта (счётчики, «продаётся ли») — все файлы товара.
    expect(materialsForProduct(product, "ru").map((m) => m.path)).toHaveLength(3);
  });

  it("название варианта сравнивается без регистра и лишних пробелов", () => {
    expect(fileForVariant(product.material_meta, "g1-ru.pdf", "  1 КЛАСС ")).toBe(true);
    expect(fileForVariant(product.material_meta, "g1-ru.pdf", "1 класс А")).toBe(false);
  });

  it("описание идёт в снимок файла и в подпись покупателю", () => {
    const [cover, g1] = materialsForProduct(product, "ru", "1 класс");
    expect(cover?.note).toBe("Обложка для всех");
    expect(g1?.note).toBe("Цифры, наглядность");
    expect(materialLabel(g1!, "Наглядность")).toBe("1 класс РУС.pdf — Цифры, наглядность");
    expect(materialLabel({ name: null }, "Наглядность")).toBe("Наглядность");
  });

  it("файл без описания и варианта не пишется в запись; мусор в записи не ломает выдачу", () => {
    expect(serializeMaterialMeta([{ filePath: "a.pdf", variant: " ", note: "" }])).toBe(
      '{"files":{}}',
    );
    expect(parseMaterialMeta("не json")).toEqual({ files: {} });
    expect(parseMaterialMeta('{"files":[1,2]}')).toEqual({ files: {} });
    expect(parseMaterialMeta('{"files":{"a.pdf":{"note":5,"variant":null}}}')).toEqual({
      files: {},
    });
  });

  it("форма видит вариант и описание каждого файла", () => {
    const rows = editableMaterials(product);
    expect(rows.map((r) => [r.filePath, r.variant, r.note])).toEqual([
      ["all-ru.pdf", null, "Обложка для всех"],
      ["g1-ru.pdf", "1 класс", "Цифры, наглядность"],
      ["g1-kk.pdf", "1 класс", null],
      ["g2-ru.pdf", "2 класс", null],
    ]);
  });

  it("старый файл варианта (variant_materials) — в форме русский и уже привязан к варианту", () => {
    const legacy = {
      fulfillment_kind: "digital",
      product_material_files: [],
      product_variants: [
        { id: "a", name: "1 класс", file_path: "t/old-1.pdf", file_name: "1 класс.pdf" },
        { id: "b", name: "2 класс", file_path: "t/old-2.pdf", file_name: null },
      ],
    };
    expect(editableMaterials(legacy)).toEqual([
      {
        language: "ru",
        filePath: "t/old-1.pdf",
        fileName: "1 класс.pdf",
        variant: "1 класс",
        note: null,
      },
      { language: "ru", filePath: "t/old-2.pdf", fileName: null, variant: "2 класс", note: null },
    ]);
  });

  describe("проверка перед сохранением", () => {
    const vars = [{ name: "1 класс" }, { name: "2 класс" }];
    it("у варианта без своего файла и без общего — ошибка с его названием", () => {
      expect(checkVariantFiles([{ variant: "1 класс" }], vars, true)).toEqual({
        kind: "empty",
        name: "2 класс",
      });
    });
    it("общий файл закрывает варианты без своих файлов", () => {
      expect(checkVariantFiles([{ variant: "1 класс" }, { variant: null }], vars, true)).toBeNull();
      expect(checkVariantFiles([{ variant: null }], vars, true)).toBeNull();
    });
    it("файл привязан к удалённому варианту — ошибка", () => {
      expect(checkVariantFiles([{ variant: "3 класс" }, { variant: null }], vars, true)).toEqual({
        kind: "gone",
        name: "3 класс",
      });
    });
    it("курс и физический товар не проверяются", () => {
      expect(checkVariantFiles([{ variant: "1 класс" }], vars, false)).toBeNull();
    });
  });
});
