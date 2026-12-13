import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pgliteV4, v4Db } from "../test/pg";
import { WORD_TEXTS } from "./buyer-texts";
import type { CheckoutShop } from "./checkout-card";
import { emptyMemory, shopTurn } from "./shop-turn";
import type { ShopTurnInput } from "./turn/memory";

/**
 * Самозапись дня рождения (вопрос 13, как v3 ?start=bday): ссылка продавца
 * спрашивает дату, покупатель пишет «15.03» — день в карточке покупателя;
 * неверная дата — переспросить; без модуля funnel ссылка — обычный /start.
 */

const A = "dddddddd-0000-4000-8000-0000000b0d13";
const base: CheckoutShop = {
  physical: false,
  flowers: false,
  countries: [],
  payMethods: [],
  zones: [],
  dates: [],
  minDate: "2026-12-01",
};

let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
}, 60_000);
afterAll(async () => pg.close());

const text = (r: Awaited<ReturnType<typeof shopTurn>>) =>
  r.delivery && "card" in r.delivery ? r.delivery.card.text : "";

const birthday = async (chat: string) =>
  (
    await pg.query<{ birthday: string | null }>(
      `select b.birthday from v4.buyers b join v4.buyer_channels c
         on c.bot_id = b.bot_id and c.buyer_id = b.id
       where b.bot_id = $1 and c.channel = 'telegram' and c.external_id = $2`,
      [A, chat],
    )
  ).rows[0]?.birthday;

function chat(chatId: string, modules: Record<string, boolean>) {
  let memory = emptyMemory();
  return async (tap: ShopTurnInput["tap"]) => {
    const r = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId,
      shop: { ...base, modules } as CheckoutShop,
      memory,
      tap,
    });
    memory = r.memory;
    return r;
  };
}

describe("день рождения по ссылке ?start=bday", () => {
  it("спросили, неверная дата — переспросить, верная — записана", async () => {
    const say = chat("13001", { funnel: true });
    expect(text(await say({ kind: "start", payload: "bday" }))).toBe(WORD_TEXTS.BDAY_ASK.ru);
    expect(text(await say({ kind: "text", text: "32 марта" }))).toBe(WORD_TEXTS.BDAY_BAD.ru);
    expect(await birthday("13001")).toBeNull();
    expect(text(await say({ kind: "text", text: "15.03.1990" }))).toBe(WORD_TEXTS.BDAY_SAVED.ru);
    expect(await birthday("13001")).toBe("03-15");
    // Дальше «15.04» — уже не дата рождения.
    await say({ kind: "text", text: "15.04" });
    expect(await birthday("13001")).toBe("03-15");
  });

  it("без модуля funnel ссылка — обычный /start", async () => {
    const say = chat("13002", {});
    expect(text(await say({ kind: "start", payload: "bday" }))).not.toBe(WORD_TEXTS.BDAY_ASK.ru);
    await say({ kind: "text", text: "15.03" });
    expect(await birthday("13002")).toBeNull();
  });
});
