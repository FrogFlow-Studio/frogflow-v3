import { describe, expect, it, vi } from "vitest";
import { fakeDb } from "../../../tests/fake-db";
import type { TenantContext } from "@/core/tenant/resolve.server";
import {
  runCommentDmFallback,
  type AutomationApi,
  type InstagramComment,
} from "./automations.server";
import { ReadBudgetSpent, meteredAutomationApi, zernioReadMeter } from "./read-meter";

// 07.12: резервный крон Comment-to-DM читал Zernio без остановки и выбирал
// лимит ключа (60/мин), а живые ответы AATeach и BOVI в эти секунды получали 429.
const NOW = new Date("2026-09-24T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();

function clock() {
  let t = 0;
  const waits: number[] = [];
  return {
    now: () => t,
    sleep: async (ms: number) => {
      waits.push(ms);
      t += ms;
    },
    waits,
    tick: (ms: number) => (t += ms),
  };
}

function shop() {
  const db = fakeDb({ unique: { comment_dm_fallback_sends: [["automation_id", "comment_id"]] } });
  db.tables.app_settings = [];
  db.tables.zernio_logs = [];
  db.tables.comment_dm_fallback_sends = [];
  db.tables.bot_users = [];
  const ctx = {
    tenant: {
      id: "b",
      modules: { instagram: true },
      settings: { zernio: { account_ids: ["acc"] } },
    },
    db,
  } as unknown as TenantContext;
  return { ctx, db };
}

const rule = (id: string, post: string) => ({
  id,
  name: id,
  accountId: "acc",
  platformPostId: post,
  keywords: ["хочу"],
  dmMessage: "Держите",
  isActive: true,
});

const comment = (id: string, author: string): InstagramComment => ({
  id,
  message: "хочу",
  createdTime: hoursAgo(1),
  from: { id: author, username: author },
  canReply: true,
});

/** Живой API в миниатюре: страницы комментариев считаются по одной, как в makeAutomationApi. */
function zernio(o: { rules: ReturnType<typeof rule>[]; pagesPerPost?: number }) {
  const requests: string[] = [];
  const privateReply = vi.fn(async (_post: string, commentId: string) => {
    requests.push(`reply:${commentId}`);
    return { ok: true };
  });
  const a = {
    list: async () => {
      requests.push("list");
      return o.rules;
    },
    logs: async (id: string) => {
      requests.push(`logs:${id}`);
      return [];
    },
    comments: async (
      postId: string,
      _acc: string,
      shouldStop?: () => boolean,
      beforePage?: () => Promise<void>,
    ) => {
      const out: InstagramComment[] = [];
      for (let page = 0; page < (o.pagesPerPost ?? 1); page++) {
        if (page > 0 && shouldStop?.()) throw new Error("stopped");
        if (page > 0) await beforePage?.();
        requests.push(`comments:${postId}:${page}`);
        out.push(comment(`${postId}-c${page}`, `${postId}-u${page}`));
      }
      return out;
    },
    privateReply,
    publicReply: vi.fn(async () => ({ ok: true })),
    inbox: vi.fn(async () => ({ ok: true })),
    tail: vi.fn(async () => []),
    update: vi.fn(),
  } as unknown as AutomationApi;
  return { a, requests, privateReply };
}

describe("темп запросов резервного крона к Zernio", () => {
  it("между запросами пауза, а параллельные чтения идут по одному", async () => {
    const c = clock();
    const meter = zernioReadMeter({ maxReads: 10, gapMs: 1500, now: c.now, sleep: c.sleep });
    await Promise.all([meter.beforeRead(), meter.beforeRead(), meter.beforeWrite()]);
    expect(c.waits).toEqual([1500, 1500]);
    expect(meter.used).toBe(3);
    expect(meter.readsLeft()).toBe(8);
  });

  it("чтения кончились — ReadBudgetSpent, отправку счётчик не обрывает", async () => {
    const c = clock();
    const meter = zernioReadMeter({ maxReads: 1, gapMs: 0, now: c.now, sleep: c.sleep });
    await meter.beforeRead();
    await expect(meter.beforeRead()).rejects.toBeInstanceOf(ReadBudgetSpent);
    await expect(meter.beforeWrite()).resolves.toBeUndefined();
  });

  it("20 правил: запуск делает не больше лимита чтений, остальные правила — в следующих запусках", async () => {
    const { ctx } = shop();
    const rules = Array.from({ length: 20 }, (_, i) =>
      rule(`a${String(i).padStart(2, "0")}`, `p${i}`),
    );
    const z = zernio({ rules });
    const runs: number[] = [];
    const checked = new Set<string>();
    for (let run = 0; run < 6; run++) {
      const before = z.requests.length;
      const c = clock();
      const meter = zernioReadMeter({ maxReads: 9, gapMs: 1500, now: c.now, sleep: c.sleep });
      const r = await runCommentDmFallback(ctx, z.a, NOW, () => false, meter);
      const reads = z.requests.slice(before).filter((q) => !q.startsWith("reply:"));
      runs.push(reads.length);
      for (const q of reads) if (q.startsWith("logs:")) checked.add(q.slice(5));
      if (run === 0) expect(r).toMatchObject({ readBudgetSpent: true, automationsChecked: 4 });
    }
    // list + 4 правила × (комментарии + логи) = 9 чтений на запуск, не больше.
    expect(Math.max(...runs)).toBeLessThanOrEqual(9);
    // По кругу: за 5 запусков пройдены все 20 правил, каждый комментарий получил DM один раз.
    expect(checked.size).toBe(20);
    const replied = z.privateReply.mock.calls.map((c) => c[1]);
    expect(new Set(replied).size).toBe(replied.length);
    expect(replied).toHaveLength(20);
  });

  it("правило, которому не хватает целого запуска, не держит очередь", async () => {
    const { ctx } = shop();
    const z = zernio({ rules: [rule("a1", "big"), rule("a2", "small")], pagesPerPost: 1 });
    // У «big» — 10 страниц комментариев: при лимите 6 чтений его не прочитать никогда.
    const base = z.a.comments;
    z.a.comments = (async (postId, acc, stop, beforePage) => {
      if (postId !== "big") return base(postId, acc, stop, beforePage);
      for (let page = 1; page < 10; page++) await beforePage?.();
      return [];
    }) as AutomationApi["comments"];
    const c = clock();
    const mk = () => zernioReadMeter({ maxReads: 6, gapMs: 0, now: c.now, sleep: c.sleep });
    const first = await runCommentDmFallback(ctx, z.a, NOW, () => false, mk());
    expect(first).toMatchObject({ readBudgetSpent: true });
    const second = await runCommentDmFallback(ctx, z.a, NOW, () => false, mk());
    expect(z.requests).toContain("comments:small:0");
    expect(second.sent).toBe(1);
  });

  it("обёртка считает каждую страницу комментариев", async () => {
    const z = zernio({ rules: [], pagesPerPost: 3 });
    const c = clock();
    const meter = zernioReadMeter({ maxReads: 10, gapMs: 0, now: c.now, sleep: c.sleep });
    await meteredAutomationApi(z.a, meter).comments("p", "acc");
    expect(meter.readsLeft()).toBe(7);
  });
});
