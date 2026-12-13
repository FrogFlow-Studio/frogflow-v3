import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runV4Broadcast } from "@/app/admin/v4-funnels.server";
import { noteV4Case } from "@/app/admin/v4-today.server";
import { loadV4Queue } from "@/app/operator/v4-attention.server";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { openCase } from "../core/cases/cases";
import { touchBuyer } from "../core/platform";
import { pgliteV4, v4Db } from "../test/pg";
import type { CheckoutShop } from "./checkout-card";
import { saveFunnel } from "./funnel";
import { runDueWaits, type WaitPost } from "./funnel-wait";
import { laneOf } from "@/core/tenant/directory";
import { runShopHook } from "./shop-hook";

/**
 * Вторник 8 декабря. Пуск из вебхука, пауза в кроне, рассылка по номеру
 * запуска, дело одной строкой, очередь на экране лидов. Комментарий и
 * магазин v2 этот путь не берут.
 */

const A = "a8a8a8a8-0000-4000-8000-000000000081";
const B = "b8b8b8b8-0000-4000-8000-000000000082";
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
  minDate: "2026-12-08",
};

let pg: PGlite;
let firstId = "";
let nextId = "";
const db = () => pgliteV4(pg, { botId: A });
const svc = () => pgliteV4(pg);
const ctx = { tenant: { id: A } } as unknown as TenantContext;

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT'), ($2, 'KZT')", [
    A,
    B,
  ]);
  const ids = (
    await pg.query<{ id: string }>(
      `insert into v4.products (bot_id, title, kind, base_price_minor)
       values ($1, 'Палитра', 'file', 5000), ($1, 'Второй', 'file', 7000)
       returning id`,
      [A],
    )
  ).rows;
  firstId = ids[0]!.id;
  nextId = ids[1]!.id;
}, 60_000);
afterAll(async () => pg.close());

function poster() {
  const calls: { text: string; buttons: string[] }[] = [];
  const send = async (message: { text: string; buttons: { label: string }[] }) => {
    calls.push({ text: message.text, buttons: message.buttons.map((b) => b.label) });
    return { outcome: "sent" as const, messageId: `m${calls.length}` };
  };
  return { calls, send };
}

async function sends(): Promise<number> {
  const r = await pg.query<{ n: number }>(
    "select count(*)::int n from v4.funnel_sends where bot_id = $1",
    [A],
  );
  return r.rows[0]!.n;
}

async function cases(kind: string): Promise<number> {
  const r = await pg.query<{ n: number }>(
    "select count(*)::int n from v4.cases where bot_id = $1 and kind = $2",
    [A, kind],
  );
  return r.rows[0]!.n;
}

describe("вторник: пуск из вебхука", () => {
  it("v2 и комментарий сюда не входят", () => {
    expect(laneOf("v2") === "v4").toBe(false);
    expect(laneOf("v4") === "v4").toBe(true);
  });

  it("/start шлёт одну карточку, тот же номер молчит, новый шлёт снова", async () => {
    await saveFunnel(db(), {
      botId: A,
      name: "Старт",
      triggerKind: "start",
      steps: [
        { kind: "card", payload: { productId: firstId } },
        { kind: "wait", payload: { hours: 0 } },
        { kind: "card", payload: { productId: nextId } },
      ],
    });
    const one = poster();
    const first = await runShopHook(db(), {
      botId: A,
      shop,
      send: one.send,
      event: { eventId: "u1", channel: "telegram", chatId: "77", tap: { kind: "start" } },
    });
    expect(first.sent).toBe(true);
    expect(one.calls[0]?.text).toContain("Палитра");
    expect(await sends()).toBe(1);
    const jobs = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.jobs where kind = 'funnel_wait' and bot_id = $1 and status = 'queued'",
      [A],
    );
    expect(jobs.rows[0]!.n).toBe(1);
    const again = poster();
    const dup = await runShopHook(db(), {
      botId: A,
      shop,
      send: again.send,
      event: { eventId: "u1", channel: "telegram", chatId: "77", tap: { kind: "start" } },
    });
    expect(dup.duplicate).toBe(true);
    expect(again.calls).toEqual([]);
    expect(await sends()).toBe(1);
    const next = poster();
    await runShopHook(db(), {
      botId: A,
      shop,
      send: next.send,
      event: { eventId: "u2", channel: "telegram", chatId: "77", tap: { kind: "start" } },
    });
    expect(next.calls[0]?.text).toContain("Палитра");
    expect(await sends()).toBe(2);
  });

  it("пауза уходит одним разом и чужой магазин не берётся", async () => {
    await svc().call("enqueue_job", {
      p_kind: "funnel_wait",
      p_dedupe_key: "w:other:keep",
      p_bot_id: B,
      p_payload: {
        funnelId: firstId,
        chatId: "1",
        channel: "telegram",
        productId: nextId,
        eventId: "x",
      },
      p_run_at: new Date(Date.now() - 1000).toISOString(),
    });
    const before = await sends();
    const got: { chatId: string; text: string }[] = [];
    const post: WaitPost = async ({ chatId, card }) => {
      got.push({ chatId, text: card.text });
      return "sent";
    };
    expect(await runDueWaits(svc(), [], new Date(), post)).toEqual({
      sent: 0,
      unknown: 0,
      failed: 0,
      window: 0,
    });
    const still = await pg.query<{ n: number }>(
      "select count(*)::int n from v4.jobs where bot_id = $1 and status = 'queued'",
      [B],
    );
    expect(still.rows[0]!.n).toBe(1);
    const due = await runDueWaits(svc(), [A], new Date(Date.now() + 60_000), post);
    expect(due.sent).toBeGreaterThan(0);
    // Карточку после паузы получил покупатель, а не только строка в базе.
    expect(got.some((m) => m.chatId === "77" && m.text.includes("Второй"))).toBe(true);
    expect(got).toHaveLength(due.sent);
    expect(await sends()).toBeGreaterThan(before);
    const second = await runDueWaits(svc(), [A], new Date(Date.now() + 60_000), post);
    expect(second.sent).toBe(0);
    expect(got).toHaveLength(due.sent);
    const foreign = await pg.query<{ status: string }>(
      "select status from v4.jobs where bot_id = $1 and dedupe_key = 'w:other:keep'",
      [B],
    );
    expect(foreign.rows[0]!.status).toBe("queued");
    await expect(
      db().call("claim_funnel_waits", { p_bot_ids: [A], p_now: new Date().toISOString() }),
    ).rejects.toThrow(/permission denied/);
  });

  it("паузы берутся пачкой: кончился бюджет — остальные в очереди; истёкшая аренда не повторяется (054)", async () => {
    const at = new Date(Date.now() + 120_000);
    for (const k of ["b1", "b2", "b3"]) {
      await svc().call("enqueue_job", {
        p_kind: "funnel_wait",
        p_dedupe_key: `w:budget:${k}`,
        p_bot_id: A,
        p_payload: { channel: "telegram" },
        p_run_at: new Date(Date.now() - 1000).toISOString(),
      });
    }
    const status = async (k: string) =>
      (
        await pg.query<{ status: string; attempts: number }>(
          "select status, attempts from v4.jobs where dedupe_key = $1",
          [`w:budget:${k}`],
        )
      ).rows[0]!;
    const ticks = [0, 0, 5_000];
    const post: WaitPost = async () => "sent";
    await runDueWaits(svc(), [A], at, post, {
      budgetMs: 1_000,
      clock: () => ticks.shift() ?? 5_000,
    });
    expect(await status("b1")).toEqual({ status: "done", attempts: 1 });
    expect(await status("b2")).toEqual({ status: "queued", attempts: 0 });
    expect(await status("b3")).toEqual({ status: "queued", attempts: 0 });

    // Проход упал посреди отправки: аренда истекла — «failed», второй раз не берём.
    const taken = await svc().call("claim_funnel_waits", {
      p_bot_ids: [A],
      p_now: at.toISOString(),
      p_limit: 1,
    });
    expect(taken).toHaveLength(1);
    expect(await status("b2")).toEqual({ status: "running", attempts: 1 });
    const later = new Date(at.getTime() + 3 * 60_000);
    await runDueWaits(svc(), [A], later, post);
    expect((await status("b2")).status).toBe("failed");
    expect((await status("b3")).status).toBe("done");
    await expect(db().call("finish_funnel_wait", { p_id: 1 })).rejects.toThrow(/permission denied/);
  });

  it("слово на языке покупателя, кнопка f: пускает, pay: идёт в оформление", async () => {
    await touchBuyer(db(), { botId: A, channel: "telegram", externalId: "88", language: "kk" });
    await saveFunnel(db(), {
      botId: A,
      name: "Слово",
      triggerKind: "keyword",
      triggerValue: "хочу",
      steps: [{ kind: "card", payload: { productId: firstId } }],
    });
    const word = poster();
    await runShopHook(db(), {
      botId: A,
      shop,
      send: word.send,
      event: {
        eventId: "w1",
        channel: "telegram",
        chatId: "88",
        tap: { kind: "text", text: "Хочу" },
      },
    });
    expect(word.calls[0]?.buttons).toContain("Сатып алу");
    await saveFunnel(db(), {
      botId: A,
      name: "Кнопка",
      triggerKind: "button",
      triggerValue: "f:go",
      steps: [{ kind: "card", payload: { productId: firstId } }],
    });
    const button = poster();
    await runShopHook(db(), {
      botId: A,
      shop,
      send: button.send,
      event: {
        eventId: "b1",
        channel: "telegram",
        chatId: "89",
        tap: { kind: "button", data: "f:go" },
      },
    });
    expect(button.calls[0]?.text).toContain("Палитра");
    const pay = poster();
    await runShopHook(db(), {
      botId: A,
      shop,
      send: pay.send,
      event: {
        eventId: "p1",
        channel: "telegram",
        chatId: "89",
        tap: { kind: "button", data: "pay:transfer" },
      },
    });
    expect(pay.calls[0]?.text).toContain("Язык");
    expect(pay.calls[0]?.text).not.toContain("Палитра");
  });

  it("сторис шлёт карточку, закрытое окно открывает дело и не пишет отправку", async () => {
    await saveFunnel(db(), {
      botId: A,
      name: "Сторис",
      triggerKind: "story",
      triggerValue: firstId,
      steps: [{ kind: "card", payload: { productId: firstId } }],
    });
    const story = poster();
    await runShopHook(db(), {
      botId: A,
      shop,
      send: story.send,
      event: {
        eventId: "s1",
        channel: "instagram",
        chatId: "ig1",
        windowOpen: true,
        tap: { kind: "story", productId: firstId },
      },
    });
    expect(story.calls[0]?.text).toContain("Палитра");
    const before = await sends();
    const closed = poster();
    await runShopHook(db(), {
      botId: A,
      shop,
      send: closed.send,
      event: {
        eventId: "c1",
        channel: "instagram",
        chatId: "ig-closed",
        windowOpen: false,
        tap: { kind: "text", text: "хочу" },
      },
    });
    expect(closed.calls).toEqual([]);
    expect(await sends()).toBe(before);
    expect(await cases("seller_request")).toBeGreaterThan(0);
  });

  it("рассылка с тем же номером запуска молчит, новый номер шлёт", async () => {
    const saved = await saveFunnel(db(), {
      botId: A,
      name: "Рассылка",
      triggerKind: "broadcast",
      triggerValue: "camp",
      steps: [{ kind: "card", payload: { productId: firstId } }],
    });
    await touchBuyer(db(), { botId: A, channel: "telegram", externalId: "91" });
    const got: string[] = [];
    const post = async (m: { chatId: string }) => {
      got.push(m.chatId);
      return "sent" as const;
    };
    const live = { ...ctx, tenant: { id: A, settings: { served_by: "v4" } } } as TenantContext;
    const first = await runV4Broadcast(
      live,
      { funnelId: saved.id, runId: "run-1" },
      { db: db(), post },
    );
    expect(first).toMatchObject({ ok: true, failed: 0, repeat: 0, more: false });
    expect(got).toContain("91");
    const once = got.length;
    const again = await runV4Broadcast(
      live,
      { funnelId: saved.id, runId: "run-1" },
      { db: db(), post },
    );
    expect(again).toMatchObject({ ok: true, sent: 0, repeat: once });
    expect(got).toHaveLength(once);
    const next = await runV4Broadcast(
      live,
      { funnelId: saved.id, runId: "run-2" },
      { db: db(), post },
    );
    expect(next).toMatchObject({ ok: true, sent: once, repeat: 0 });
    expect(got).toHaveLength(once * 2);
  });

  it("одна строка с панели и из телеграма — одно дело, очередь делит виды", async () => {
    const panel = await noteV4Case(ctx, { line: "перезвонить", by: "panel:karim" }, db());
    const telegram = await noteV4Case(ctx, { line: "перезвонить", by: "telegram:karim" }, db());
    expect(panel.ok && telegram.ok && panel.value === telegram.value).toBe(true);
    expect(await cases("seller_request")).toBeGreaterThan(0);
    await openCase(svc(), { botId: A, kind: "channel_down", dedupeKey: "down-1", by: "test" });
    const queue = await loadV4Queue(svc());
    expect(queue.state).toBe("ready");
    if (queue.state !== "ready") return;
    expect(queue.leads).toEqual([]);
    expect(queue.stuck.map((c) => c.kind)).toEqual(
      expect.arrayContaining(["seller_request", "channel_down"]),
    );
    expect(queue.stuck.every((c) => c.id && c.botId && c.title)).toBe(true);
  });
});
