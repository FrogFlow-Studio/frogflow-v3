import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openCase } from "../core/cases/cases";
import { saveProduct, touchBuyer } from "../core/platform";
import { runJobs } from "../jobs/runner";
import { pgliteV4, v4Db } from "../test/pg";
import type { WaitPost } from "./funnel-wait";
import { OFFER_CARD, offerCardHandler, offerToCase } from "./offer-card";

/**
 * «Отправить товар в чат» (058): продавец ставит задачу из разговора, крон шлёт
 * покупателю карточку с «Купить» по настоящему предложению; двойной клик — одна
 * карточка; закрытый разговор и неактивный товар — отказ; Direct с закрытым окном —
 * не шлём; вторая попытка той же задачи — не шлём (могло дойти).
 */
const A = "a8a8a8a8-0000-4000-8000-000000005801";
let pg: PGlite;
let productId = "";
let draftId = "";
let tgCase = "";
let igCase = "";

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  const db = pgliteV4(pg, { botId: A });
  const p = await saveProduct(db, {
    botId: A,
    title: "Курс по свечам",
    kind: "file",
    priceMinor: 990000,
  });
  if (!p.ok) throw new Error(p.code);
  productId = p.value;
  const d = await saveProduct(db, {
    botId: A,
    title: "Снятый с продажи",
    kind: "file",
    priceMinor: 1,
  });
  if (!d.ok) throw new Error(d.code);
  draftId = d.value;
  await pg.query("update v4.products set status = 'archived', archived_at = now() where id = $1", [
    draftId,
  ]);
  const tg = await touchBuyer(db, {
    botId: A,
    channel: "telegram",
    externalId: "555",
    country: "KZ",
    language: "kk",
  });
  const ig = await touchBuyer(db, {
    botId: A,
    channel: "instagram",
    externalId: "ig-9",
    country: "KZ",
  });
  for (const [buyerId, key] of [
    [tg, "tg"],
    [ig, "ig"],
  ] as const) {
    const c = await openCase(db, {
      botId: A,
      kind: "seller_request",
      dedupeKey: key,
      by: "bot",
      buyerId,
    });
    if (!c.ok) throw new Error(c.code);
    if (key === "tg") tgCase = c.value.caseId;
    else igCase = c.value.caseId;
  }
}, 60_000);
afterAll(async () => pg?.close());

const posted: Parameters<WaitPost>[0][] = [];
const post: WaitPost = async (m) => {
  posted.push(m);
  return "sent";
};
const run = () =>
  runJobs(pgliteV4(pg), { [OFFER_CARD]: offerCardHandler(pgliteV4(pg), post) }, { botIds: [A] });

describe("товар в чат v4", () => {
  it("двойной клик — одна задача; крон шлёт карточку с «Купить» на языке покупателя", async () => {
    const db = pgliteV4(pg, { botId: A });
    const input = { botId: A, caseId: tgCase, productId, ref: "click-0001" };
    expect(await offerToCase(db, input)).toBe("queued");
    expect(await offerToCase(db, input)).toBe("repeat");
    await run();
    expect(posted).toHaveLength(1);
    const m = posted[0]!;
    expect([m.channel, m.chatId]).toEqual(["telegram", "555"]);
    expect(m.card.text).toContain("Курс по свечам");
    expect(m.card.text).toContain("9900");
    const buy = m.card.buttons[0]!;
    expect(buy.label).toBe("Сатып алу");
    const offerId = buy.data.replace("offer:", "");
    const offer = await pg.query("select origin from v4.offers where id = $1", [offerId]);
    expect(offer.rows).toEqual([{ origin: "seller" }]);
    await run();
    expect(posted).toHaveLength(1);
  });

  it("неактивный товар и закрытый разговор — отказ без задачи", async () => {
    const db = pgliteV4(pg, { botId: A });
    expect(
      await offerToCase(db, { botId: A, caseId: tgCase, productId: draftId, ref: "click-0002" }),
    ).toBe("no_product");
    await pg.query(
      "update v4.cases set status = 'closed', closed_at = now(), close_note = 'тест' where id = $1",
      [tgCase],
    );
    expect(await offerToCase(db, { botId: A, caseId: tgCase, productId, ref: "click-0003" })).toBe(
      "closed",
    );
  });

  it("Direct: окно 24 ч закрыто — не шлём; открыто — карточка уходит в Direct", async () => {
    const before = posted.length;
    await pg.query(
      "update v4.buyer_channels set last_inbound_at = now() - interval '2 days', conversation_id = 'conv-9' where bot_id = $1 and external_id = 'ig-9'",
      [A],
    );
    expect(
      await offerToCase(pgliteV4(pg, { botId: A }), {
        botId: A,
        caseId: igCase,
        productId,
        ref: "click-0004",
      }),
    ).toBe("queued");
    await run();
    expect(posted.length).toBe(before);
    // Продавец нажал «Отправить» — окно закрыто, ему дело, а не тишина (10.5).
    const win = await pg.query<{ reason: string }>(
      "select detail->>'reason' reason from v4.cases where bot_id = $1 and dedupe_key like 'offer_not_sent:%'",
      [A],
    );
    expect(win.rows.map((r) => r.reason)).toEqual(["window_closed"]);
    await pg.query(
      "update v4.buyer_channels set last_inbound_at = now() where bot_id = $1 and external_id = 'ig-9'",
      [A],
    );
    expect(
      await offerToCase(pgliteV4(pg, { botId: A }), {
        botId: A,
        caseId: igCase,
        productId,
        ref: "click-0005",
      }),
    ).toBe("queued");
    await run();
    expect(posted.length).toBe(before + 1);
    expect(posted.at(-1)).toMatchObject({
      channel: "instagram",
      chatId: "ig-9",
      address: { conversationId: "conv-9" },
    });
  });

  it("вторая попытка той же задачи не шлёт, но продавец знает, что карточка могла не дойти", async () => {
    const before = posted.length;
    const buyer = (
      await pg.query<{ buyer_id: string }>(
        "select buyer_id from v4.buyer_channels where bot_id = $1 and external_id = '555'",
        [A],
      )
    ).rows[0]!.buyer_id;
    const out = await offerCardHandler(pgliteV4(pg), post)(
      {
        id: 901,
        botId: A,
        kind: OFFER_CARD,
        payload: { buyer_id: buyer, product_id: productId },
        attempts: 2,
      },
      AbortSignal.timeout(1000),
    );
    expect(out).toEqual({ ok: true });
    expect(posted.length).toBe(before);
    const unsure = await pg.query<{ why: string; buyer: string }>(
      "select detail->>'why' why, buyer_id::text buyer from v4.cases where bot_id = $1 and dedupe_key = 'offer_not_sent:j901'",
      [A],
    );
    expect(unsure.rows).toEqual([{ why: "unsure", buyer }]);
  });

  it("канал не принял карточку — дело продавцу", async () => {
    const buyer = (
      await pg.query<{ buyer_id: string }>(
        "select buyer_id from v4.buyer_channels where bot_id = $1 and external_id = '555'",
        [A],
      )
    ).rows[0]!.buyer_id;
    const refused: WaitPost = async () => "failed";
    await offerCardHandler(pgliteV4(pg), refused)(
      {
        id: 902,
        botId: A,
        kind: OFFER_CARD,
        payload: { buyer_id: buyer, product_id: productId },
        attempts: 1,
      },
      AbortSignal.timeout(1000),
    );
    const failed = await pg.query<{ why: string }>(
      "select detail->>'why' why from v4.cases where bot_id = $1 and dedupe_key = 'offer_not_sent:j902'",
      [A],
    );
    expect(failed.rows).toEqual([{ why: "failed" }]);
  });
});
