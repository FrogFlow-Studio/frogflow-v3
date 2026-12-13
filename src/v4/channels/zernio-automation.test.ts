import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Tenant } from "@/core/tenant/types";
import { pgliteV4, v4Db } from "../test/pg";
import {
  buttonShop,
  legacyPayload,
  runShopHook,
  v4ShopFacts,
  zernioAutomationEvent,
  zernioShopEvent,
  type CardPost,
  type ShopEvent,
} from "./shop-hook";
import { AUTOMATION_MS, emptyMemory, shopTurn, type SecondStep } from "./shop-turn";
import { secondStepOf } from "./zernio-second-step";

/**
 * Решение Якова 06.12: comment-to-DM для магазина v4 шлёт автоматизация Zernio,
 * v4 сам не шлёт. v4 видит исходящее сообщение правила и на «+» покупателя
 * отвечает второй ступенью этого правила (текст и кнопки из меты).
 */
const A = "aaaaaaaa-0000-4000-8000-0000000012a1";
let pg: PGlite;
let product = "";
const shopKind = { vertical: "courses" } as unknown as Pick<Tenant, "vertical">;

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  product = (
    await pg.query<{ id: string }>(
      "insert into v4.products (bot_id, title, kind, base_price_minor) values ($1, 'Гайд', 'file', 500000) returning id",
      [A],
    )
  ).rows[0]!.id;
}, 60_000);
afterAll(async () => pg.close());

function direct(chatId: string, secondStep: SecondStep) {
  const seen: { text: string; data: string[]; urls: string[] }[] = [];
  const send = async (m: CardPost) => {
    seen.push({
      text: m.text,
      data: m.buttons.map((b) => b.data),
      urls: m.buttons.map((b) => b.url ?? ""),
    });
    return { outcome: "sent" as const, messageId: `m${seen.length}` };
  };
  let n = 0;
  const run = async (event: ShopEvent) => {
    const facts = await v4ShopFacts(pgliteV4(pg, { botId: A }), A);
    const shop = buttonShop(shopKind, facts, {
      pickup: true,
      delivery: false,
      zones: [],
      dates: [],
      today: "2026-12-07",
    });
    return runShopHook(pgliteV4(pg, { botId: A }), { botId: A, shop, send, event, secondStep });
  };
  const tap = (t: ShopEvent["tap"]) => {
    n += 1;
    return run({
      eventId: `${chatId}-${n}`,
      channel: "instagram",
      chatId,
      windowOpen: true,
      tap: t,
    });
  };
  return { seen, tap, run };
}

describe("Zernio пишет по комментарию, v4 — вторая ступень на «+»", () => {
  it("исходящее правила Zernio — событие правила, не ответ продавца", () => {
    const payload = {
      id: "evt-1",
      event: "message.sent",
      conversation: { participantId: "ig-buyer-1" },
      message: {
        platform: "instagram",
        direction: "outgoing",
        sentVia: "automation",
        automationId: "auto-77",
        text: "Привет! Ответьте «+»",
      },
    };
    expect(zernioAutomationEvent(payload)).toEqual({
      eventId: "evt-1",
      channel: "instagram",
      chatId: "ig-buyer-1",
      tap: { kind: "automation", automationId: "auto-77" },
    });
    expect(zernioShopEvent(payload)?.tap).toEqual({ kind: "automation", automationId: "auto-77" });
    // Ручной ответ продавца — по-прежнему «продавец», не правило.
    const human = {
      ...payload,
      message: { ...payload.message, sentVia: "human", automationId: null },
    };
    expect(zernioShopEvent(human)?.tap).toEqual({ kind: "seller" });
  });

  it("«+» после сообщения правила — текст и кнопки ступени; второй «+» — уже нет", async () => {
    const asked: string[] = [];
    const c = direct("ig-plus-1", async (id) => {
      asked.push(id);
      return {
        text: "Забирайте гайд 👇",
        buttons: [
          { label: "Купить", data: `v4buy:${product}` },
          { label: "Сайт", data: "", url: "https://example.com" },
        ],
      };
    });
    const quiet = await c.tap({ kind: "automation", automationId: "auto-77" });
    expect(quiet.sent).toBe(false);
    expect(c.seen).toHaveLength(0);
    // Своё исходящее окно не открывает: покупатель ещё не писал.
    const inbound = await pg.query<{ at: string | null }>(
      `select last_inbound_at::text at from v4.buyer_channels
        where bot_id = $1 and external_id = 'ig-plus-1'`,
      [A],
    );
    expect(inbound.rows[0]?.at ?? null).toBeNull();
    await c.tap({ kind: "text", text: "+" });
    expect(asked).toEqual(["auto-77"]);
    expect(c.seen).toHaveLength(1);
    expect(c.seen[0]!.text).toBe("Забирайте гайд 👇");
    expect(c.seen[0]!.data).toContain(`v4buy:${product}`);
    expect(c.seen[0]!.urls).toContain("https://example.com");
    await c.tap({ kind: "text", text: "+" });
    expect(asked).toEqual(["auto-77"]);
    // «Купить» со ступени ведёт в оформление этого товара.
    await c.tap({ kind: "button", data: `v4buy:${product}` });
    expect(c.seen.at(-1)!.text).toContain("Гайд");
  });

  it("«+» без сообщения правила ступень не спрашивает", async () => {
    const asked: string[] = [];
    const c = direct("ig-plus-2", async (id) => {
      asked.push(id);
      return { text: "x", buttons: [] };
    });
    await c.tap({ kind: "text", text: "+" });
    expect(asked).toEqual([]);
  });

  it("сообщение правила старше суток — «+» обычное слово, память правила стёрта", async () => {
    const asked: string[] = [];
    const facts = await v4ShopFacts(pgliteV4(pg, { botId: A }), A);
    const shop = buttonShop(shopKind, facts, {
      pickup: true,
      delivery: false,
      zones: [],
      dates: [],
      today: "2026-12-07",
    });
    const memory = { ...emptyMemory(), automation: { id: "auto-1", at: 0 } };
    const r = await shopTurn(pgliteV4(pg, { botId: A }), {
      botId: A,
      channel: "instagram",
      chatId: "ig-plus-3",
      shop,
      memory,
      tap: { kind: "text", text: "+" },
      now: AUTOMATION_MS + 1,
      secondStep: async (id) => {
        asked.push(id);
        return { text: "x", buttons: [] };
      },
    });
    expect(asked).toEqual([]);
    expect(r.memory.automation).toBeUndefined();
  });
});

describe("мета правила и кнопки v3", () => {
  it("ступень из меты: текст, ссылка, кнопки v3 в путях v4; без двух ступеней — null", () => {
    const id = "11111111-2222-4333-8444-555555555555";
    expect(secondStepOf(undefined)).toBeNull();
    expect(secondStepOf({ twoStepDm: false, secondDmMessage: "x" })).toBeNull();
    const step = secondStepOf({
      twoStepDm: true,
      secondDmButtons: [
        { type: "postback", title: "Купить", payload: `BUY:${id}` },
        { type: "url", title: "Бот", url: "https://t.me/shop_bot" },
        { type: "url", title: "Плохая", url: "javascript:alert(1)" },
        { type: "postback", title: "Каталог", payload: "CATALOG" },
      ],
    });
    expect(step!.text).toContain("нажмите кнопку ниже");
    expect(step!.buttons).toEqual([
      { label: "Купить", data: `v4buy:${id}` },
      { label: "Бот", data: "", url: "https://t.me/shop_bot" },
      { label: "Каталог", data: "cart" },
    ]);
    expect(legacyPayload(`PROD:${id}`)).toBe(`open:${id}`);
    expect(legacyPayload(`product:${id}`)).toBe(`open:${id}`);
    expect(legacyPayload("offer:abc")).toBe("offer:abc");
    // Быстрые вопросы Instagram v3 → кнопки v4.
    expect(legacyPayload("IB:catalog")).toBe("catalog");
    expect(legacyPayload("IB:contact")).toBe("human");
    expect(legacyPayload("IB:orders")).toBe("myorders");
    expect(legacyPayload("IB:pay")).toBe("myorders");
    expect(legacyPayload("IB:other")).toBe("IB:other");
  });
});
