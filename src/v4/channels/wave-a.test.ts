import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parkedAgentModel } from "../agent/model";
import { saveProduct } from "../core/platform";
import { pgliteV4, v4Db } from "../test/pg";
import { adaptComment, adaptDirect, zernioIntent } from "./adapt";
import { marketingAllowed as marketingOpen } from "./inbound";
import { buyFromChannel } from "./buyer";

const A = "bbbbbbbb-0000-4000-8000-0000000000b2";

let pg: PGlite;
let productId = "";
const svc = () => pgliteV4(pg);

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  const saved = await saveProduct(svc(), {
    botId: A,
    title: "Тетрадь",
    kind: "file",
    priceMinor: 100_000,
    description: "5 класс",
  });
  if (!saved.ok) throw new Error(saved.code);
  productId = saved.value;
}, 60_000);
afterAll(async () => pg.close());

describe("тонкий адаптер Instagram без живой модели", () => {
  it("комментарий Instagram пишется в v4 и не зовёт модель", async () => {
    const intent = zernioIntent({
      id: "c1",
      event: "comment.received",
      post: { id: "post-1" },
      comment: { id: "c1", text: "хочу", author: { id: "ig-1", username: "anya" } },
    });
    expect(intent.type).toBe("comment");
    if (intent.type !== "comment") return;
    const row = await adaptComment(svc(), {
      botId: A,
      claimId: "c1",
      externalId: intent.externalId,
      postId: intent.postId,
      commenterId: intent.commenterId,
      text: intent.text,
      commentedAt: new Date("2026-11-01T00:00:00Z"),
    });
    expect(row.kind).toBe("comment");
  });
});

describe("один товар из трёх каналов", () => {
  it("Telegram, сайт и Direct создают по заказу, повтор заявки — нет", async () => {
    const channels = ["telegram", "web", "instagram"] as const;
    for (const channel of channels) {
      const bought = await buyFromChannel(svc(), {
        botId: A,
        channel,
        externalId: `${channel}-buyer`,
        country: "KZ",
        productIds: [productId],
        claimId: `${channel}:buy:1`,
        by: channel,
      });
      expect(bought.ok, channel).toBe(true);
    }
    const again = await buyFromChannel(svc(), {
      botId: A,
      channel: "web",
      externalId: "web-buyer",
      country: "KZ",
      productIds: [productId],
      claimId: "web:buy:1",
      by: "web",
    });
    expect(again).toEqual({ ok: false, code: "duplicate" });
    const n = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.orders where bot_id = $1",
      [A],
    );
    expect(n.rows[0]!.n).toBe(channels.length);
  });

  it("WhatsApp и Instagram вне 24 часов закрыты, внутри окна открыты", async () => {
    const then = new Date("2026-11-01T00:00:00Z");
    await adaptDirect(svc(), {
      botId: A,
      channel: "whatsapp",
      claimId: "wa:hi",
      externalId: "wa-9",
      text: "привет",
      model: parkedAgentModel,
      country: "KZ",
    });
    await adaptDirect(svc(), {
      botId: A,
      channel: "instagram",
      claimId: "ig:hi",
      externalId: "ig-9",
      text: "привет",
      model: parkedAgentModel,
      country: "KZ",
    });
    await pg.query(
      `update v4.buyer_channels set last_inbound_at = $2
        where bot_id = $1 and external_id in ('wa-9', 'ig-9')`,
      [A, then.toISOString()],
    );
    const later = new Date("2026-11-02T01:00:00Z");
    const inside = new Date("2026-11-01T01:00:00Z");
    expect(
      await marketingOpen(svc(), { botId: A, channel: "whatsapp", externalId: "wa-9", now: later }),
    ).toBe(false);
    expect(
      await marketingOpen(svc(), {
        botId: A,
        channel: "whatsapp",
        externalId: "wa-9",
        now: inside,
      }),
    ).toBe(true);
    // Покупатель без единой записи не открывает окно: вторую отправку не выдумываем.
    expect(
      await marketingOpen(svc(), {
        botId: A,
        channel: "instagram",
        externalId: "ig-never",
        now: later,
      }),
    ).toBe(false);
    expect(
      await marketingOpen(svc(), {
        botId: A,
        channel: "instagram",
        externalId: "ig-9",
        now: later,
      }),
    ).toBe(false);
    expect(
      await marketingOpen(svc(), {
        botId: A,
        channel: "instagram",
        externalId: "ig-9",
        now: inside,
      }),
    ).toBe(true);
  });
});
