import { describe, expect, it } from "vitest";
import type { BotStore, Commit, Conversation } from "@/core/builder/engine";

const conv = (chatId: string, rev: number, vars: Conversation["vars"] = {}): Conversation => ({
  chatId,
  lang: "ru",
  waiting: "a",
  mode: "bot",
  vars,
  rev,
});
const commit = (c: Partial<Commit> & Pick<Commit, "conv" | "expectedRev">): Commit => ({
  rows: [],
  updates: [],
  jobs: [],
  ...c,
});
const T = "2026-01-01T10:00:00.000Z";

/** Одни и те же правила для хранилища в памяти и для настоящей базы. */
export function storeContract(name: string, make: () => BotStore) {
  describe(`хранилище: ${name}`, () => {
    it("разговор сохраняется и читается без потерь", async () => {
      const s = make();
      expect(await s.getConversation("1")).toBeNull();
      const c = conv("1", 1, { user: { name: "Аля «О'К» \\ 🎉" }, n: 5, ok: true, no: null });
      expect(await s.commit(commit({ conv: c, expectedRev: null }))).toBe(true);
      expect(await s.getConversation("1")).toEqual(c);
    });

    it("проигравшая запись не оставляет ни строк, ни задач", async () => {
      const s = make();
      await s.commit(commit({ conv: conv("1", 1), expectedRev: null }));
      const job = { key: "1:x", chatId: "1", step: "s", at: T };
      const extra = {
        rows: [{ table: "t", row: { id: "9" } }],
        jobs: [{ op: "put" as const, job }],
      };
      expect(await s.commit(commit({ conv: conv("1", 1), expectedRev: null, ...extra }))).toBe(
        false,
      );
      expect(await s.commit(commit({ conv: conv("1", 9), expectedRev: 8, ...extra }))).toBe(false);
      expect(await s.findRows("t", "9")).toEqual([]);
      expect(await s.dueJobs(T, 10)).toEqual([]);
    });

    it("десять одновременных записей одной версии: выигрывает одна", async () => {
      const s = make();
      await s.commit(commit({ conv: conv("1", 1), expectedRev: null }));
      const won = await Promise.all(
        Array.from({ length: 10 }, (_, i) =>
          s.commit(
            commit({
              conv: conv("1", 2),
              expectedRev: 1,
              rows: [{ table: "t", row: { id: "a", i } }],
            }),
          ),
        ),
      );
      expect(won.filter(Boolean)).toHaveLength(1);
      expect(await s.findRows("t", "a")).toHaveLength(1);
    });

    it("строки: порядок, страницы, номер строки, поиск и дополнение по id", async () => {
      const s = make();
      const rows = [1, 2, 3].map((n) => ({ table: "t", row: { id: `r${n}`, n } }));
      await s.commit(commit({ conv: conv("1", 1), expectedRev: null, rows }));
      const page = await s.listRecords("t", { offset: 1, limit: 5 });
      expect(page.map((r) => r.row.n)).toEqual([2, 3]);
      expect(await s.getRecord("t", page[0]!.id)).toEqual({ id: "r2", n: 2 });
      expect(await s.getRecord("другая", page[0]!.id)).toBeNull();
      expect(await s.getRecord("t", "чушь")).toBeNull();
      await s.commit(
        commit({
          conv: conv("1", 2),
          expectedRev: 1,
          updates: [{ table: "t", id: "r2", set: { status: "paid" } }],
        }),
      );
      expect(await s.findRows("t", "r2")).toEqual([{ id: "r2", n: 2, status: "paid" }]);
      expect(await s.findRows("t", "r1")).toEqual([{ id: "r1", n: 1 }]);
    });

    it("ключ занимает один из десяти, владельцу он «mine», освободить может только он", async () => {
      const s = make();
      const got = await Promise.all(
        Array.from({ length: 10 }, (_, i) => s.claim("slot:10:00", `u${i}`)),
      );
      expect(got.filter((r) => r === "claimed")).toHaveLength(1);
      expect(got.filter((r) => r === "taken")).toHaveLength(9);
      const winner = `u${got.indexOf("claimed")}`;
      expect(await s.ownerOf("slot:10:00")).toBe(winner);
      expect(await s.claim("slot:10:00", winner)).toBe("mine");
      await s.release("slot:10:00", "чужой");
      expect(await s.ownerOf("slot:10:00")).toBe(winner);
      await s.claim("slot_10", "x");
      expect([...(await s.claimedKeys("slot:"))]).toEqual(["slot:10:00"]);
      await s.release("slot:10:00", winner);
      expect(await s.ownerOf("slot:10:00")).toBeNull();
    });

    it("счётчик не повторяет номера при одновременных запросах", async () => {
      const s = make();
      const n = await Promise.all(Array.from({ length: 10 }, () => s.nextSeq("order")));
      expect([...n].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      expect(await s.nextSeq("другой")).toBe(1);
    });

    it("задача: замена, отмена, берёт один исполнитель, возврат не затирает новую", async () => {
      const s = make();
      const job = (key: string, at: string) => ({ key, chatId: "1", step: "s", at });
      const put = (key: string, at: string) => ({ op: "put" as const, job: job(key, at) });
      const later = "2026-01-02T10:00:00.000Z";
      await s.commit(
        commit({ conv: conv("1", 1), expectedRev: null, jobs: [put("a", T), put("b", later)] }),
      );
      expect(await s.dueJobs(T, 10)).toEqual([job("a", T)]);
      const taken = await Promise.all(Array.from({ length: 5 }, () => s.takeJob("a", T)));
      expect(taken.filter(Boolean)).toHaveLength(1);
      await s.restoreJob(job("a", T));
      await s.restoreJob(job("b", T));
      expect((await s.dueJobs(later, 10)).map((j) => [j.key, j.at])).toEqual([
        ["a", T],
        ["b", later],
      ]);
      expect(await s.takeJob("b", T)).toBe(false);
      await s.commit(
        commit({ conv: conv("1", 2), expectedRev: 1, jobs: [{ op: "cancel", key: "b" }] }),
      );
      expect((await s.dueJobs(later, 10)).map((j) => j.key)).toEqual(["a"]);
    });
  });
}
