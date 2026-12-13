import { describe, expect, it } from "vitest";
import {
  localDayHour,
  morningRows,
  morningText,
  pulseUnread,
  suspendedCount,
  V4_UNREAD_LINE,
  v4MorningLines,
} from "./morning-brief";
import type { AttentionScreen } from "@/v4/screens/screens";
import { computePulse } from "./pulse";

const now = new Date("2026-10-20T12:00:00Z");
const ago = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();
const quiet = computePulse({
  ordersAt: [ago(20), ago(21), ago(22), ago(23), ago(1)],
  lastLoginAt: ago(2),
  lastOrderAt: ago(1),
  createdAt: ago(300),
  status: "active",
  now,
});
const fine = computePulse({
  ...{ ordersAt: [ago(1)], lastLoginAt: ago(1), lastOrderAt: ago(1) },
  createdAt: ago(300),
  status: "active",
  now,
});
const ok = { state: "ok", daysLeft: 20, policy: "grace" } as never;

describe("утренняя сводка", () => {
  it("берёт затихших, подписку и сбои; здоровых не трогает; порядок по тяжести", () => {
    const rows = morningRows([
      { id: "a", name: "Тихий", pulse: quiet, subscription: ok, health: null },
      {
        id: "b",
        name: "Здоровый",
        pulse: fine,
        subscription: ok,
        health: { ok: true, at: "", error: null, pending: 0 },
      },
      {
        id: "c",
        name: "Должник",
        pulse: null,
        subscription: { state: "overdue", daysLeft: -3, policy: "grace" } as never,
        health: null,
      },
      {
        id: "d",
        name: "Упал",
        pulse: null,
        subscription: ok,
        health: { ok: false, at: "", error: "нет токена", pending: 0 },
      },
    ]);
    expect(rows.map((r) => r.id)).toEqual(["d", "c", "a"]);
    expect(rows[1]!.reasons).toEqual(["подписка просрочена на 3 дн"]);
    expect(rows[2]!.reasons[0]).toContain("заказы 1 против 4");
  });
  it("текст: ссылка на карточку, экранирование; пусто — null", () => {
    const rows = morningRows([
      {
        id: "x",
        name: "A<b>&",
        pulse: null,
        subscription: { state: "expiring", daysLeft: 2, policy: "grace" } as never,
        health: null,
      },
    ]);
    const t = morningText(rows, "https://f.tech")!;
    expect(t).toContain('href="https://f.tech/operator/clients/x"');
    expect(t).toContain("A&lt;b&gt;&amp;");
    expect(morningText([], "https://f.tech")).toBeNull();
  });
  it("приостановленный за неуплату в строки не попадает, а считается одной итоговой строкой", () => {
    const overdue = { state: "grace_over", daysLeft: -90, policy: "suspend" } as never;
    const clients = [
      {
        id: "s",
        name: "Давно стоит",
        status: "suspended" as const,
        pulse: null,
        subscription: overdue,
        health: null,
      },
      {
        id: "t",
        name: "Ещё живой",
        status: "active" as const,
        pulse: null,
        subscription: overdue,
        health: null,
      },
    ];
    const rows = morningRows(clients);
    expect(rows.map((r) => r.id)).toEqual(["t"]);
    expect(suspendedCount(clients)).toBe(1);
    const text = morningText(rows, "https://f.tech", false, 1)!;
    expect(text).toContain("приостановлено: 1");
    expect(text).not.toContain("Давно стоит");
    // Одни приостановленные — звонить некому, сводку не шлём.
    expect(morningText([], "https://f.tech", false, 3)).toBeNull();
  });
  it("больше 25 живых строк: приостановленные не вытесняют их из списка", () => {
    const overdue = { state: "grace_over", daysLeft: -90, policy: "suspend" } as never;
    const live = Array.from({ length: 25 }, (_, i) => ({
      id: `l${i}`,
      name: `Живой ${i}`,
      status: "active" as const,
      pulse: null,
      subscription: { state: "expiring", daysLeft: 3, policy: "grace" } as never,
      health: null,
    }));
    const dead = Array.from({ length: 10 }, (_, i) => ({
      id: `d${i}`,
      name: `Стоит ${i}`,
      status: "suspended" as const,
      pulse: null,
      subscription: overdue,
      health: null,
    }));
    const text = morningText(morningRows([...dead, ...live]), "https://f.tech", false, 10)!;
    expect(text).toContain("Живой 24");
    expect(text).not.toContain("…и ещё");
  });
  it("день и час по поясу платформы", () => {
    expect(localDayHour(new Date("2026-10-20T20:30:00Z"), "Asia/Almaty")).toEqual({
      day: "2026-10-21",
      hour: 1,
    });
  });
  it("длинная причина сбоя обрезается до 120 знаков", () => {
    const rows = morningRows([
      {
        id: "z",
        name: "Z",
        pulse: null,
        subscription: ok,
        health: { ok: false, at: "", error: "я".repeat(500), pending: 0 },
      },
    ]);
    expect(rows[0]!.reasons[0]!.length).toBeLessThanOrEqual("сбой: ".length + 120);
  });
  it("пульс не прочитан у всех v2 — строка-предупреждение; пусто и пульс есть — null", () => {
    expect(pulseUnread([{ pulse: null }, { pulse: null }])).toBe(true);
    expect(pulseUnread([{ pulse: null }, { pulse: fine }])).toBe(false);
    expect(pulseUnread([])).toBe(false);
    expect(morningText([], "https://f.tech", true)).toContain("пульс клиентов не прочитан");
    expect(morningText([], "https://f.tech", false)).toBeNull();
  });
});

describe("блок магазинов v4 в утренней сводке (этап 10.2)", () => {
  const A = "aaaaaaaa-0000-4000-8000-000000000001";
  const B = "bbbbbbbb-0000-4000-8000-000000000002";
  const C = "cccccccc-0000-4000-8000-000000000003";
  const screen: AttentionScreen = {
    shops: [
      { botId: A, light: "green", openCases: 0, orders2d: 7, aiRoomMicroUsd: 0 },
      { botId: B, light: "yellow", openCases: 1, orders2d: 2, aiRoomMicroUsd: 0 },
      { botId: C, light: "red", openCases: 2, orders2d: 0, aiRoomMicroUsd: 0 },
    ],
    cases: [
      {
        id: "1",
        botId: C,
        kind: "bot_silent",
        light: "red",
        title: "Бот молчит",
        orderNo: null,
        openedAt: now,
      },
      {
        id: "2",
        botId: C,
        kind: "bot_silent",
        light: "red",
        title: "Бот молчит",
        orderNo: null,
        openedAt: now,
      },
      {
        id: "3",
        botId: B,
        kind: "receipt_review",
        light: "yellow",
        title: "Чек <ждёт>",
        orderNo: 5,
        openedAt: now,
      },
    ],
  };
  const names = { [A]: "Копилка", [B]: "Дидактика", [C]: "BOVI & Co" };

  it("итог и горящие: красные первыми, дела без повторов, имена экранированы, зелёных нет", () => {
    const lines = v4MorningLines(screen, names, "https://f.tech");
    expect(lines[0]).toBe("🆕 <b>Магазины v4</b>: 3, заказов за 2 дня 9, горят 2");
    expect(lines[1]).toBe(
      `🔴 <a href="https://f.tech/operator/clients/${C}">BOVI &amp; Co</a> — открытых дел 2: Бот молчит`,
    );
    expect(lines[2]).toContain("🟡");
    expect(lines[2]).toContain("Чек &lt;ждёт&gt;");
    expect(lines.join("\n")).not.toContain("Копилка");
  });

  it("нет магазинов v4 или схема не открыта — блока нет; сбой чтения — честная строка", () => {
    expect(v4MorningLines(null, {}, "x")).toEqual([]);
    expect(v4MorningLines({ shops: [], cases: [] }, {}, "x")).toEqual([]);
    expect(v4MorningLines("unread", {}, "x")).toEqual([V4_UNREAD_LINE]);
  });

  it("звонить некому: всё спокойно в v4 — не шлём; горит или не прочитано — шлём один блок", () => {
    const calm = v4MorningLines({ shops: [screen.shops[0]!], cases: [] }, names, "x");
    expect(calm[0]).toContain("всё спокойно");
    expect(morningText([], "x", false, 0, calm)).toBeNull();
    const hot = morningText([], "x", false, 0, v4MorningLines(screen, names, "x"))!;
    expect(hot).toContain("☀️ <b>Утро</b>");
    expect(hot).toContain("горят 2");
    expect(morningText([], "x", false, 0, [V4_UNREAD_LINE])).toContain(V4_UNREAD_LINE);
  });

  it("с клиентами v3 блок v4 идёт в конце того же сообщения", () => {
    const rows = [{ id: "r1", name: "Лаш", reasons: ["подписка истекает через 2 дн"], risk: 40 }];
    const t = morningText(rows, "x", false, 0, v4MorningLines(screen, names, "x"))!;
    expect(t.indexOf("Кому позвонить")).toBeLessThan(t.indexOf("Магазины v4"));
  });
});
