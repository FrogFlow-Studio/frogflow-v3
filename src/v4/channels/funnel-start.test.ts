import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FALLBACK_MIN_AGE_MS } from "@/core/instagram/comment-rules";
import { pgliteV4, v4Db } from "../test/pg";
import { emptyMemory, shopTurn } from "./shop-turn";
import type { CheckoutShop } from "./checkout-card";
import { funnelClaimKey, startFunnel } from "./funnel-start";
import { funnelEmpty, funnelScreen, funnelStepLabel, listFunnels, saveFunnel } from "./funnel";

/**
 * Пуски воронки. Откуда: план недели, вторник. Та же карточка, что в
 * понедельник. Комментарий и две ступени Direct этот путь не подменяет.
 */

const A = "dddddddd-0000-4000-8000-000000000041";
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

let pg: PGlite;
let productId = "";
const db = () => pgliteV4(pg);

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  productId = (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Палитра', 'file', 5000) returning id",
      [A],
    )
  ).rows[0]!.id;
}, 60_000);
afterAll(async () => pg.close());

const sends = () =>
  pg.query<{ n: number }>("select count(*)::int n from v4.funnel_sends where bot_id = $1", [A]);

describe("пуски воронки", () => {
  it("/start без воронки — карточка каталога, не абзац", async () => {
    const opened = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "1",
      shop,
      memory: emptyMemory(),
      tap: { kind: "start" },
    });
    const text = opened.delivery?.op === "send" ? opened.delivery.card.text : "";
    expect(opened.delivery?.op === "send" && opened.delivery.card.screen).toBe("catalog");
    expect(text.startsWith("1/")).toBe(true);
    expect(text).not.toMatch(/добро пожаловать/i);
  });

  it("два пуска одной воронки — одна отправка, слово и кнопка шлют ту же карточку", async () => {
    const saved = await saveFunnel(db(), {
      botId: A,
      name: "Старт",
      triggerKind: "start",
      steps: [{ kind: "card", payload: { productId } }],
    });
    const again = await saveFunnel(db(), {
      botId: A,
      name: "Старт",
      triggerKind: "start",
      funnelId: saved.id,
      rev: saved.rev,
      steps: [
        { kind: "card", payload: { productId } },
        { kind: "wait", payload: { hours: 1 } },
      ],
    });
    expect(again.saved).toBe(true);
    expect(again.steps).toBe(2);
    const first = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "77",
      shop,
      memory: emptyMemory(),
      tap: { kind: "start" },
    });
    const card = first.delivery?.op === "send" ? first.delivery.card : null;
    expect(card?.screen).toBe("product");
    expect(card?.text).toContain("Палитра");
    expect(card?.text).toContain("50.00 KZT");
    expect(card?.buttons.map((b) => b.label)).toEqual(["Купить", "Назад"]);
    const second = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "77",
      shop,
      memory: emptyMemory(),
      tap: { kind: "start" },
    });
    expect(second.silent).toBe(false);
    const secondCard = second.delivery?.op === "send" ? second.delivery.card : null;
    expect(secondCard?.screen).toBe("catalog");
    expect((await sends()).rows[0]!.n).toBe(1);
    const later = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "77",
      shop,
      memory: emptyMemory(),
      tap: { kind: "start" },
      eventId: "week-later",
    });
    expect(later.delivery?.op === "send" && later.delivery.card.text).toContain("Палитра");
    expect((await sends()).rows[0]!.n).toBe(2);
    const key = funnelClaimKey("start", saved.id, "week-later");
    expect(key).toContain(saved.id);
    expect(key).toContain("week-later");
    expect(key).not.toContain("Палитра");

    await saveFunnel(db(), {
      botId: A,
      name: "Слово",
      triggerKind: "keyword",
      triggerValue: "хочу",
      steps: [{ kind: "card", payload: { productId, text: "Длинный абзац про скидку" } }],
    });
    const word = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "88",
      shop,
      memory: { ...emptyMemory(), messageId: "m1" },
      tap: { kind: "text", text: "Хочу" },
    });
    const wordCard = word.delivery?.op === "edit" ? word.delivery.card : null;
    expect(wordCard?.text).toContain("Палитра");
    expect(wordCard?.text).not.toContain("абзац");

    await saveFunnel(db(), {
      botId: A,
      name: "Кнопка",
      triggerKind: "button",
      triggerValue: "f:btn:palette",
      steps: [{ kind: "card", payload: { productId } }],
    });
    const button = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "89",
      shop,
      memory: emptyMemory(),
      tap: { kind: "button", data: "f:btn:palette" },
    });
    expect(button.delivery?.op === "send" && button.delivery.card.text).toContain("Палитра");

    const story = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "90",
      shop,
      memory: emptyMemory(),
      tap: { kind: "story", productId },
    });
    expect(story.delivery).toBeNull();
    await saveFunnel(db(), {
      botId: A,
      name: "Сторис",
      triggerKind: "story",
      triggerValue: productId,
      steps: [{ kind: "card", payload: { productId } }],
    });
    const storyCard = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "90",
      shop,
      memory: emptyMemory(),
      tap: { kind: "story", productId },
    });
    expect(storyCard.delivery?.op === "send" && storyCard.delivery.card.text).toContain("Палитра");

    await saveFunnel(db(), {
      botId: A,
      name: "Рассылка",
      triggerKind: "broadcast",
      triggerValue: "camp",
      steps: [{ kind: "card", payload: { productId, text: "Отдельный текст рассылки" } }],
    });
    const cast = await startFunnel(db(), {
      botId: A,
      channel: "telegram",
      chatId: "91",
      triggerKind: "broadcast",
      triggerValue: "camp",
      windowOpen: true,
    });
    expect(cast.delivery?.op === "send" && cast.delivery.card.text).toContain("Палитра");
    expect(cast.delivery?.op === "send" && cast.delivery.card.text).not.toContain("Отдельный");
    const castAgain = await startFunnel(db(), {
      botId: A,
      channel: "telegram",
      chatId: "91",
      triggerKind: "broadcast",
      triggerValue: "camp",
      windowOpen: true,
    });
    expect(castAgain.repeat).toBe(true);
    expect(castAgain.delivery).toBeNull();
    const castNew = await startFunnel(db(), {
      botId: A,
      channel: "telegram",
      chatId: "91",
      triggerKind: "broadcast",
      triggerValue: "camp",
      windowOpen: true,
      eventId: "run-2",
    });
    expect(castNew.repeat).toBe(false);
    expect(castNew.delivery?.op === "send" && castNew.delivery.card.text).toContain("Палитра");
  });

  it("комментарий не пуск воронки (6.5): v4 его не сохраняет и старую такую не показывает", async () => {
    await expect(
      saveFunnel(db(), {
        botId: A,
        name: "по комментарию",
        triggerKind: "comment" as never,
        triggerValue: "хочу",
        steps: [{ kind: "card", payload: { text: { ru: "x" } } }],
      }),
    ).rejects.toThrow();
    // Старая строка в базе (база ещё принимает `comment`) в список не попадает.
    await pg.query(
      "insert into v4.funnels (bot_id, name, trigger_kind, trigger_value) values ($1, 'старая', 'comment', 'хочу')",
      [A],
    );
    expect((await listFunnels(db(), A)).map((f) => f.triggerKind)).not.toContain("comment");
    expect(FALLBACK_MIN_AGE_MS).toBe(60_000);
  });

  it("за краем 24 часов Instagram и WhatsApp: дело есть, строки отправки нет", async () => {
    await saveFunnel(db(), {
      botId: A,
      name: "Окно",
      triggerKind: "keyword",
      triggerValue: "окно",
      steps: [{ kind: "card", payload: { productId } }],
    });
    const before = await sends();
    for (const channel of ["instagram", "whatsapp"] as const) {
      const run = await startFunnel(db(), {
        botId: A,
        channel,
        chatId: `late-${channel}`,
        triggerKind: "keyword",
        triggerValue: "окно",
        windowOpen: false,
      });
      expect(run.delivery).toBeNull();
      expect(run.repeat).toBe(false);
      const again = await startFunnel(db(), {
        botId: A,
        channel,
        chatId: `late-${channel}`,
        triggerKind: "keyword",
        triggerValue: "окно",
        windowOpen: false,
      });
      expect(again.delivery).toBeNull();
    }
    expect((await sends()).rows[0]!.n).toBe(before.rows[0]!.n);
    const cases = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.cases where bot_id = $1 and kind = 'seller_request'",
      [A],
    );
    expect(cases.rows[0]!.n).toBe(2);
  });

  it("после человека текст молчит, следующий /start снова показывает каталог", async () => {
    const asked = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "human-1",
      shop,
      memory: emptyMemory(),
      tap: { kind: "button", data: "human" },
    });
    expect(asked.memory.handoff).toBe(true);
    const text = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "human-1",
      shop,
      memory: asked.memory,
      tap: { kind: "text", text: "алло" },
    });
    expect(text.silent).toBe(true);
    expect(text.delivery).toBeNull();
    const again = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "human-1",
      shop,
      memory: text.memory,
      tap: { kind: "start" },
    });
    expect(again.memory.handoff).toBe(false);
    expect(again.silent).toBe(false);
  });

  it("после человека листание каталога отвечает, но слова по-прежнему идут продавцу (8.5)", async () => {
    const asked = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "human-2",
      shop,
      memory: emptyMemory(),
      tap: { kind: "button", data: "human" },
    });
    const browse = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "human-2",
      shop,
      memory: asked.memory,
      tap: { kind: "button", data: "nav:0" },
    });
    expect(browse.silent).toBe(false);
    expect(browse.memory.handoff).toBe(true);
    const text = await shopTurn(db(), {
      botId: A,
      channel: "telegram",
      chatId: "human-2",
      shop,
      memory: browse.memory,
      tap: { kind: "text", text: "так что с заказом?" },
    });
    expect(text.silent).toBe(true);
  });

  it("окно Direct по умолчанию открыто, явное false по-прежнему закрывает", async () => {
    const open = await shopTurn(db(), {
      botId: A,
      channel: "instagram",
      chatId: "ig-open",
      shop,
      memory: emptyMemory(),
      tap: { kind: "text", text: "хочу" },
    });
    expect(open.silent).toBe(false);
    expect(open.delivery?.op === "send" && open.delivery.card.text).toContain("Палитра");
  });

  it("пустой список и подписи шагов на четырёх языках", () => {
    expect(funnelEmpty("ru")).toBe("Воронок нет");
    expect(funnelEmpty("kk")).toBe("Воронка жоқ");
    expect(funnelEmpty("en")).toBe("No funnels");
    expect(funnelEmpty("uz")).toBe("Voronkalar yo'q");
    expect(funnelScreen([], "en")).toEqual({ empty: "No funnels" });
    const labels = ["ru", "kk", "en", "uz"].map((lang) =>
      ["card", "wait", "branch", "case"].map((kind) => funnelStepLabel(kind as "card", lang)),
    );
    expect(labels[0]).toEqual(["Карточка", "Пауза", "Ветка", "Дело"]);
    expect(labels[1]).toEqual(["Карточка", "Кідіріс", "Тармақ", "Іс"]);
    expect(labels[2]).toEqual(["Card", "Pause", "Branch", "Case"]);
    expect(labels[3]).toEqual(["Karta", "Pauza", "Tarmoq", "Ish"]);
  });
});
