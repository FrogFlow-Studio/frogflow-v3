import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeGiveaway, drawGiveaway, enterGiveaway, saveGiveaway } from "@/v4/core/giveaways";
import { touchBuyer } from "@/v4/core/platform";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import { v4StoreGiveaway } from "./giveaway-v4.server";

/** Итоги розыгрыша магазина на v4: маска имён, чужой магазин и неверный id — «нет». */
const A = "cccccccc-0000-4000-8000-0000000000f1";
const B = "cccccccc-0000-4000-8000-0000000000f2";
let pg: PGlite;
const svc = () => pgliteV4(pg);

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT'), ($2, 'KZT')", [
    A,
    B,
  ]);
}, 60_000);
afterAll(async () => pg.close());

describe("итоги розыгрыша v4 на витрине", () => {
  it("до выбора — без итога, после — маска имени, зерно и хеш; чужой магазин не видит", async () => {
    const g = await saveGiveaway(
      svc(),
      A,
      {
        title: "Осень",
        prize: "Открытки",
        endsAt: new Date(Date.now() + 86_400_000).toISOString(),
        winners: 1,
      },
      "seller",
    );
    if (!g.ok) throw new Error(g.reason);
    const buyer = await touchBuyer(svc(), {
      botId: A,
      channel: "telegram",
      externalId: "501",
      name: "Айгерим",
    });
    await enterGiveaway(svc(), { botId: A, giveawayId: g.id, buyerId: buyer });
    const before = await v4StoreGiveaway(svc(), A, g.id);
    expect(before).toMatchObject({ title: "Осень", entered: 1, winnersCount: 1, result: null });

    await closeGiveaway(svc(), A, g.id);
    const drawn = await drawGiveaway(svc(), { botId: A, id: g.id, staff: [] });
    if (!drawn.ok) throw new Error(drawn.code);
    const after = await v4StoreGiveaway(svc(), A, g.id.toUpperCase());
    expect(after?.result?.winners).toEqual(["Ай***"]);
    expect(after?.result?.seed).toBe(drawn.value.result.seed);
    expect(after?.result?.listHash).toBe(drawn.value.result.listHash);
    expect(JSON.stringify(after)).not.toContain(buyer);

    expect(await v4StoreGiveaway(svc(), B, g.id)).toBeNull();
    expect(await v4StoreGiveaway(svc(), A, "abcd1234")).toBeNull();
  });
});
