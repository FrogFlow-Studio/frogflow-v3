import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rankKeys } from "@/core/giveaways/draw";
import {
  closeGiveaway,
  drawGiveaway,
  enterGiveaway,
  giveawayFromStart,
  giveawayLink,
  listGiveaways,
  listHashOf,
  rankBuyers,
  rerollGiveaway,
  saveGiveaway,
} from "./giveaways";
import { touchBuyer } from "./platform";
import { pgliteV4, v4Db } from "../test/pg";

const A = "cccccccc-0000-4000-8000-0000000000a1";
const B = "cccccccc-0000-4000-8000-0000000000b2";
const NOW = new Date("2026-12-06T10:00:00.000Z");
const LATER = new Date("2026-12-20T10:00:00.000Z");
const SEED = "0123456789abcdef0123456789abcdef";

let pg: PGlite;
const svc = () => pgliteV4(pg);
const asShop = (bot = A) => pgliteV4(pg, { botId: bot });

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT'), ($2, 'KZT')", [
    A,
    B,
  ]);
}, 60_000);
afterAll(async () => pg.close());

const form = (patch: Record<string, unknown> = {}) => ({
  title: "Зима",
  prize: "Сертификат",
  endsAt: "2026-12-13T10:00:00.000Z",
  winners: 2,
  ...patch,
});

async function buyers(n: number, prefix: string, bot = A): Promise<string[]> {
  const out: string[] = [];
  for (let i = 0; i < n; i++)
    out.push(
      await touchBuyer(svc(), {
        botId: bot,
        channel: "telegram",
        externalId: `${prefix}${i}`,
        name: `Покупатель ${i}`,
      }),
    );
  return out;
}

describe("розыгрыши v4", () => {
  it("ссылка участия: gw_<id> туда и обратно, чужое — не розыгрыш", () => {
    const id = "aaaaaaaa-0000-4000-8000-0000000000a1";
    const link = giveawayLink("@shop_bot", id);
    expect(link).toBe(`https://t.me/shop_bot?start=gw_${id}`);
    expect(giveawayFromStart(`gw_${id}`)).toBe(id);
    expect(giveawayFromStart("gw_xxx")).toBeNull();
    expect(giveawayFromStart("ref_123")).toBeNull();
  });

  it("место в выборе в базе то же, что rankKeys в v3 (проверяемость)", async () => {
    const keys = Array.from({ length: 40 }, (_, i) => `k${i}-${(i * 7919) % 97}`);
    const rows = await pg.query<{ buyer_key: string }>(
      "select buyer_key from v4.giveaway_rank($1, $2) order by pos",
      [SEED, keys],
    );
    expect(rows.rows.map((r) => r.buyer_key)).toEqual(rankKeys(SEED, keys));
    expect(rankBuyers(SEED, keys)).toEqual(rankKeys(SEED, keys));
  });

  it("неверные поля и правка с чужой версией отказывают, правка со своей — проходит", async () => {
    expect(await saveGiveaway(asShop(), A, form({ title: "" }), "seller", NOW)).toEqual({
      ok: false,
      reason: "bad",
    });
    expect(await saveGiveaway(asShop(), A, form({ winners: 51 }), "seller", NOW)).toEqual({
      ok: false,
      reason: "bad",
    });
    expect(
      await saveGiveaway(asShop(), A, form({ endsAt: "2026-12-01T00:00:00Z" }), "seller", NOW),
    ).toEqual({ ok: false, reason: "bad" });
    const made = await saveGiveaway(asShop(), A, form(), "seller", NOW);
    if (!made.ok) throw new Error(made.reason);
    const edit = (rev: number) =>
      saveGiveaway(asShop(), A, form({ id: made.id, rev, prize: "Два" }), "seller", NOW);
    const [a, b] = await Promise.all([edit(made.rev), edit(made.rev)]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    expect([a, b].find((x) => !x.ok)).toEqual({ ok: false, reason: "stale" });
  });

  it("участие: один раз, после срока — закрыто, заблокированный не участвует, чужой магазин не видит", async () => {
    const made = await saveGiveaway(asShop(), A, form(), "seller", NOW);
    if (!made.ok) throw new Error(made.reason);
    const [x, y] = await buyers(2, "e-");
    const enter = (buyerId: string, at = NOW) =>
      enterGiveaway(asShop(), { botId: A, giveawayId: made.id, buyerId }, at);
    const [e1, e2] = await Promise.all([enter(x!), enter(x!)]);
    expect([e1, e2].sort()).toEqual(["already", "entered"]);
    await pg.query("select v4.block_buyer($1, $2, 'спам', 'seller')", [A, y]);
    expect(await enter(y!)).toBe("blocked");
    expect(await enter(y!, LATER)).toBe("closed");
    expect(await enter(x!, LATER)).toBe("already");
    expect(
      await enterGiveaway(asShop(B), { botId: B, giveawayId: made.id, buyerId: x! }, NOW),
    ).toBe("not_found");
    const listB = await listGiveaways(asShop(B), B);
    expect(listB.find((g) => g.id === made.id)).toBeUndefined();
  });

  it("выбор: пока приём идёт — отказ; потом победители по зерну, один итог на два клика, приз и уведомление", async () => {
    const made = await saveGiveaway(
      asShop(),
      A,
      form({ title: "Весна", winners: 3, prizePromoPercent: 20, promoDays: 10 }),
      "seller",
      NOW,
    );
    if (!made.ok) throw new Error(made.reason);
    const people = await buyers(12, "d-");
    for (const p of people)
      expect(
        await enterGiveaway(asShop(), { botId: A, giveawayId: made.id, buyerId: p }, NOW),
      ).toBe("entered");
    const staffTg = "d-0";
    const early = await drawGiveaway(
      asShop(),
      { botId: A, id: made.id, staff: [staffTg], seed: SEED },
      NOW,
    );
    expect(early).toEqual({ ok: false, code: "giveaway_open" });
    expect(await closeGiveaway(asShop(), A, made.id, NOW)).toBe(true);
    expect(await closeGiveaway(asShop(), A, made.id, NOW)).toBe(false);

    const draw = () =>
      drawGiveaway(asShop(), { botId: A, id: made.id, staff: [staffTg], seed: SEED }, LATER);
    const [r1, r2] = await Promise.all([draw(), draw()]);
    if (!r1.ok || !r2.ok) throw new Error("draw");
    expect([r1.value.fresh, r2.value.fresh].sort()).toEqual([false, true]);
    expect(r1.value.result.winners).toEqual(r2.value.result.winners);

    const eligible = people.slice(1); // d-0 — сотрудник
    expect(r1.value.result.eligible).toBe(11);
    expect(r1.value.result.entered).toBe(12);
    expect(r1.value.result.listHash).toBe(listHashOf(eligible));
    expect(r1.value.result.winners).toEqual(rankBuyers(SEED, eligible).slice(0, 3));
    expect(r1.value.result.winners).not.toContain(people[0]);

    const notes = await pg.query<{ params: Record<string, unknown> }>(
      "select params from v4.notifications where bot_id = $1 and kind = 'giveaway_won' and params->>'title' = 'Весна'",
      [A],
    );
    expect(notes.rows).toHaveLength(3);
    const code = String(notes.rows[0]!.params.code);
    expect(code).toMatch(/^GW[0-9A-F]{8}$/);
    const promo = await pg.query<{ value: string; max_uses: number; once_per_buyer: boolean }>(
      "select value::text, max_uses, once_per_buyer from v4.promo_codes where bot_id = $1 and code = $2",
      [A, code],
    );
    expect(promo.rows[0]).toEqual({ value: "20", max_uses: 1, once_per_buyer: true });

    const [g] = (await listGiveaways(asShop(), A)).filter((x) => x.id === made.id);
    expect(g?.status).toBe("drawn");
    expect(g?.winnerNames.map((w) => w.id)).toEqual(r1.value.result.winners);
  });

  it("замена победителя: следующий по месту, причина обязательна, журнал в итоге", async () => {
    const made = await saveGiveaway(
      asShop(),
      A,
      form({ title: "Лето", winners: 1 }),
      "seller",
      NOW,
    );
    if (!made.ok) throw new Error(made.reason);
    const people = await buyers(5, "r-");
    for (const p of people)
      await enterGiveaway(asShop(), { botId: A, giveawayId: made.id, buyerId: p }, NOW);
    const drawn = await drawGiveaway(
      asShop(),
      { botId: A, id: made.id, staff: [], seed: SEED },
      LATER,
    );
    if (!drawn.ok) throw new Error(drawn.code);
    const order = rankBuyers(SEED, people);
    const out = drawn.value.result.winners[0]!;
    expect(out).toBe(order[0]);

    const noReason = await rerollGiveaway(asShop(), {
      botId: A,
      id: made.id,
      buyerId: out,
      reason: " ",
      staff: [],
      by: "seller",
    });
    expect(noReason).toEqual({ ok: false, code: "reason_required" });
    const rep = await rerollGiveaway(
      asShop(),
      { botId: A, id: made.id, buyerId: out, reason: "не ответил", staff: [], by: "seller" },
      LATER,
    );
    expect(rep).toEqual({ ok: true, value: order[1] });
    const notWinner = await rerollGiveaway(asShop(), {
      botId: A,
      id: made.id,
      buyerId: out,
      reason: "ещё раз",
      staff: [],
      by: "seller",
    });
    expect(notWinner).toEqual({ ok: false, code: "bad_status" });
    const [g] = (await listGiveaways(asShop(), A)).filter((x) => x.id === made.id);
    expect(g?.result?.winners).toEqual([order[1]]);
    expect(g?.result?.rerolls).toMatchObject([
      { replaced: out, by: order[1], reason: "не ответил", actor: "seller" },
    ]);
    const again = await drawGiveaway(asShop(), { botId: A, id: made.id, staff: [] }, LATER);
    if (!again.ok) throw new Error(again.code);
    expect(again.value.fresh).toBe(false);
    expect(again.value.result.seed).toBe(SEED);
  });

  it("условие «оплаченный заказ»: без оплаты не допускается", async () => {
    const made = await saveGiveaway(
      asShop(),
      A,
      form({ title: "Оплата", winners: 5, requirePaid: true }),
      "seller",
      NOW,
    );
    if (!made.ok) throw new Error(made.reason);
    const [p] = await buyers(1, "p-");
    await enterGiveaway(asShop(), { botId: A, giveawayId: made.id, buyerId: p! }, NOW);
    await closeGiveaway(asShop(), A, made.id, NOW);
    const drawn = await drawGiveaway(asShop(), { botId: A, id: made.id, staff: [] }, LATER);
    if (!drawn.ok) throw new Error(drawn.code);
    expect(drawn.value.result.entered).toBe(1);
    expect(drawn.value.result.eligible).toBe(0);
    expect(drawn.value.result.winners).toEqual([]);
  });
});
