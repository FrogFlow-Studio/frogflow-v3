import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { badgesKey, listPageShowsBadges } from "./live-badges";

const calls = vi.hoisted(() => ({
  fail: new Set<string>(),
  count: (name: string, n: number) =>
    calls.fail.has(name) ? Promise.reject(new Error(name)) : Promise.resolve(n),
}));

vi.mock("@/core/courses/homework.server", () => ({
  listHomework: () => calls.count("homework", 0),
  waitingCount: () => 3,
}));
vi.mock("@/core/consultant/tasks-badge", () => ({ openTasksCount: () => calls.count("tasks", 4) }));
vi.mock("@/core/consultant/pricelist/media-catalog.server", () => ({
  openMediaDemandsCount: () => calls.count("media", 5),
}));
vi.mock("@/core/chat/chat", () => ({ totalUnread: () => calls.count("chat", 6) }));
vi.mock("@/core/helpdesk/tickets", () => ({ countOpenTickets: () => calls.count("tickets", 7) }));
vi.mock("@/core/news/news", () => ({ newsUnread: () => calls.count("news", 8) }));
vi.mock("@/core/support/support", () => ({ supportUnread: () => calls.count("support", 9) }));
vi.mock("@/core/outbox/outbox", () => ({ countUndelivered: () => calls.count("undelivered", 2) }));

const { navBadges } = await import("./nav-badges.server");

const ctx = {
  tenant: {
    id: "bot-1",
    modules: { courses: true, manager_chat: true, helpdesk: true },
  },
} as unknown as TenantContext;
const owner = { accountant: false, role: "owner" as const, sells: true, pricelist: false };
const workspace = { ...owner, sells: false, pricelist: true };

describe("числа меню", () => {
  beforeEach(() => {
    calls.fail.clear();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("магазин: все числа модулей; задач консультанта нет — null", async () => {
    expect(await navBadges(ctx, owner)).toEqual({
      homeworkWaiting: 3,
      consultantTasksOpen: null,
      consultantMediaDemands: null,
      chatUnread: 6,
      ticketsOpen: 7,
      newsUnread: 8,
      supportUnread: 9,
      undelivered: 2,
      waitingFailed: [],
    });
  });

  it("рабочее место консультанта: задачи и спрос на медиа", async () => {
    const b = await navBadges(ctx, workspace);
    expect([b.consultantTasksOpen, b.consultantMediaDemands]).toEqual([4, 5]);
  });

  it("бухгалтер не видит чужих очередей", async () => {
    expect(
      await navBadges(ctx, { ...workspace, accountant: true, role: "accountant" as never }),
    ).toEqual({
      homeworkWaiting: 0,
      consultantTasksOpen: null,
      consultantMediaDemands: null,
      chatUnread: 0,
      ticketsOpen: 0,
      newsUnread: 0,
      supportUnread: 0,
      undelivered: 0,
      waitingFailed: [],
    });
  });

  it("сбой: «Ждёт вас» узнаёт о нём, чат и задачи — без бейджа, а не «0»", async () => {
    for (const n of ["homework", "tickets", "undelivered", "chat", "tasks"]) calls.fail.add(n);
    const b = await navBadges(ctx, workspace);
    expect(b.waitingFailed).toEqual(["homework", "tickets", "undelivered"]);
    expect([b.chatUnread, b.consultantTasksOpen]).toEqual([null, null]);
    expect([b.homeworkWaiting, b.ticketsOpen, b.undelivered]).toEqual([0, 0, 0]);
  });
});

describe("живые числа меню", () => {
  const base = {
    botId: "bot-1",
    homeworkWaiting: 0,
    consultantTasksOpen: null,
    consultantMediaDemands: null,
    chatUnread: 1,
    ticketsOpen: 0,
    newsUnread: 0,
    supportUnread: 0,
    undelivered: 0,
    waitingFailed: [],
  };

  it("ключ меняется от любого числа, от сбоя и от магазина", () => {
    const k = badgesKey(base);
    expect(badgesKey({ ...base })).toBe(k);
    expect(badgesKey({ ...base, chatUnread: 2 })).not.toBe(k);
    expect(badgesKey({ ...base, chatUnread: null })).not.toBe(k);
    expect(badgesKey({ ...base, waitingFailed: ["tickets"] })).not.toBe(k);
    expect(badgesKey({ ...base, botId: "bot-2" })).not.toBe(k);
  });

  it("перечитывается обзор и списки этих чисел, а не любая страница", () => {
    for (const p of ["/admin", "/admin/", "/admin/tasks", "/admin/tickets/5", "/admin/homework"])
      expect(listPageShowsBadges(p)).toBe(true);
    for (const p of ["/admin/products", "/admin/orders", "/admin/taskset", "/admin/settings"])
      expect(listPageShowsBadges(p)).toBe(false);
  });
});
