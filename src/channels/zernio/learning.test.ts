import { describe, expect, it, vi } from "vitest";
import { fakeDb } from "../../../tests/fake-db";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { settingsFromJson } from "@/core/tenant/directory";
import { learningNotice, learningWeek, dialogLines } from "@/core/consultant/pricelist/learning";
import { parseExampleBank } from "@/core/consultant/pricelist/examples";
import { learnFromManagers } from "./learning.server";
import type { ZernioTransport } from "./api.server";

/**
 * Цикл обучения (этап 6 переделки консультанта): раз в неделю ответы
 * менеджеров из переданных ему разговоров — в банк примеров неодобренными.
 */
const monday = new Date("2026-12-21T06:00:00Z"); // понедельник, 11:00 по Алматы (UTC+5)
const ago = (h: number) => new Date(monday.getTime() - h * 3600_000).toISOString();

function ctxOf(learning: string | null = "on") {
  const db = fakeDb({ unique: { app_settings: [["bot_id", "key"]] } });
  db.tables.app_settings = [
    ...(learning ? [{ bot_id: "b1", key: "consultant_learning", value: learning }] : []),
    {
      bot_id: "b1",
      key: "consultant_tasks_json",
      value: JSON.stringify([
        { id: "t1", at: ago(30), userKey: "ig_1", reason: "purchase", text: "", done: true },
        { id: "t2", at: ago(24 * 10), userKey: "ig_2", reason: "human", text: "", done: true },
      ]),
    },
  ];
  db.tables.bot_users = [
    {
      bot_id: "b1",
      user_key: "ig_1",
      platform: "instagram",
      telegram_id: -1,
      zernio_conversation_id: "conv1",
      zernio_account_id: "acc1",
      updated_at: ago(30),
      state: { consultant: { recent: [{ role: "assistant", text: "Передала менеджеру." }] } },
    },
    {
      bot_id: "b1",
      user_key: "ig_2",
      platform: "instagram",
      telegram_id: -2,
      zernio_conversation_id: "conv2",
      zernio_account_id: "acc1",
      updated_at: ago(240),
      state: {},
    },
  ];
  const ctx = {
    tenant: {
      id: `b1-${Math.random()}`,
      settings: settingsFromJson({ consultant_pricelist: { enabled: true } }),
      modules: {},
    },
    db,
    timezone: "Asia/Almaty",
  } as unknown as TenantContext;
  return { ctx, db };
}

type Tail = Awaited<ReturnType<ZernioTransport["tail"]>>;
const tail = [
  { direction: "incoming", message: "Хочу заказать полотенце", createdAt: ago(31) },
  { direction: "outgoing", message: "Передала менеджеру.", sentVia: "api", createdAt: ago(30) },
  { direction: "incoming", message: "Куда платить?", createdAt: ago(29) },
  {
    direction: "outgoing",
    message: "Айгерим, на Kaspi по номеру в профиле",
    sentVia: "human",
    createdAt: ago(28),
  },
] as Tail;
const transport = () => {
  const send = vi.fn();
  const t = { send, tail: vi.fn(async () => tail) } as unknown as ZernioTransport;
  return { t, send };
};

describe("learnFromManagers", () => {
  it("понедельник: ответ менеджера — в банк неодобренным, продавцу одно сообщение, покупателям ничего", async () => {
    const { ctx, db } = ctxOf();
    const { t, send } = transport();
    const notify = vi.fn(async () => 1);
    const r = await learnFromManagers(ctx, monday, t, notify);
    expect(r).toMatchObject({ ran: true, dialogs: 1, added: 1, notified: true });
    expect(send).not.toHaveBeenCalled();
    // Разговор старше недели не смотрим.
    expect((t.tail as ReturnType<typeof vi.fn>).mock.calls).toEqual([["acc1", "conv1"]]);
    const bank = parseExampleBank(
      db.tables.app_settings!.find((x) => x.key === "consultant_examples_json")!.value as string,
    );
    expect(bank).toEqual([
      expect.objectContaining({
        q: "Куда платить?",
        a: "на Kaspi по номеру в профиле",
        approved: false,
      }),
    ]);
    expect(notify).toHaveBeenCalledTimes(1);
    expect((notify.mock.calls[0] as unknown[])[1]).toContain(
      "новых ответов менеджеров за неделю: 1",
    );
  });

  it("второй крон той же недели не повторяет разбор", async () => {
    const { ctx } = ctxOf();
    const { t } = transport();
    const notify = vi.fn(async () => 1);
    await learnFromManagers(ctx, monday, t, notify);
    expect(await learnFromManagers(ctx, monday, t, notify)).toMatchObject({
      ran: false,
      reason: "already",
    });
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("выключено или не понедельник — ничего не читаем", async () => {
    const { t } = transport();
    expect(await learnFromManagers(ctxOf(null).ctx, monday, t)).toMatchObject({ reason: "off" });
    const tuesday = new Date(monday.getTime() + 86_400_000);
    expect(await learnFromManagers(ctxOf().ctx, tuesday, t)).toMatchObject({ reason: "not_due" });
    expect(t.tail).not.toHaveBeenCalled();
  });

  it("переписка не прочиталась — разговор пропущен, банк не тронут", async () => {
    const { ctx, db } = ctxOf();
    const t = {
      send: vi.fn(),
      tail: vi.fn(async () => {
        throw new Error("timeout");
      }),
    } as unknown as ZernioTransport;
    expect(
      await learnFromManagers(
        ctx,
        monday,
        t,
        vi.fn(async () => 1),
      ),
    ).toMatchObject({
      ran: true,
      unread: 1,
      added: 0,
    });
    expect(db.tables.app_settings!.some((x) => x.key === "consultant_examples_json")).toBe(false);
  });
});

describe("learningWeek, dialogLines, learningNotice", () => {
  it("неделя по поясу магазина и запуск с 10:00 понедельника", () => {
    expect(learningWeek(monday, "Asia/Almaty")).toMatchObject({ week: "2026-W52", due: true });
    expect(learningWeek(new Date("2026-12-21T03:00:00Z"), "Asia/Almaty").due).toBe(false);
    expect(learningWeek(new Date("2027-01-04T06:00:00Z"), "Asia/Almaty").week).toBe("2027-W01");
  });
  it("сообщения переписки → покупатель, менеджер, бот, сценарий", () => {
    expect(
      dialogLines(3, [
        { incoming: true, person: false, scenario: false, text: "a", at: null },
        { incoming: false, person: true, scenario: false, text: "b", at: null },
        { incoming: false, person: false, scenario: true, text: "c", at: null },
        { incoming: false, person: false, scenario: false, text: "d", at: null },
      ]).map((l) => l.who),
    ).toEqual(["customer", "manager", "scenario", "bot"]);
  });
  it("сообщение продавцу на четырёх языках", () => {
    for (const l of ["ru", "kk", "en", "uz"] as const) expect(learningNotice(l, 5)).toContain("5");
  });
});
