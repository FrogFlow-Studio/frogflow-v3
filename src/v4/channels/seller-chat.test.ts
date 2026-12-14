import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TelegramApi, TgResult } from "@/channels/telegram/api";
import type { SendResult } from "@/channels/zernio/api.server";
import { openCase, closeCase } from "../core/cases/cases";
import { runV4Cron, type V4CronDeps } from "../jobs/cron.server";
import { pgliteV4, v4Db } from "../test/pg";
import { SELLER_CHAT_TEXTS, sellerChatTurn, sellerOnce } from "./seller-chat";

/**
 * Продавец пишет боту: не каталог, а ответ покупателю одной строкой.
 * «Дошло» — покупатель в Telegram получил текст продавца (подставной Telegram).
 */

const S = "e5e5e5e5-0000-4000-8000-000000000421";
let pg: PGlite;
let buyerId = "";

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [S]);
  buyerId = (
    await pg.query<{ id: string }>(
      "select v4.touch_buyer($1, 'telegram', 'tg-buyer-1', now(), null, 'kk') id",
      [S],
    )
  ).rows[0]!.id;
}, 60_000);
afterAll(async () => pg.close());

function deps(tg: { chat: string; text: string }[]): V4CronDeps {
  const api: TelegramApi = {
    call: async <X>(_m: string, p?: unknown) => {
      const x = p as { chat_id: string; text?: string };
      tg.push({ chat: String(x.chat_id), text: x.text ?? "" });
      return { ok: true, result: { message_id: 1 } } as TgResult<X>;
    },
    fileUrl: (f) => f,
  };
  return {
    db: pgliteV4(pg),
    botIds: [S],
    shops: async () => [
      {
        botId: S,
        telegram: api,
        zernio: { instagram: null, whatsapp: null },
        sellerChatIds: ["seller-1"],
        sellerLang: "ru",
      },
    ],
    appUrl: "https://frogflow.tech",
    operator: null,
    sendInbox: async (): Promise<SendResult> => ({ ok: true }),
  };
}

describe("сообщения продавца в бот", () => {
  it("уведомление о деле подсказывает reply:, ответ одной строкой доходит покупателю, второй — нет", async () => {
    const db = pgliteV4(pg, { botId: S });
    const opened = await openCase(db, {
      botId: S,
      kind: "handoff",
      dedupeKey: `buyer:${buyerId}`,
      by: "buyer",
      buyerId,
    });
    if (!opened.ok) throw new Error(opened.code);
    const caseId = opened.value.caseId;

    const tg: { chat: string; text: string }[] = [];
    await runV4Cron("notify-now", deps(tg));
    const toSeller = tg.filter((m) => m.chat === "seller-1");
    expect(toSeller).toHaveLength(1);
    expect(toSeller[0]!.text).toContain(`reply:${caseId}`);

    expect(
      await sellerChatTurn(db, {
        botId: S,
        text: `reply:${caseId} Здравствуйте, курс ещё есть`,
        lang: "ru",
      }),
    ).toBe(SELLER_CHAT_TEXTS.sent.ru);
    expect(
      await sellerChatTurn(db, { botId: S, text: `reply:${caseId} ещё раз`, lang: "ru" }),
    ).toBe(SELLER_CHAT_TEXTS.already.ru);

    tg.length = 0;
    await runV4Cron("notify-now", deps(tg));
    expect(tg).toEqual([{ chat: "tg-buyer-1", text: "Сатушы: Здравствуйте, курс ещё есть" }]);
    await runV4Cron("notify-now", deps(tg));
    expect(tg).toHaveLength(1);
  });

  it("ответ на уведомление о деле (свайп «Ответить») уходит покупателю без номера дела (4.14)", async () => {
    const db = pgliteV4(pg, { botId: S });
    const opened = await openCase(db, {
      botId: S,
      kind: "seller_request",
      dedupeKey: "swipe-reply",
      by: "buyer",
      buyerId,
    });
    if (!opened.ok) throw new Error(opened.code);
    const caseId = opened.value.caseId;
    const tg: { chat: string; text: string }[] = [];
    await runV4Cron("notify-now", deps(tg));
    const notice = tg.find((m) => m.chat === "seller-1" && m.text.includes(caseId));
    if (!notice) throw new Error("нет уведомления продавцу");

    const asked: string[] = [];
    const answer = await sellerChatTurn(db, {
      botId: S,
      text: "Да, размер M есть",
      lang: "ru",
      replyTo: notice.text,
      assistant: async (t) => {
        asked.push(t);
        return "помощник";
      },
    });
    expect(answer).toBe(SELLER_CHAT_TEXTS.sent.ru);
    // Ответ на уведомление — покупателю, не помощнику.
    expect(asked).toEqual([]);

    tg.length = 0;
    await runV4Cron("notify-now", deps(tg));
    expect(tg.map((m) => m.text)).toContain("Сатушы: Да, размер M есть");

    // Ответ на сообщение без номера дела — как обычный текст: помощнику.
    expect(
      await sellerChatTurn(db, {
        botId: S,
        text: "Сколько заказов сегодня?",
        lang: "ru",
        replyTo: "Сегодня заказов нет.",
        assistant: async () => "Ноль.",
      }),
    ).toBe("Ноль.");
  });

  it("обычный текст продавца — подсказка, не каталог и не эхо; закрытое дело — честный отказ", async () => {
    const db = pgliteV4(pg, { botId: S });
    expect(await sellerChatTurn(db, { botId: S, text: "/start", lang: "kk" })).toBe(
      SELLER_CHAT_TEXTS.hint.kk,
    );
    expect(await sellerChatTurn(db, { botId: S, text: null, lang: "uz" })).toBe(
      SELLER_CHAT_TEXTS.hint.uz,
    );
    const opened = await openCase(db, {
      botId: S,
      kind: "seller_request",
      dedupeKey: "closed-one",
      by: "test",
      buyerId,
    });
    if (!opened.ok) throw new Error(opened.code);
    await closeCase(db, { botId: S, caseId: opened.value.caseId, note: "готово", by: "seller" });
    expect(
      await sellerChatTurn(db, {
        botId: S,
        text: `reply:${opened.value.caseId} поздно`,
        lang: "en",
      }),
    ).toBe(SELLER_CHAT_TEXTS.closed.en);
    const memory = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.buyer_channels where bot_id = $1 and external_id = 'seller-1'",
      [S],
    );
    expect(memory.rows[0]!.n).toBe(0);
  });
});

describe("помощник в чате продавца (2А)", () => {
  it("текст без reply: — помощнику; не ответил (модель на стоянке) — прежняя подсказка; reply: — мимо помощника", async () => {
    const asked: string[] = [];
    const db = pgliteV4(pg, { botId: S });
    const answer = await sellerChatTurn(db, {
      botId: S,
      text: "Расскажи о магазине",
      lang: "ru",
      assistant: async (t) => {
        asked.push(t);
        return "Сегодня заказов нет.";
      },
    });
    expect(answer).toBe("Сегодня заказов нет.");
    const parked = await sellerChatTurn(db, {
      botId: S,
      text: "Расскажи о магазине",
      lang: "ru",
      assistant: async () => null,
    });
    expect(parked).toBe(SELLER_CHAT_TEXTS.hint.ru);
    const named = await sellerChatTurn(db, {
      botId: S,
      text: "Расскажи о магазине",
      lang: "ru",
      shopName: "Тест v4",
      assistant: async () => null,
    });
    expect(named).toBe(
      `${SELLER_CHAT_TEXTS.who.ru.replaceAll("{shop}", "Тест v4")} ${SELLER_CHAT_TEXTS.hint.ru}`,
    );
    await sellerChatTurn(db, {
      botId: S,
      text: "reply:bad текст",
      lang: "ru",
      assistant: async (t) => {
        asked.push(t);
        return "нет";
      },
    });
    expect(asked).toEqual(["Расскажи о магазине"]);
  });
});

describe("ход продавца один раз на апдейт (4.11)", () => {
  it("повтор update_id — без второй подсказки; упавший ход можно повторить", async () => {
    const db = pgliteV4(pg);
    const hints: string[] = [];
    const turn = () =>
      sellerChatTurn(db, { botId: S, text: "привет", lang: "ru" }).then((t) => {
        hints.push(t);
        return t;
      });
    expect((await sellerOnce(db, S, "501", turn)).ran).toBe(true);
    expect((await sellerOnce(db, S, "501", turn)).ran).toBe(false);
    expect(hints).toHaveLength(1);
    await expect(
      sellerOnce(db, S, "502", async () => {
        throw new Error("обрыв");
      }),
    ).rejects.toThrow("обрыв");
    expect((await sellerOnce(db, S, "502", turn)).ran).toBe(true);
    expect(hints).toHaveLength(2);
  });
});
