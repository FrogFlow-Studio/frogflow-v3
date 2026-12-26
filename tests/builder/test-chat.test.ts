import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore } from "@/core/builder/sim/memory";
import type { BotSpec } from "@/core/builder/spec";
import { activeTest, testStore } from "@/core/builder/test-chat.server";
import { storeContract } from "./store-contract";

/** Проба лежит в тех же таблицах, что живые данные, и не должна их задевать. */
const spec = {
  specVersion: 1,
  bot: { name: "Б", languages: ["ru"], defaultLanguage: "ru" },
  tables: { goods: { title: { ru: "Товары" }, fields: { name: "text" }, rows: [{ name: "Чай" }] } },
  start: "a",
  steps: { a: { type: "end" } },
} as unknown as BotSpec;

describe("хранилище пробы", () => {
  storeContract("проба поверх живого хранилища", () =>
    testStore(new MemoryStore(), { ...spec, tables: {} }),
  );

  let live: MemoryStore;
  beforeEach(() => {
    live = new MemoryStore();
  });

  it("разговор, строки, занятое время, номера и задачи пробы живым не видны", async () => {
    const test = testStore(live, spec);
    const conv = {
      chatId: "5",
      lang: "ru" as const,
      waiting: null,
      mode: "bot" as const,
      vars: {},
      rev: 1,
    };
    const job = { key: "5:r", chatId: "5", step: "a", at: "2027-01-01T00:00:00.000Z" };
    await test.commit({
      conv,
      expectedRev: null,
      rows: [{ table: "goods", row: { name: "Кофе" } }],
      updates: [],
      jobs: [{ op: "put", job }],
    });
    await test.claim("slot:1", "5");
    expect(await test.nextSeq("order")).toBe(1);

    expect(await live.getConversation("5")).toBeNull();
    expect(await live.listRecords("goods", { offset: 0, limit: 10 })).toEqual([]);
    expect(await live.ownerOf("slot:1")).toBeNull();
    expect((await live.claimedKeys("slot:")).size).toBe(0);
    expect(await live.nextSeq("order")).toBe(1);
    expect(await live.dueJobs("2028", 10)).toEqual([]);

    expect(await test.getConversation("5")).toMatchObject({ chatId: "5" });
    expect(await test.dueJobs("2028", 10)).toEqual([job]);
    expect(await test.claimedKeys("slot:")).toEqual(new Set(["slot:1"]));
  });

  it("начальные строки черновика видны постранично вместе с записанными", async () => {
    const test = testStore(live, spec);
    await live.insertRow("test:goods", { name: "Кофе" });
    const names = async (offset: number, limit: number) =>
      (await test.listRecords("goods", { offset, limit })).map((r) => r.row.name);
    expect(await names(0, 10)).toEqual(["Чай", "Кофе"]);
    expect(await names(0, 1)).toEqual(["Чай"]);
    expect(await names(1, 1)).toEqual(["Кофе"]);
    const first = (await test.listRecords("goods", { offset: 0, limit: 1 }))[0]!;
    expect(await test.getRecord("goods", first.id)).toEqual({ name: "Чай" });
  });
});

it("просроченная ссылка не действует", () => {
  const at = Date.parse("2026-12-27T00:00:00Z");
  const s = { builder_test: { token: "t", until: "2026-12-27T00:00:01Z" } } as never;
  expect(activeTest(s, at)).not.toBeNull();
  expect(activeTest(s, at + 2000)).toBeNull();
});
