import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parkedAgentModel, scriptedAgentModel } from "../agent/model";
import type { CheckoutShop } from "../channels/checkout-card";
import { emptyMemory, shopTurn } from "../channels/shop-turn";
import { pgliteV4, v4Db } from "../test/pg";
import { setProductLinks } from "./product-links";
import {
  parseTranslation,
  productTexts,
  setProductText,
  translateProduct,
  type TextLang,
} from "./product-texts";

/**
 * Перевод карточки на 4 языка (065): продавец сохраняет перевод — покупатель на
 * казахском видит казахское название в каталоге, карточке и «С этим берут», на
 * английском без перевода — исходное. Черновик пишет модель одним вызовом с баланса
 * ИИ: стоянка — «выключено», пустой кошелёк — отказ, плохой ответ — бронь
 * возвращена и денег не списано, хороший — 4 языка и списание с наценкой.
 */
const A = "a6a6a6a6-0000-4000-8000-000000006601";
const B = "b6b6b6b6-0000-4000-8000-000000006602";
let pg: PGlite;
let mug = "";
let tea = "";
const shop: CheckoutShop = {
  physical: false,
  flowers: false,
  countries: [
    { id: "KZ", label: { ru: "Казахстан", kk: "Қазақстан", en: "Kazakhstan", uz: "Qozog'iston" } },
  ],
  payMethods: [{ id: "kaspi", label: { ru: "Kaspi", kk: "Kaspi", en: "Kaspi", uz: "Kaspi" } }],
  zones: [],
  dates: [],
  minDate: "2026-12-01",
};

const balance = async (bot: string) =>
  Number(
    (
      await pg.query<{ b: string }>(
        "select coalesce((select balance_micro_usd from v4.ai_wallet where bot_id = $1), 0) b",
        [bot],
      )
    ).rows[0]!.b,
  );

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
  const add = async (title: string, description: string | null) =>
    (
      await pg.query<{ id: string }>(
        "insert into v4.products (bot_id, title, kind, base_price_minor, description) values ($1, $2, 'file', 5000, $3) returning id",
        [A, title, description],
      )
    ).rows[0]!.id;
  mug = await add("Кружка", "Керамика, 350 мл");
  tea = await add("Чай", null);
  const linked = await setProductLinks(pgliteV4(pg, { botId: A }), {
    botId: A,
    productId: mug,
    related: [tea],
    by: "seller",
  });
  if (!linked.ok) throw new Error(linked.code);
}, 60_000);
afterAll(async () => pg?.close());

const save = (bot: string, lang: string, title: string, description: string | null = null) =>
  setProductText(pgliteV4(pg, { botId: bot }), {
    botId: bot,
    productId: mug,
    lang: lang as TextLang,
    title,
    description,
    by: "seller",
  });

describe("перевод карточки v4", () => {
  it("сохранить, заменить, убрать; чужой магазин и плохой язык — отказ", async () => {
    expect(await save(A, "de", "Becher")).toEqual({ ok: false, code: "bad_lang" });
    expect(await save(B, "kk", "Саптыаяқ")).toEqual({ ok: false, code: "no_product" });
    expect(await save(A, "kk", "х".repeat(201))).toEqual({ ok: false, code: "too_long" });
    expect(await save(A, "en", "Cup")).toEqual({ ok: true });
    expect(await save(A, "en", "")).toEqual({ ok: true });
    expect(await save(A, "kk", "Кесе", "Керамика")).toEqual({ ok: true });
    expect(await save(A, "kk", "Саптыаяқ", "Керамика, 350 мл")).toEqual({ ok: true });
    const r = await setProductText(pgliteV4(pg, { botId: A }), {
      botId: A,
      productId: tea,
      lang: "kk",
      title: "Шай",
      description: null,
      by: "seller",
    });
    expect(r).toEqual({ ok: true });
    expect(await productTexts(pgliteV4(pg, { botId: A }), A, mug)).toEqual([
      { lang: "kk", title: "Саптыаяқ", description: "Керамика, 350 мл" },
    ]);
  });

  it("покупатель на казахском видит перевод, на английском — исходное", async () => {
    const db = pgliteV4(pg);
    const turn = (data: string, lang: TextLang) => {
      const memory = emptyMemory();
      memory.draft.lang = lang;
      return shopTurn(db, {
        botId: A,
        channel: "telegram",
        chatId: `tx-${lang}`,
        shop,
        memory,
        tap: { kind: "button", data },
      });
    };
    const kkCard = await turn(`open:${mug}`, "kk");
    if (kkCard.delivery?.op !== "send") throw new Error("нет карточки");
    expect(kkCard.delivery.card.text.startsWith("Саптыаяқ\n")).toBe(true);
    expect(kkCard.delivery.card.buttons.map((b) => b.label)).toContain("+ Шай");
    const enCard = await turn(`open:${mug}`, "en");
    if (enCard.delivery?.op !== "send") throw new Error("нет карточки");
    expect(enCard.delivery.card.text.startsWith("Кружка\n")).toBe(true);
    expect(enCard.delivery.card.buttons.map((b) => b.label)).toContain("+ Чай");
    const list = await turn("cart", "kk");
    if (list.delivery?.op !== "send") throw new Error("нет каталога");
    const shown = `${list.delivery.card.text} ${list.delivery.card.buttons.map((b) => b.label).join(" ")}`;
    expect(shown).toContain("Саптыаяқ");
    expect(shown).not.toContain("Кружка");
  });

  it("черновик модели: стоянка, пустой кошелёк, плохой ответ без списания, хороший — 4 языка", async () => {
    const db = pgliteV4(pg, { botId: A });
    const wallet = pgliteV4(pg);
    const run = (model: Parameters<typeof translateProduct>[0]["model"]) =>
      translateProduct({
        db,
        walletDb: wallet,
        model,
        markupBp: async () => 2500,
        botId: A,
        productId: mug,
      });
    expect(await run(parkedAgentModel)).toEqual({ ok: false, code: "parked" });
    expect(await run(scriptedAgentModel([{ text: "{}" }]))).toEqual({
      ok: false,
      code: "wallet_empty",
    });
    await pg.query("select v4.ai_credit($1, 'topup', 1000000, 'тест', 'operator')", [A]);
    expect(await run(scriptedAgentModel([{ text: "не JSON" }]))).toEqual({
      ok: false,
      code: "bad_answer",
    });
    expect(await balance(A)).toBe(1_000_000);
    const good = JSON.stringify({
      ru: { title: "Кружка", description: "Керамика, 350 мл" },
      kk: { title: "Саптыаяқ", description: "Керамика, 350 мл" },
      en: { title: "Mug", description: "Ceramic, 350 ml" },
      uz: { title: "Krujka", description: "Keramika, 350 ml" },
    });
    const model = scriptedAgentModel([{ text: good, costMicroUsd: 4000 }]);
    const r = await run(model);
    expect(r).toMatchObject({ ok: true, costMicroUsd: 5000 });
    if (!r.ok) throw new Error(r.code);
    expect(r.drafts.map((d) => `${d.lang}:${d.title}`)).toEqual([
      "ru:Кружка",
      "kk:Саптыаяқ",
      "en:Mug",
      "uz:Krujka",
    ]);
    expect(String(model.requests[0]!.messages[0]!.content)).toContain("350 мл");
    expect(await balance(A)).toBe(995_000);
    // Черновик ничего не сохраняет: английского перевода по-прежнему нет.
    expect((await productTexts(db, A, mug)).map((t) => t.lang)).toEqual(["kk"]);
  });

  it("разбор: без одного языка или с пустым названием — null; без описания в источнике — null", () => {
    expect(
      parseTranslation('{"ru":{"title":"А"},"kk":{"title":"Б"},"en":{"title":"C"}}', false),
    ).toBe(null);
    const ok = parseTranslation(
      'Вот: {"ru":{"title":"А","description":"x"},"kk":{"title":"Б"},"en":{"title":"C"},"uz":{"title":"D"}}',
      false,
    );
    expect(ok?.every((d) => d.description === null)).toBe(true);
  });
});
