import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb } from "../../../../tests/fake-db";
import type { TenantContext } from "@/core/tenant/resolve.server";
import type { Customer } from "@/core/customers/customers";
import { processOutbox } from "@/core/outbox/outbox";
import type { ZernioTransport } from "../api.server";
import { zernioOutboxSender } from "../outbox.server";
import { RATE_LIMIT_RETRY } from "../rate-limit-retry";
import { reply, type Shop } from "./context.server";

/**
 * 07.12 AATeach: заказы #4296, #4297, #4300, #4302 — карточка оплаты упёрлась
 * в лимит ключа Zernio (429, резервный крон выбирал минуту), бот сдавался и
 * писал продавцу «Instagram ограничил отправку, напишите покупателю сами».
 * Теперь: короткий Retry-After — повтор через секунды; длинный — очередь
 * исходящих, крон шлёт ту же карточку с кнопками сам.
 */

const notifySeller = vi.hoisted(() => vi.fn(async (_c: unknown, _h: string, _o?: unknown) => 1));
vi.mock("@/channels/telegram/notify", async (orig) => ({
  ...(await orig<typeof import("@/channels/telegram/notify")>()),
  notifyAdminsHtml: notifySeller,
}));

const BOT = "00000000-0000-0000-0000-0000000000aa";
const limited = (retryAfterSec: number) => ({
  ok: false as const,
  error: "Сервис отправки сообщений перегружен (лимит запросов в минуту)",
  failure: { status: 429, retryAfterSec },
});

type Call = { text: string; buttons?: unknown[]; scope?: string };

function setup(answers: Array<{ ok: boolean; error?: string; failure?: unknown }>) {
  const db = fakeDb();
  db.tables.bot_users = [{ id: "u1", bot_id: BOT, user_key: "ig_1", state: { locale: "ru" } }];
  db.tables.zernio_logs = [];
  db.tables.app_settings = [];
  const ctx = {
    tenant: { id: BOT, modules: {}, settings: { default_locale: "ru" } },
    db,
    appUrl: "https://app.test",
  } as unknown as TenantContext;
  const calls: Call[] = [];
  const queue = [...answers];
  const transport: ZernioTransport = {
    send: vi.fn(
      async (
        _c: string,
        _a: string,
        text: string,
        o: { buttons?: unknown[]; idempotencyScope?: string } = {},
      ) => {
        calls.push({ text, buttons: o.buttons, scope: o.idempotencyScope });
        return (queue.shift() ?? { ok: true }) as never;
      },
    ),
    tail: vi.fn(async () => []),
    mailReady: () => false,
  } as unknown as ZernioTransport;
  const customer = {
    userKey: "ig_1",
    platform: "instagram",
    telegramId: -1,
    username: "anuta",
    firstName: "Анна",
    state: { locale: "ru" },
    zernioConversationId: "conv-1",
    zernioAccountId: "acc-1",
  } as unknown as Customer;
  const s = {
    inboundAt: null,
    ctx,
    customer,
    transport,
    conversationId: "conv-1",
    accountId: "acc-1",
    platform: "instagram",
    locale: "ru",
  } as unknown as Shop;
  const outbox = () =>
    db.tables.zernio_logs!.filter((r) => String(r.event_id).startsWith("outbox:"));
  const events = (kind: string) =>
    db.tables.zernio_logs!.filter((r) => r.event_type === `order.${kind}`);
  return { s, ctx, calls, transport, outbox, events };
}

const card = "Заказ №4296\nК оплате: 800 ₸\nВыберите способ оплаты";
const buttons = [{ type: "postback" as const, title: "Картой РФ", payload: "PAY:pdm" }];
const queueOnLimit = { orderId: 7343, meta: { no: 4296, total: "800 ₸" } };

describe("карточка оплаты при лимите Zernio", () => {
  beforeEach(() => {
    RATE_LIMIT_RETRY.sleep = async () => {};
    notifySeller.mockClear();
  });

  it("короткий Retry-After — ждём и шлём ещё раз своим ключом, карточка у покупателя", async () => {
    const t = setup([limited(7), { ok: true }]);
    const sent = await reply(t.s, card, { force: true, buttons, queueOnLimit });
    expect(sent).toBe(true);
    expect(t.calls).toHaveLength(2);
    expect(t.calls[1]!.buttons).toEqual(buttons);
    expect(t.calls[1]!.scope).toMatch(/:429$/);
    expect(t.outbox()).toHaveLength(0);
  });

  it("лимит держится — карточка встаёт в очередь, крон отправляет её с кнопками, продавца не дёргаем", async () => {
    // Повтор через 7 с тоже упёрся в лимит.
    const t = setup([limited(7), limited(40)]);
    const sent = await reply(t.s, card, { force: true, buttons, queueOnLimit });
    expect(sent).toBe(true);
    expect(t.calls).toHaveLength(2);
    expect(t.s.sendQueued).toBe(true);
    expect(t.outbox()).toHaveLength(1);
    expect(t.outbox()[0]).toMatchObject({ event_type: "outbox.pay_card", status: "queued" });
    expect(t.events("pay_card_queued")).toHaveLength(1);

    // Через минуту крон очереди: тот же транспорт, лимит прошёл — уходит та же карточка с кнопками.
    const later = new Date(Date.now() + 2 * 60_000);
    const r = await processOutbox(t.ctx, zernioOutboxSender(t.transport), later);
    expect(r).toMatchObject({ sent: 1, dead: 0 });
    const last = t.calls.at(-1)!;
    expect(last.text).toBe(card);
    expect(last.buttons).toEqual(buttons);
    expect(t.outbox()[0]).toMatchObject({ status: "processed" });
    expect(notifySeller).not.toHaveBeenCalled();
  });

  it("из очереди так и не ушло — продавцу «напишите сами», один раз", async () => {
    // Долгий Retry-After — сразу в очередь, без ожидания в обработчике.
    const t = setup([limited(40)]);
    await reply(t.s, card, { force: true, buttons, queueOnLimit });
    const { payCardGaveUp } = await import("@/app/outbox/senders.server");
    // Окно Instagram закрыто: повтор не поможет — очередь сдаётся.
    const closed = {
      ok: false,
      error: "окно закрыто",
      failure: { status: 400, platformCode: 10, platformSubcode: 2018278 },
    };
    (t.transport.send as ReturnType<typeof vi.fn>).mockResolvedValue(closed);
    const later = new Date(Date.now() + 2 * 60_000);
    const r = await processOutbox(t.ctx, zernioOutboxSender(t.transport), later, payCardGaveUp);
    expect(r).toMatchObject({ dead: 1 });
    expect(notifySeller).toHaveBeenCalledOnce();
    expect(String(notifySeller.mock.calls[0]![1])).toContain("№4296");
    expect(t.events("pay_card_failed")).toHaveLength(1);
  });

  it("сообщение не к заказу — в очередь не ставим, как раньше", async () => {
    const t = setup([limited(40)]);
    const sent = await reply(t.s, "Каталог", { force: true });
    expect(sent).toBe(false);
    expect(t.outbox()).toHaveLength(0);
  });
});
