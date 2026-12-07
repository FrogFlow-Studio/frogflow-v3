import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb } from "../../../tests/fake-db";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { enqueueOutbox, processOutbox } from "@/core/outbox/outbox";
import type { ZernioTransport } from "@/channels/zernio/api.server";
import { zernioOutboxSender } from "@/channels/zernio/outbox.server";
import { outboxGaveUp, outboxSender } from "./senders.server";

/**
 * BOVI 07.12 13:54: ответ консультанта упёрся в лимит ключа Zernio (429) и
 * пропал, продавцу пришло «канал не подтвердил, ответ мог и дойти». Теперь
 * ответ ждёт в очереди и уходит через минуту-другую, если он ещё уместен:
 * не прошло 15 минут и покупатель не написал снова.
 */

const notifySeller = vi.hoisted(() => vi.fn(async (_c: unknown, _h: string, _o?: unknown) => 1));
vi.mock("@/channels/telegram/notify", async (orig) => ({
  ...(await orig<typeof import("@/channels/telegram/notify")>()),
  notifyAdminsHtml: notifySeller,
}));

const BOT = "00000000-0000-0000-0000-0000000000bb";
const CONV = "conv-1";
const REPLY = "Подскажите, какой размер комплекта вам нужен, назову точную цену.";

function setup() {
  const db = fakeDb();
  db.tables.zernio_logs = [];
  db.tables.app_settings = [];
  db.tables.consultant_message_runs = [];
  const ctx = {
    tenant: { id: BOT, modules: {}, settings: { default_locale: "ru" } },
    db,
    appUrl: "https://app.test",
  } as unknown as TenantContext;
  const sent: string[] = [];
  const transport = {
    send: vi.fn(async (_c: string, _a: string, text: string) => {
      sent.push(text);
      return { ok: true };
    }),
    tail: vi.fn(async () => []),
    mailReady: () => false,
  } as unknown as ZernioTransport;
  const queue = (since: Date) =>
    enqueueOutbox(
      ctx,
      {
        kind: "consultant_reply",
        target: {
          channel: "zernio",
          conversationId: CONV,
          accountId: "acc",
          platform: "instagram",
        },
        text: REPLY,
        audience: "customer",
        meta: {
          since: since.toISOString(),
          question: "Нет. Сколько стоит комплект?",
          who: "goat",
          username: "goat.7301277",
        },
      },
      { error: "Сервис отправки сообщений перегружен", retryAfterSec: 40 },
    );
  const run = (at: Date) =>
    processOutbox(ctx, outboxSender(zernioOutboxSender(transport)), at, outboxGaveUp);
  return { db, ctx, sent, queue, run };
}

beforeEach(() => notifySeller.mockClear());

describe("ответ консультанта после лимита Zernio — из очереди", () => {
  it("через минуту уходит покупателю, продавца не дёргаем", async () => {
    const t = setup();
    const now = new Date();
    expect(await t.queue(now)).toBeTruthy();
    const r = await t.run(new Date(now.getTime() + 2 * 60_000));
    expect(r).toMatchObject({ sent: 1, dead: 0 });
    expect(t.sent).toEqual([REPLY]);
    expect(notifySeller).not.toHaveBeenCalled();
  });

  it("покупатель уже написал снова — старый ответ не шлём, продавцу карточка «ждал в очереди»", async () => {
    const t = setup();
    const now = new Date();
    await t.queue(now);
    t.db.tables.consultant_message_runs!.push({
      id: "r2",
      bot_id: BOT,
      conversation_id: CONV,
      received_at: new Date(now.getTime() + 30_000).toISOString(),
    });
    const r = await t.run(new Date(now.getTime() + 2 * 60_000));
    expect(r).toMatchObject({ sent: 0, dead: 1 });
    expect(t.sent).toEqual([]);
    expect(notifySeller).toHaveBeenCalledOnce();
    const html = String(notifySeller.mock.calls[0]![1]);
    expect(html).toContain("ждал в очереди");
    expect(html).toContain("Сколько стоит комплект?");
    expect(html).not.toContain("мог и дойти");
  });

  it("прошло больше 15 минут — не шлём, продавцу карточка", async () => {
    const t = setup();
    const now = new Date();
    // Ответ «родился» 16 минут назад (очередь сверяет с настоящими часами).
    await t.queue(new Date(now.getTime() - 16 * 60_000));
    const r = await t.run(new Date(now.getTime() + 2 * 60_000));
    expect(r).toMatchObject({ sent: 0, dead: 1 });
    expect(t.sent).toEqual([]);
    expect(notifySeller).toHaveBeenCalledOnce();
  });
});
