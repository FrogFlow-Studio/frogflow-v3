import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SendOutcome } from "@/v4/core/cases/cases";
import { pgliteV4, v4Db } from "@/v4/test/pg";
import type { CardButton, InstagramChannel } from "@/v4/channels/channel";
import { acceptComment, runCommentSends } from "@/v4/channels/comments";
import type { CheckoutShop } from "@/v4/channels/checkout-card";
import { runShopHook, type CardPost, type ShopEvent } from "@/v4/channels/shop-hook";

/**
 * Две ступени в Direct (осознанное решение, CLAUDE.md): первое сообщение по
 * комментарию без кнопок, покупатель отвечает «+», второе — карточка с
 * кнопкой. Откуда: план недели 30.11, пункт 2.3 — в v4 «+» уходил в ход
 * магазина и тонул (карточку после «+» не вызывал никто), а кнопка карточки
 * «Купить» (v4buy:<товар>) магазином не понималась.
 */

const A = "dddddddd-0000-4000-8000-000000000431";
const POST = "17890000000000431";
let pg: PGlite;
let product = "";

const shop: CheckoutShop = {
  physical: false,
  flowers: false,
  countries: [
    { id: "KZ", label: { ru: "Казахстан", kk: "Қазақстан", en: "Kazakhstan", uz: "Qozog'iston" } },
  ],
  payMethods: [
    { id: "transfer", label: { ru: "Перевод", kk: "Аударым", en: "Transfer", uz: "O'tkazma" } },
  ],
  zones: [],
  dates: [],
  minDate: "2026-01-01",
};

type Sent = { kind: string; to: string; text: string; buttons?: CardButton[] };
function channel() {
  const sent: Sent[] = [];
  const go = async (s: Sent): Promise<SendOutcome> => {
    sent.push(s);
    return "sent";
  };
  const ch: InstagramChannel = {
    publicReply: (_p, to, text) => go({ kind: "public", to, text }),
    privateReply: (_p, to, text) => go({ kind: "dm", to, text }),
    sendCard: (to, text, buttons) => go({ kind: "card", to, text, buttons }),
  };
  return { ch, sent };
}

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  product = (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Тетрадь', 'file', 450000) returning id",
      [A],
    )
  ).rows[0]!.id;
  await pg.query(
    `insert into v4.payment_methods (bot_id, kind, country, currency, details)
     values ($1, 'transfer', 'KZ', 'KZT', 'Kaspi Gold')`,
    [A],
  );
  await pg.query(
    `insert into v4.comment_rules (bot_id, post_id, match_mode, keywords, public_reply, dm_first, product_id, card_text)
     values ($1, $2, 'contains', '{хочу}', 'Написала в Direct', 'Ответьте «+», пришлю тетрадь с кнопкой.', $3, 'Тетрадь — 4 500 ₸')`,
    [A, POST, product],
  );
}, 60_000);
afterAll(async () => pg?.close());

describe("диалог v4: две ступени в Direct", () => {
  it("комментарий → Direct без кнопок → «+» → карточка с кнопкой один раз → «Купить» ведёт в оформление", async () => {
    const T0 = new Date(Date.now() - 120_000);
    const c = await acceptComment(pgliteV4(pg, { botId: A }), {
      botId: A,
      externalId: "c-431",
      postId: POST,
      commenterId: "ig-431",
      text: "хочу",
      commentedAt: T0,
      now: T0,
    });
    expect(c.verdict).toBe("rule");
    const first = channel();
    await runCommentSends(pgliteV4(pg), () => first.ch, { now: () => new Date() });
    const dm = first.sent.find((s) => s.kind === "dm");
    expect(dm?.text).toContain("Ответьте «+»");
    expect(first.sent.some((s) => s.kind === "card")).toBe(false);

    const direct = channel();
    const cards: CardPost[] = [];
    let n = 0;
    const tap = (t: ShopEvent["tap"]) =>
      runShopHook(pgliteV4(pg, { botId: A }), {
        botId: A,
        shop,
        send: async (m) => {
          cards.push(m);
          return { outcome: "sent", messageId: null };
        },
        conversation: { conversationId: "conv-431", accountId: "acc-431" },
        direct: direct.ch,
        event: {
          eventId: `ig-431-${++n}`,
          channel: "instagram",
          chatId: "ig-431",
          windowOpen: true,
          tap: t,
        },
      });

    await tap({ kind: "text", text: "+" });
    expect(direct.sent).toEqual([
      {
        kind: "card",
        to: "conv-431",
        text: "Тетрадь — 4 500 ₸",
        buttons: [{ kind: "buy", productId: product, label: "Купить" }],
      },
    ]);
    expect(cards).toEqual([]);

    // Второй «+» карточку не повторяет.
    await tap({ kind: "text", text: "+" });
    expect(direct.sent).toHaveLength(1);

    await tap({ kind: "button", data: `v4buy:${product}` });
    const checkout = cards.at(-1)!;
    expect(checkout.buttons.map((b) => b.data)).toContain("lang:ru");
  });
});
