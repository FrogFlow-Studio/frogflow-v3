import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgliteV4, v4Db } from "../../test/pg";
import { REPLY_TEXTS } from "../buyer-texts";
import type { CheckoutShop } from "../checkout-card";
import { emptyMemory, shopTurn } from "../shop-turn";

/**
 * Слова, которые не съел ни один шаг (разбор 20.1, 20.2): раньше бот молчал.
 * Telegram: дело продавцу и один ответ «передал продавцу». Direct: продавец
 * видит переписку сам — бот не вмешивается, как в v3 (золотые диалоги
 * stranger-question-ig-ru, awaiting-proof-question-silent-ig-ru).
 */

const A = "dddddddd-0000-4000-8000-000000000201";
const shop: CheckoutShop = {
  physical: false,
  flowers: false,
  countries: [],
  payMethods: [],
  zones: [],
  dates: [],
  minDate: "2026-12-01",
};

let pg: PGlite;
const db = () => pgliteV4(pg);

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
}, 60_000);
afterAll(async () => pg.close());

const text = (r: Awaited<ReturnType<typeof shopTurn>>) =>
  r.delivery?.op === "send" ? r.delivery.card.text : null;
const openCases = async () =>
  (
    await pg.query<{ n: number }>(
      "select count(*)::int n from v4.cases where bot_id = $1 and kind = 'seller_request' and closed_at is null",
      [A],
    )
  ).rows[0]!.n;

describe("слова без ответа больше не молчат", () => {
  it("Telegram: дело продавцу и один ответ «передал продавцу»; второе слово — тишина", async () => {
    const memory = { ...emptyMemory(), messageId: "m1" };
    const first = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "501",
      shop,
      memory,
      tap: { kind: "text", text: "а вы работаете в выходные дни" },
    });
    expect(first.silent).toBe(false);
    expect(text(first)).toBe(REPLY_TEXTS.handedOff.ru);
    expect(await openCases()).toBe(1);
    const second = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "501",
      shop,
      memory: first.memory,
      tap: { kind: "text", text: "и в праздники тоже" },
    });
    expect(second.silent).toBe(true);
    expect(await openCases()).toBe(1);
  });

  it("язык покупателя: казахский слышит ответ на казахском", async () => {
    const memory = { ...emptyMemory(), messageId: "m2" };
    memory.draft = { ...memory.draft, lang: "kk" };
    const r = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "502",
      shop,
      memory,
      tap: { kind: "text", text: "демалыс күндері жұмыс істейсіздер ме" },
    });
    expect(text(r)).toBe(REPLY_TEXTS.handedOff.kk);
  });

  it("Direct: бот не вмешивается и дела не заводит, как в v3", async () => {
    const before = await openCases();
    const r = await shopTurn(db(), {
      botId: A,
      channel: "instagram",
      chatId: "ig-501",
      shop,
      memory: emptyMemory(),
      windowOpen: true,
      tap: { kind: "text", text: "а вы работаете в выходные дни" },
    });
    expect(r.silent).toBe(true);
    expect(await openCases()).toBe(before);
  });

  it("Direct с закрытым окном — не пишем", async () => {
    const r = await shopTurn(db(), {
      botId: A,
      channel: "instagram",
      chatId: "ig-502",
      shop,
      memory: emptyMemory(),
      windowOpen: false,
      tap: { kind: "text", text: "а вы работаете в выходные дни" },
    });
    expect(r.delivery).toBeNull();
  });
});

describe("без модели «вот что нашлось» (разбор 20.2)", () => {
  const B = "dddddddd-0000-4000-8000-000000000202";
  let candle = "";
  beforeAll(async () => {
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [B]);
    candle = (
      await pg.query<{ id: string }>(
        "insert into v4.products (bot_id, title, kind, base_price_minor, keywords, description) values ($1, 'Свеча №3', 'file', 500000, '{хвоя}', 'Тёплый запах леса') returning id",
        [B],
      )
    ).rows[0]!.id;
    await pg.query(
      "insert into v4.products (bot_id, title, kind, base_price_minor, status, archived_at) values ($1, 'Свеча хвоя (архив)', 'file', 500000, 'archived', now())",
      [B],
    );
  });

  it("слово из ключевых слов — «передал продавцу» и товар кнопкой; дело заведено", async () => {
    const memory = { ...emptyMemory(), messageId: "m3" };
    const r = await shopTurn(db(), {
      botId: B,
      channel: "telegram",
      chatId: "601",
      shop,
      memory,
      tap: { kind: "text", text: "а есть что-нибудь с хвоя" },
    });
    expect(r.silent).toBe(false);
    const card = r.delivery?.op === "send" ? r.delivery.card : null;
    expect(card?.text.startsWith(REPLY_TEXTS.handedOff.ru)).toBe(true);
    expect(card?.text).toContain("1. Свеча №3");
    expect(card?.text).not.toContain("архив");
    expect(card?.buttons).toEqual([{ label: "Свеча №3", data: `open:${candle}` }]);
    expect(r.memory.found).toEqual([candle]);
    const n = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.cases where bot_id = $1 and kind = 'seller_request' and closed_at is null",
      [B],
    );
    expect(n.rows[0]!.n).toBe(1);
  });

  it("слово из описания тоже находит; ничего не нашлось — только «передал продавцу»", async () => {
    const hit = await shopTurn(db(), {
      botId: B,
      channel: "telegram",
      chatId: "602",
      shop,
      memory: { ...emptyMemory(), messageId: "m4" },
      tap: { kind: "text", text: "хочу запах леса" },
    });
    expect(text(hit)).toContain("1. Свеча №3");
    const miss = await shopTurn(db(), {
      botId: B,
      channel: "telegram",
      chatId: "603",
      shop,
      memory: { ...emptyMemory(), messageId: "m5" },
      tap: { kind: "text", text: "вы работаете в выходные" },
    });
    expect(text(miss)).toBe(REPLY_TEXTS.handedOff.ru);
  });
});

describe("без модели покупатель слышит, когда ответит продавец", () => {
  const C = "dddddddd-0000-4000-8000-000000000203";

  beforeAll(async () => {
    await pg.query(
      `insert into v4.shops (bot_id, base_currency, seller_profile)
       values ($1, 'KZT', jsonb_build_object('work_hours_note', 'Отвечаем с 10:00 до 19:00, кроме воскресенья.'))`,
      [C],
    );
  });

  it("часы из анкеты продавца — после «передал продавцу»", async () => {
    const r = await shopTurn(db(), {
      botId: C,
      channel: "telegram",
      chatId: "701",
      shop,
      memory: { ...emptyMemory(), messageId: "m6" },
      tap: { kind: "text", text: "а можно с доставкой в субботу" },
    });
    expect(text(r)).toBe(
      `${REPLY_TEXTS.handedOff.ru} Отвечаем с 10:00 до 19:00, кроме воскресенья.`,
    );
  });

  it("часов в анкете нет — только «передал продавцу»", async () => {
    const r = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "702",
      shop,
      memory: { ...emptyMemory(), messageId: "m7" },
      tap: { kind: "text", text: "а можно с доставкой в субботу" },
    });
    expect(text(r)).toBe(REPLY_TEXTS.handedOff.ru);
  });
});
