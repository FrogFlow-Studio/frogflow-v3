import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createOrder, recordPayment } from "../core/money/money";
import { issueCabinetLink } from "../core/access/access";
import { cabinetFile, openCabinet } from "../cabinet/cabinet";
import { pgliteV4, v4Db } from "../test/pg";
import {
  addProductFile,
  listCurrencyPrices,
  listFxRates,
  listProductFiles,
  productPhotoPaths,
  removeProductFile,
  setCurrencyPrice,
  setFxRate,
  setProductPhotos,
} from "./media-rates";

/**
 * Панель v4 пишет файлы, фото и курс сама (079), на настоящем Postgres под
 * ролью магазина: новый цифровой товар уходит покупателю с файлом, снятый
 * файл из кабинета пропадает, а курс продавца даёт цену покупателю из РФ.
 */

const A = "aaaaaaaa-0000-4000-8000-0000000000fa";
const B = "bbbbbbbb-0000-4000-8000-0000000000fa";
let pg: PGlite;
const asA = () => pgliteV4(pg, { botId: A });
let product: string;

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT'), ($2, 'KZT')", [
    A,
    B,
  ]);
  product = (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Гайд', 'file', 500000) returning id",
      [A],
    )
  ).rows[0]!.id;
}, 60_000);

afterAll(async () => {
  await pg.close();
});

describe("файлы товара из панели", () => {
  it("файл под своим префиксом — в выдаче и в кабинете; снятый — нигде", async () => {
    const add = await addProductFile(asA(), {
      botId: A,
      productId: product,
      language: null,
      storagePath: `${A}/files/guide.pdf`,
      fileName: "Гайд.pdf",
      fileBytes: 1234,
    });
    expect(add.ok).toBe(true);
    const fileId = add.ok ? add.value : "";
    expect(await listProductFiles(asA(), A, product)).toEqual([
      { id: fileId, language: null, fileName: "Гайд.pdf", fileBytes: 1234 },
    ]);

    // Покупатель платит — файл в его кабинете и скачивается.
    const buyer = (
      await pg.query<{ id: string }>(
        "insert into v4.buyers (bot_id, country, language) values ($1, 'KZ', 'ru') returning id",
        [A],
      )
    ).rows[0]!.id;
    const o = await createOrder(asA(), {
      botId: A,
      buyerId: buyer,
      country: "KZ",
      productIds: [product],
      by: "bot",
    });
    if (!o.ok) throw new Error(o.code);
    const paid = await recordPayment(asA(), {
      botId: A,
      orderId: o.value.id,
      amountMinor: o.value.totalMinor,
      currency: "KZT",
      method: "transfer",
      externalRef: "media-1",
      by: "t",
    });
    expect(paid.ok).toBe(true);
    const svc = pgliteV4(pg);
    const { token } = await issueCabinetLink(svc, A, buyer);
    const open = await openCabinet(svc, A, token);
    expect(open?.entries.flatMap((i) => i.files.map((f) => f.name))).toEqual(["Гайд.pdf"]);
    expect((await cabinetFile(svc, A, token, fileId))?.storagePath).toBe(`${A}/files/guide.pdf`);

    expect(await removeProductFile(asA(), { botId: A, fileId })).toBe(true);
    expect(await removeProductFile(asA(), { botId: A, fileId })).toBe(false);
    expect(await listProductFiles(asA(), A, product)).toEqual([]);
    expect(await cabinetFile(svc, A, token, fileId)).toBeNull();
    // Строка осталась (решение 2: ничего не удаляем).
    const kept = await pg.query("select 1 from v4.product_files where id = $1", [fileId]);
    expect(kept.rows).toHaveLength(1);
  });

  it("чужой префикс, «..», неизвестный язык — отказ; чужой товар — не найден", async () => {
    const base = {
      botId: A,
      productId: product,
      language: null,
      fileName: "x.pdf",
      fileBytes: null,
    } as const;
    for (const storagePath of [`${B}/x.pdf`, `${A}/../${B}/x.pdf`, "x.pdf"]) {
      expect(await addProductFile(asA(), { ...base, storagePath })).toEqual({
        ok: false,
        code: "bad_status",
      });
    }
    expect(
      await addProductFile(asA(), {
        ...base,
        productId: "cccccccc-0000-4000-8000-0000000000fa",
        storagePath: `${A}/x.pdf`,
      }),
    ).toEqual({ ok: false, code: "product_not_found" });
  });

  it("больше 20 действующих файлов — too_many", async () => {
    const p = (
      await pg.query<{ id: string }>(
        "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Пачка', 'file', 100) returning id",
        [A],
      )
    ).rows[0]!.id;
    for (let i = 0; i < 20; i++) {
      const r = await addProductFile(asA(), {
        botId: A,
        productId: p,
        language: "kk",
        storagePath: `${A}/files/${i}.pdf`,
        fileName: `${i}.pdf`,
        fileBytes: 1,
      });
      expect(r.ok).toBe(true);
    }
    expect(
      await addProductFile(asA(), {
        botId: A,
        productId: p,
        language: "kk",
        storagePath: `${A}/files/21.pdf`,
        fileName: "21.pdf",
        fileBytes: 1,
      }),
    ).toEqual({ ok: false, code: "too_many" });
  });
});

describe("фото товара из панели", () => {
  it("пути своего магазина пишутся по порядку; чужой путь — отказ, старые фото на месте", async () => {
    const paths = [`${A}/img/1.jpg`, `${A}/img/2.jpg`];
    expect(await setProductPhotos(asA(), { botId: A, productId: product, paths })).toEqual({
      ok: true,
      value: true,
    });
    const read = async () =>
      (
        await pg.query<{ photo_paths: string[] }>(
          "select photo_paths from v4.products where id = $1",
          [product],
        )
      ).rows[0]!.photo_paths;
    expect(await read()).toEqual(paths);
    expect(await productPhotoPaths(asA(), A, product)).toEqual(paths);
    expect(
      await setProductPhotos(asA(), { botId: A, productId: product, paths: [`${B}/img/1.jpg`] }),
    ).toEqual({ ok: false, code: "bad_status" });
    expect(await read()).toEqual(paths);
    const many = Array.from({ length: 11 }, (_, i) => `${A}/img/${i}.jpg`);
    expect(await setProductPhotos(asA(), { botId: A, productId: product, paths: many })).toEqual({
      ok: false,
      code: "too_many",
    });
  });
});

describe("курс продавца", () => {
  it("без курса цены в рублях нет; с курсом — по курсу вверх до целого рубля", async () => {
    const price = async () =>
      (
        await pg.query<{ p: string | null }>("select v4.price_minor($1, $2, 'RUB') as p", [
          A,
          product,
        ])
      ).rows[0]!.p;
    expect(await price()).toBeNull();
    expect(await setFxRate(asA(), { botId: A, currency: "RUB", unitsPerBase: 0.1834 })).toEqual({
      ok: true,
      value: true,
    });
    // 5000 ₸ × 0,1834 = 917 ₽.
    expect(Number(await price())).toBe(91700);
    expect(await setFxRate(asA(), { botId: A, currency: "RUB", unitsPerBase: 0.2 })).toEqual({
      ok: true,
      value: true,
    });
    expect(Number(await price())).toBe(100000);
    const rates = await listFxRates(asA(), A);
    expect(rates.map((r) => [r.currency, r.unitsPerBase])).toEqual([["RUB", 0.2]]);
  });

  it("базовая валюта, неизвестный код, ноль и минус — отказ", async () => {
    for (const [currency, unitsPerBase] of [
      ["KZT", 1],
      ["XXX", 1],
      ["RUB", 0],
      ["RUB", -1],
    ] as const) {
      expect(await setFxRate(asA(), { botId: A, currency, unitsPerBase })).toEqual({
        ok: false,
        code: "bad_status",
      });
    }
  });
});

describe("своя цена в другой валюте (094)", () => {
  const price = async (cur: string) =>
    (
      await pg.query<{ p: string | null }>("select v4.price_minor($1, $2, $3) as p", [
        A,
        product,
        cur,
      ])
    ).rows[0]!.p;

  it("своя цена бьёт курс; пусто — снова по курсу, без удаления строки", async () => {
    await setFxRate(asA(), { botId: A, currency: "RUB", unitsPerBase: 0.2 });
    expect(Number(await price("RUB"))).toBe(100000);
    expect(
      await setCurrencyPrice(asA(), {
        botId: A,
        productId: product,
        currency: "RUB",
        amountMinor: 99000,
      }),
    ).toEqual({ ok: true, value: true });
    expect(Number(await price("RUB"))).toBe(99000);
    expect(await listCurrencyPrices(asA(), A, product)).toEqual([
      { currency: "RUB", amountMinor: 99000, own: true },
    ]);
    expect(
      await setCurrencyPrice(asA(), {
        botId: A,
        productId: product,
        currency: "RUB",
        amountMinor: null,
      }),
    ).toEqual({ ok: true, value: true });
    expect(Number(await price("RUB"))).toBe(100000);
    expect(await listCurrencyPrices(asA(), A, product)).toEqual([
      { currency: "RUB", amountMinor: 100000, own: false },
    ]);
  });

  it("валюта без курса: своя цена видна, снятая — валюта уходит из списка", async () => {
    await setCurrencyPrice(asA(), {
      botId: A,
      productId: product,
      currency: "USD",
      amountMinor: 1000,
    });
    expect(Number(await price("USD"))).toBe(1000);
    expect((await listCurrencyPrices(asA(), A, product)).map((p) => p.currency)).toEqual([
      "RUB",
      "USD",
    ]);
    await setCurrencyPrice(asA(), {
      botId: A,
      productId: product,
      currency: "USD",
      amountMinor: null,
    });
    expect(await price("USD")).toBeNull();
    expect((await listCurrencyPrices(asA(), A, product)).map((p) => p.currency)).toEqual(["RUB"]);
  });

  it("основная валюта, незнакомый код, минус — отказ; чужой товар — не найден", async () => {
    for (const [currency, amountMinor] of [
      ["KZT", 100],
      ["XXX", 100],
      ["RUB", -1],
    ] as const) {
      expect(
        await setCurrencyPrice(asA(), { botId: A, productId: product, currency, amountMinor }),
      ).toEqual({ ok: false, code: "bad_status" });
    }
    const foreign = (
      await pg.query<{ id: string }>(
        "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Чужой', 'file', 100) returning id",
        [B],
      )
    ).rows[0]!.id;
    expect(
      await setCurrencyPrice(asA(), {
        botId: B,
        productId: foreign,
        currency: "RUB",
        amountMinor: 1,
      }),
    ).toEqual({ ok: false, code: "product_not_found" });
    expect(
      await setCurrencyPrice(asA(), {
        botId: A,
        productId: foreign,
        currency: "RUB",
        amountMinor: 1,
      }),
    ).toEqual({ ok: false, code: "product_not_found" });
  });

  it("решение 2: роль магазина цены не удаляет", async () => {
    await expect(
      pg.transaction(async (tx) => {
        await tx.query("set local role tenant_bot");
        await tx.query("delete from v4.product_prices where bot_id = $1", [A]);
      }),
    ).rejects.toThrow(/permission denied/);
  });
});
