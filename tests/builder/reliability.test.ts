import { describe, expect, it } from "vitest";
import { createEngine, EngineError, type Commit, type Job } from "@/core/builder/engine";
import type { BotSpec } from "@/core/builder/spec";
import { MemoryOutbox, MemoryStore, simChat } from "./sim";
import { clubSpec } from "./fixtures";

/** Хранилище, где первые n записей проигрывают параллельному событию. */
class BusyStore extends MemoryStore {
  constructor(public losses: number) {
    super();
  }
  override async commit(c: Commit) {
    if (this.losses > 0) {
      this.losses--;
      return false;
    }
    return super.commit(c);
  }
}
const pay = {
  kind: "payment" as const,
  chatId: "1001",
  paymentId: "ch1",
  amount: 250,
  currency: "XTR",
  provider: "stars",
  product: "club",
};

describe("оплаченное не теряется", () => {
  it("запись проиграла гонку: повтор всё равно выдаёт ссылку, и только одну", async () => {
    const store = new BusyStore(3);
    const outbox = new MemoryOutbox();
    const engine = createEngine({ spec: clubSpec(), store, outbox, sleep: async () => {} });
    expect((await engine.process(pay)).status).toBe("ok");
    expect(outbox.invites).toHaveLength(1);
    await engine.process(pay);
    expect(outbox.invites).toHaveLength(1);
    expect(await store.listRows("payments")).toHaveLength(1);
  });

  it("/start не стирает срок доступа и не даёт повтору оплаты сработать второй раз", async () => {
    const chat = simChat(clubSpec());
    await chat.command("start");
    await chat.pay({
      paymentId: "ch1",
      amount: 250,
      currency: "XTR",
      provider: "stars",
      product: "club",
    });
    await chat.command("start");
    await chat.pay({
      paymentId: "ch1",
      amount: 250,
      currency: "XTR",
      provider: "stars",
      product: "club",
    });
    expect(chat.outbox.invites).toHaveLength(1);
    expect(await chat.store.listRows("payments")).toHaveLength(1);
    expect((await chat.store.getConversation("1001"))!.vars._granted).toBe("-100777:ch1");
  });

  it("оплата во время разговора с человеком выдаёт доступ", async () => {
    const chat = simChat(clubSpec());
    await chat.command("start");
    const conv = (await chat.store.getConversation("1001"))!;
    chat.store.conversations.set("1001", { ...conv, mode: "operator" });
    await chat.pay({
      paymentId: "ch1",
      amount: 250,
      currency: "XTR",
      provider: "stars",
      product: "club",
    });
    expect(chat.outbox.invites).toHaveLength(1);
    expect((await chat.store.getConversation("1001"))!.mode).toBe("operator");
  });
});

describe("отложенные задачи", () => {
  const at = "2026-01-01T00:00:00.000Z";
  const job = (chatId: string, step = "ping"): Job => ({ key: `${chatId}:r`, chatId, step, at });
  const spec: BotSpec = {
    specVersion: 1,
    bot: { name: "Н", languages: ["ru"], defaultLanguage: "ru" },
    tables: {},
    start: "ping",
    steps: {
      ping: { type: "end", text: { ru: "Напоминание" } },
      bad: { type: "block", block: "нет.такого", next: "ping" },
    },
  };

  it("сбой базы на одной задаче не мешает другим и возвращает её в очередь", async () => {
    class Flaky extends MemoryStore {
      override async getConversation(chatId: string) {
        if (chatId === "1") throw new Error("база недоступна");
        return super.getConversation(chatId);
      }
    }
    const store = new Flaky();
    for (const id of ["1", "2"]) await store.putJob(job(id));
    const outbox = new MemoryOutbox();
    const errors: unknown[] = [];
    const engine = createEngine({ spec, store, outbox });
    expect(await engine.runDueJobs(100, { onError: (e) => errors.push(e) })).toBe(1);
    expect(outbox.sent.map((m) => m.chatId)).toEqual(["2"]);
    expect(errors).toHaveLength(1);
    expect([...store.jobs.keys()]).toEqual(["1:r"]);
  });

  it("ошибка описания бота снимает задачу: она падала бы каждую минуту", async () => {
    const store = new MemoryStore();
    await store.putJob(job("1", "bad"));
    const errors: unknown[] = [];
    const engine = createEngine({ spec, store, outbox: new MemoryOutbox() });
    await engine.runDueJobs(100, { onError: (e) => errors.push(e) });
    expect(errors[0]).toBeInstanceOf(EngineError);
    expect(store.jobs.size).toBe(0);
  });

  it("после срока новые задачи не берутся и остаются в очереди", async () => {
    const store = new MemoryStore();
    await store.putJob(job("1"));
    const engine = createEngine({ spec, store, outbox: new MemoryOutbox() });
    expect(await engine.runDueJobs(100, { until: Date.now() - 1 })).toBe(0);
    expect(store.jobs.size).toBe(1);
  });
});
