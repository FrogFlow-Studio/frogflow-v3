import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { placeOrder, saveProduct, touchBuyer } from "./platform";
import { pgliteV4, v4Db } from "../test/pg";
import { crmHookOf, crmLog, outcomeOf, retryCrm, setCrmHook } from "./crm";
import { sendCrmEvents, type CrmTools } from "../jobs/crm-send";

/**
 * Вебхук событий заказов (128, этап 9.8), как в v3: событие заказа встаёт в очередь
 * только при заданном адресе и выбранном событии; отправка с подписью; 2xx — доставлено
 * и тело стёрто; 4xx и «не ушло» — повтор с паузой; таймаут и 5xx — «неизвестно»,
 * ручной повтор с тем же event_id; два крона не шлют одно событие дважды.
 */
const A = "a8a8a8a8-0000-4000-8000-00000000a128";
let pg: PGlite;
const db = () => pgliteV4(pg, { botId: A });
const svc = () => pgliteV4(pg);
let product = "";
let n = 0;

async function order() {
  const buyerId = await touchBuyer(db(), {
    botId: A,
    channel: "telegram",
    externalId: `c-${++n}`,
    country: "KZ",
  });
  const o = await placeOrder(db(), {
    botId: A,
    buyerId,
    country: "KZ",
    productIds: [product],
    by: "bot",
  });
  if (!o.ok) throw new Error(o.code);
  return o.value;
}

type Call = { url: string; headers: Record<string, string>; body: string };
function tools(answer: () => Awaited<ReturnType<CrmTools["post"]>>) {
  const calls: Call[] = [];
  const t: CrmTools = {
    post: async (url, headers, body) => {
      calls.push({ url, headers, body });
      return answer();
    },
    sign: (body, secret) => `sha256=${secret}:${body.length}`,
    safeUrl: (u) => u.startsWith("https://") && !u.includes("localhost"),
  };
  return { t, calls };
}

const statuses = async () =>
  (
    await pg.query<{ event: string; status: string; body: unknown; attempts: number }>(
      "select event, status, body, attempts from v4.crm_deliveries where bot_id = $1 and event <> 'ping' order by created_at, id",
      [A],
    )
  ).rows;

beforeAll(async () => {
  pg = await v4Db();
  await pg.query("insert into v4.shops (bot_id, base_currency) values ($1, 'KZT')", [A]);
  const p = await saveProduct(db(), { botId: A, title: "Курс", kind: "file", priceMinor: 500_000 });
  if (!p.ok) throw new Error(p.code);
  product = p.value;
}, 60_000);
afterAll(async () => pg.close());

describe("вебхук CRM", () => {
  it("без адреса очереди нет; адрес и события сохраняются, секрет наружу не отдаётся", async () => {
    await order();
    expect(await statuses()).toEqual([]);
    expect((await crmHookOf(db(), A)).url).toBe("");
    const saved = await setCrmHook(db(), A, {
      url: "https://example.com/hook",
      secret: "s3",
      events: ["placed", "payment", "nonsense"],
    });
    expect(saved).toEqual({
      ok: true,
      hook: { url: "https://example.com/hook", hasSecret: true, events: ["payment", "placed"] },
    });
    // null — секрет прежний.
    const again = await setCrmHook(db(), A, {
      url: "https://example.com/hook",
      secret: null,
      events: ["placed"],
    });
    expect(again.ok && again.hook.hasSecret).toBe(true);
    expect(await setCrmHook(db(), A, { url: "http://x", secret: null, events: [] })).toEqual({
      ok: false,
      code: "crm_url",
    });
  });

  it("событие в очереди; отправка с подписью; доставлено — тело стёрто; второй проход не шлёт", async () => {
    const o = await order();
    const q = await statuses();
    expect(q.map((r) => [r.event, r.status])).toEqual([["placed", "queued"]]);
    const body = q[0]!.body as { event: string; order: { number: number; total: number } };
    expect(body.event).toBe("order.placed");
    expect(body.order.number).toBe(Number(o.no));
    expect(body.order.total).toBe(5000);

    const { t, calls } = tools(() => ({ ok: true, status: 302 }));
    const [a, b] = await Promise.all([
      sendCrmEvents(svc(), A, t, { deadline: Infinity }),
      sendCrmEvents(svc(), A, t, { deadline: Infinity }),
    ]);
    expect(a.sent + b.sent).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.headers["x-frogflow-signature"]).toBe(`sha256=s3:${calls[0]!.body.length}`);
    expect(calls[0]!.headers["x-frogflow-event"]).toBe("order.placed");
    expect((await statuses())[0]).toMatchObject({ status: "ok", body: null });
    expect((await crmLog(db(), A)).rows[0]).toMatchObject({
      event: "placed",
      status: "ok",
      httpStatus: 302,
      canRetry: false,
    });
  });

  it("4xx — повтор позже; таймаут — «неизвестно», ручной повтор с тем же event_id", async () => {
    await pg.query("delete from v4.crm_deliveries where bot_id = $1", [A]);
    await order();
    const four = tools(() => ({ ok: true, status: 404 }));
    await sendCrmEvents(svc(), A, four.t, { deadline: Infinity });
    expect((await statuses())[0]).toMatchObject({ status: "retry", attempts: 1 });
    // Пауза ещё не прошла — второй проход не шлёт.
    await sendCrmEvents(svc(), A, four.t, { deadline: Infinity });
    expect(four.calls).toHaveLength(1);

    await pg.query(
      "update v4.crm_deliveries set next_at = now() - interval '1 minute' where bot_id = $1",
      [A],
    );
    const slow = tools(() => ({ ok: false, error: "timeout", timedOut: true }));
    await sendCrmEvents(svc(), A, slow.t, { deadline: Infinity });
    expect((await statuses())[0]).toMatchObject({ status: "unknown" });
    // Сам не повторяется.
    await sendCrmEvents(svc(), A, slow.t, { deadline: Infinity });
    expect(slow.calls).toHaveLength(1);

    const row = (await crmLog(db(), A)).rows[0]!;
    expect(row.canRetry).toBe(true);
    expect(await retryCrm(db(), A, row.id)).toBe(true);
    expect(await retryCrm(db(), A, row.id)).toBe(false);
    const ok = tools(() => ({ ok: true, status: 200 }));
    await sendCrmEvents(svc(), A, ok.t, { deadline: Infinity });
    const id1 = (JSON.parse(four.calls[0]!.body) as { event_id: string }).event_id;
    const id2 = (JSON.parse(ok.calls[0]!.body) as { event_id: string }).event_id;
    expect(id2).toBe(id1);
    expect((await statuses())[0]).toMatchObject({ status: "ok" });
  });

  it("запрещённый адрес — «не доставлено» без отправки; срок прохода — новое не берём", async () => {
    await pg.query("delete from v4.crm_deliveries where bot_id = $1", [A]);
    await pg.query("update v4.crm_hooks set url = 'https://localhost/x' where bot_id = $1", [A]);
    await order();
    const x = tools(() => ({ ok: true, status: 200 }));
    await sendCrmEvents(svc(), A, x.t, { deadline: Date.now() + 1000 });
    expect((await statuses())[0]).toMatchObject({ status: "queued" });
    await sendCrmEvents(svc(), A, x.t, { deadline: Infinity });
    expect(x.calls).toHaveLength(0);
    expect((await statuses())[0]).toMatchObject({ status: "dead" });
  });

  it("итог ответа как в v3", () => {
    expect(outcomeOf({ ok: true, status: 201 })).toEqual({ outcome: "ok", status: 201 });
    expect(outcomeOf({ ok: true, status: 500 })).toEqual({ outcome: "http", status: 500 });
    expect(outcomeOf({ ok: false, error: "x", notSent: true })).toEqual({
      outcome: "notSent",
      status: null,
    });
    expect(outcomeOf({ ok: false, error: "x" })).toEqual({ outcome: "network", status: null });
  });
});
