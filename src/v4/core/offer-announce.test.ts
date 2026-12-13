import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saveProduct, touchBuyer } from "./platform";
import { pgliteV4, v4Db } from "../test/pg";
import {
  announceLimitedOffer,
  listLimitedOffers,
  saveLimitedOffer,
  stopLimitedOffer,
} from "./limited-offers";
import { notificationButtons, notificationLine } from "../jobs/notify";
import type { QueuedNotification } from "./cases/cases";

/**
 * «Позвать покупателей» и «Акция кончается завтра» (144), как в v3 core/offers:
 * рассылка один раз на действующую акцию всем не заблокированным; напоминание —
 * одно, в последние 36 ч, днём по поясу магазина, только тем, кому рассылка ушла,
 * и только если звали раньше окна.
 */
const A = "a3a3a3a3-0000-4000-8000-00000000a144";
const B = "b3b3b3b3-0000-4000-8000-00000000b144";
let pg: PGlite;
const db = (bot = A) => pgliteV4(pg, { botId: bot });
const svc = () => pgliteV4(pg);
let n = 0;

async function buyer(bot = A) {
  return touchBuyer(db(bot), {
    botId: bot,
    channel: "telegram",
    externalId: `oa-${++n}`,
    country: "KZ",
  });
}

/** Конец акции — 23:59 по Алматы через `days` дней (UTC 18:59). */
function endOfDay(days: number) {
  const d = new Date(Date.now() + days * 86_400_000);
  d.setUTCHours(18, 59, 0, 0);
  return d;
}

async function offer(ends: Date, extra: { newPriceMinor?: number } = {}) {
  const p = await saveProduct(db(), {
    botId: A,
    title: `Свеча ${++n}`,
    kind: "file",
    priceMinor: 1_000_000,
  });
  if (!p.ok) throw new Error(p.code);
  const o = await saveLimitedOffer(db(), {
    botId: A,
    productId: p.value,
    ...(extra.newPriceMinor != null ? { newPriceMinor: extra.newPriceMinor } : { percent: 20 }),
    endsAt: ends.toISOString(),
    by: "seller",
  });
  if (!o.ok) throw new Error(o.code);
  return { id: o.value, productId: p.value };
}

const notes = async (kind: string, offerId: string) =>
  (
    await pg.query<{ buyer: string; params: Record<string, unknown> }>(
      "select params->>'buyer_id' buyer, params from v4.notifications where bot_id = $1 and kind = $2 and params->>'offer_id' = $3 order by created_at, id",
      [A, kind, offerId],
    )
  ).rows;

const remind = async (at: Date) =>
  Number(
    (await svc().call("queue_offer_reminders", { p_bot_id: A, p_now: at.toISOString() }))[0]
      ?.queue_offer_reminders,
  );

beforeAll(async () => {
  pg = await v4Db();
  for (const bot of [A, B])
    await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [bot]);
}, 60_000);
afterAll(async () => pg.close());

describe("позвать покупателей", () => {
  it("один раз: всем, кроме заблокированного; второй раз — offer_announced; чужой магазин — отказ", async () => {
    const [b1, b2, blocked] = [await buyer(), await buyer(), await buyer()];
    await buyer(B);
    await db().call("block_buyer", {
      p_bot_id: A,
      p_buyer_id: blocked,
      p_reason: "спам",
      p_by: "seller",
    });
    const o = await offer(endOfDay(3));
    const r = await announceLimitedOffer(db(), A, o.id);
    expect(r.ok).toBe(true);
    const got = (await notes("offer_announce", o.id)).map((x) => x.buyer);
    expect(got).toEqual(expect.arrayContaining([b1, b2]));
    expect(got).not.toContain(blocked);
    expect(r).toEqual({ ok: true, value: got.length });
    expect(await announceLimitedOffer(db(), A, o.id)).toEqual({
      ok: false,
      code: "offer_announced",
    });
    expect((await notes("offer_announce", o.id)).length).toBe(got.length);
    expect(await announceLimitedOffer(db(B), A, o.id)).toEqual({ ok: false, code: "foreign_bot" });
    const listed = (await listLimitedOffers(db(), A)).find((x) => x.id === o.id)!;
    expect(listed.announcedAt).not.toBeNull();
    expect(listed.announcedCount).toBe(got.length);
  });

  it("остановленную акцию не зовут", async () => {
    const o = await offer(endOfDay(3));
    await stopLimitedOffer(db(), A, o.id);
    expect(await announceLimitedOffer(db(), A, o.id)).toEqual({ ok: false, code: "bad_status" });
    expect(await notes("offer_announce", o.id)).toEqual([]);
  });

  it("текст и кнопки на 4 языках: процент или новая цена, конец по часам магазина", async () => {
    const o = await offer(endOfDay(3), { newPriceMinor: 750_000 });
    await buyer();
    await announceLimitedOffer(db(), A, o.id);
    const params = (await notes("offer_announce", o.id))[0]!.params;
    const q = {
      kind: "offer_announce",
      audience: "buyer",
      params,
    } as unknown as QueuedNotification;
    const ru = notificationLine(q, "ru")!;
    expect(ru).toContain("теперь 7500 KZT");
    expect(ru).toContain("23:59");
    for (const l of ["kk", "en", "uz"] as const) expect(notificationLine(q, l)).toBeTruthy();
    expect(notificationLine(q, "en")).toContain("now 7500 KZT");
    expect(notificationButtons(q, "ru").map((b) => b.data)).toEqual([
      `open:${o.productId}`,
      "catalog",
      "unsub",
    ]);
    const pct = {
      kind: "offer_remind",
      params: { ...params, new_price_minor: null, percent: 20, day: "today" },
    };
    expect(notificationLine(pct as unknown as QueuedNotification, "ru")).toMatch(
      /^⏰ Акция заканчивается сегодня: «.+» — −20 %, до /,
    );
  });
});

describe("акция кончается завтра", () => {
  it("одно напоминание тем, кому рассылка ушла; ночью и повторно — нет", async () => {
    const ends = endOfDay(3);
    const o = await offer(ends);
    const [ok1, failed] = [await buyer(), await buyer()];
    await announceLimitedOffer(db(), A, o.id);
    await pg.query(
      "update v4.notifications set status = case when params->>'buyer_id' = $2 then 'failed' else 'sent' end, sent_at = case when params->>'buyer_id' = $2 then null else now() end where bot_id = $1 and kind = 'offer_announce' and params->>'offer_id' = $3",
      [A, failed, o.id],
    );
    const before = new Date(ends.getTime() - 40 * 3_600_000);
    expect(await remind(before)).toBe(0);
    const night = new Date(ends.getTime() - 26 * 3_600_000); // 21:59 по Алматы накануне
    expect(await remind(night)).toBe(0);
    const noon = new Date(ends.getTime() - 35 * 3_600_000); // 12:59 по Алматы накануне
    const queued = await remind(noon);
    const got = await notes("offer_remind", o.id);
    expect(got.map((x) => x.buyer)).toContain(ok1);
    expect(got.map((x) => x.buyer)).not.toContain(failed);
    expect(queued).toBe(got.length);
    expect(got[0]!.params.day).toBe("tomorrow");
    expect(await remind(new Date(noon.getTime() + 3_600_000))).toBe(0);
  });

  it("позвали уже в окне — напоминания нет (пришло бы вслед за рассылкой)", async () => {
    const ends = new Date(Date.now() + 30 * 3_600_000);
    const o = await offer(ends);
    await buyer();
    await announceLimitedOffer(db(), A, o.id);
    await pg.query(
      "update v4.notifications set status = 'sent', sent_at = now() where bot_id = $1 and params->>'offer_id' = $2",
      [A, o.id],
    );
    for (let h = 1; h < 30; h += 1) await remind(new Date(Date.now() + h * 3_600_000));
    expect(await notes("offer_remind", o.id)).toEqual([]);
  });
});
