import { describe, expect, it } from "vitest";
import { ZernioApiError } from "./errors";
import type { AutomationApi, AutomationMeta, CommentAutomation } from "./automations.server";
import { moveRulesToShared, ruleSlot, type MoveDeps } from "./move-shared.server";

const SHARED_PROFILE = "p-shared";
const SEPARATE_PROFILE = "p-separate";
const TARGET = "acc-new";
const OLD = "acc-old";
const SEPARATE_ACC = "acc-separate";

/** Zernio одного ключа: одно активное правило на пост и аккаунт, иначе 409. */
function fakeZernio(rules: CommentAutomation[], opts: { create?: () => void } = {}) {
  let seq = 0;
  const writes: string[] = [];
  const api = {
    list: async () => rules.map((r) => ({ ...r })),
    create: async (body: Record<string, unknown>) => {
      opts.create?.();
      const clash = rules.some(
        (r) =>
          r.isActive !== false &&
          r.accountId === body.accountId &&
          r.platformPostId &&
          r.platformPostId === body.platformPostId,
      );
      if (clash)
        throw new Error("Zernio API 409: An active automation already exists for this post");
      const rule = { ...(body as CommentAutomation), id: `created-${++seq}`, isActive: true };
      rules.push(rule);
      writes.push(`create:${rule.id}`);
      return rule;
    },
    update: async (id: string, body: Record<string, unknown>) => {
      const r = rules.find((x) => x.id === id)!;
      Object.assign(r, body);
      writes.push(`update:${id}:${JSON.stringify(body)}`);
      return r;
    },
    remove: async () => {
      throw new Error("перенос не удаляет правила");
    },
  } as unknown as AutomationApi;
  return { api, rules, writes };
}

const rule = (over: Partial<CommentAutomation> & { id: string }): CommentAutomation => ({
  name: over.id,
  accountId: SEPARATE_ACC,
  keywords: ["ёлочка"],
  dmMessage: "Привет! 👉 Ответьте «+»",
  isActive: true,
  ...over,
});

function setup(opts: {
  separate?: CommentAutomation[];
  shared?: CommentAutomation[];
  posts?: Record<string, string>;
  meta?: Record<string, AutomationMeta>;
  create?: () => void;
}) {
  const separate = fakeZernio(opts.separate ?? []);
  const shared = fakeZernio(opts.shared ?? [], { create: opts.create });
  const meta: Record<string, AutomationMeta> = { ...opts.meta };
  const deps: MoveDeps = {
    shared: shared.api,
    separate: separate.api,
    posts: async () => new Map(Object.entries(opts.posts ?? {})),
    meta: async () => ({ ...meta }),
    setMeta: async (id, m) => {
      meta[id] = m;
    },
    now: () => 0,
  };
  const run = (dryRun = false) =>
    moveRulesToShared(
      {
        profileId: SHARED_PROFILE,
        targetAccountId: TARGET,
        targetUsername: "aa_teach_",
        separateProfileId: SEPARATE_PROFILE,
        dryRun,
      },
      deps,
    );
  return { separate, shared, meta, run, deps };
}

describe("перенос правил в общий Zernio", () => {
  it("правило отдельного подключения создаётся на новом аккаунте с метой, исходное выключено", async () => {
    const s = setup({
      separate: [rule({ id: "sep-1", platformPostId: "ig-1", postId: "zp-separate" })],
      posts: { "ig-1": "zp-shared" },
      meta: {
        "sep-1": {
          twoStepDm: true,
          secondDmButtons: [{ type: "url", title: "Купить", url: "https://t.me/x" }] as never,
        },
      },
    });
    const r = await s.run();
    expect(r.moved).toHaveLength(1);
    const created = s.shared.rules.find((x) => x.id === r.moved[0]!.newId)!;
    expect(created).toMatchObject({
      accountId: TARGET,
      profileId: SHARED_PROFILE,
      platformPostId: "ig-1",
      postId: "zp-shared",
      keywords: ["ёлочка"],
      dmMessage: "Привет! 👉 Ответьте «+»",
      isActive: true,
    });
    expect(created.buttons).toBeUndefined();
    expect(s.meta[created.id!]).toMatchObject({ twoStepDm: true });
    expect(s.separate.rules[0]!.isActive).toBe(false);
  });

  it("правило старого аккаунта общего профиля переносится, а занятый пост — только выключается", async () => {
    const s = setup({
      shared: [
        rule({ id: "old-1", accountId: OLD, platformPostId: "ig-1", postId: "zp-old" }),
        rule({ id: "old-2", accountId: OLD, platformPostId: "ig-2", postId: "zp-old-2" }),
        rule({ id: "live-2", accountId: TARGET, platformPostId: "ig-2", postId: "zp-2" }),
      ],
      posts: { "ig-1": "zp-1", "ig-2": "zp-2" },
    });
    const r = await s.run();
    expect(r.moved.map((m) => m.id)).toEqual(["old-1"]);
    expect(r.duplicates.map((m) => m.id)).toEqual(["old-2"]);
    expect(s.shared.rules.find((x) => x.id === "old-2")!.isActive).toBe(false);
    expect(s.shared.rules.find((x) => x.id === "live-2")!.isActive).toBe(true);
    expect(s.shared.rules.filter((x) => x.accountId === TARGET && x.isActive)).toHaveLength(2);
  });

  it("одинаковое правило в обоих местах создаётся один раз: отдельное подключение главнее", async () => {
    const s = setup({
      separate: [rule({ id: "sep-1", platformPostId: "ig-1", dmMessage: "новый текст" })],
      shared: [rule({ id: "old-1", accountId: OLD, platformPostId: "ig-1", dmMessage: "старый" })],
      posts: { "ig-1": "zp-1" },
    });
    const r = await s.run();
    expect(r.moved.map((m) => m.id)).toEqual(["sep-1"]);
    expect(r.duplicates.map((m) => m.id)).toEqual(["old-1"]);
    const live = s.shared.rules.filter((x) => x.accountId === TARGET);
    expect(live.map((x) => x.dmMessage)).toEqual(["новый текст"]);
  });

  it("пост не найден на новом аккаунте — правило не тронуто и названо оператору", async () => {
    const s = setup({
      separate: [rule({ id: "sep-1", name: "Шаблоны", platformPostId: "ig-9" })],
      posts: {},
    });
    const r = await s.run();
    expect(r.moved).toHaveLength(0);
    expect(r.failed).toEqual([
      expect.objectContaining({
        id: "sep-1",
        name: "Шаблоны",
        reason: expect.stringContaining("пост не найден"),
      }),
    ]);
    expect(s.separate.rules[0]!.isActive).toBe(true);
    expect(s.shared.rules).toHaveLength(0);
  });

  it("правило на все посты переносится без поста", async () => {
    const s = setup({ separate: [rule({ id: "sep-all", keywords: ["Хочу"] })] });
    const r = await s.run();
    expect(r.moved).toHaveLength(1);
    expect(s.shared.rules[0]).toMatchObject({ accountId: TARGET, keywords: ["хочу"] });
    expect(s.shared.rules[0]!.postId).toBeUndefined();
  });

  it("проверка ничего не пишет", async () => {
    const s = setup({
      separate: [rule({ id: "sep-1", platformPostId: "ig-1" })],
      shared: [rule({ id: "old-1", accountId: OLD, platformPostId: "ig-1" })],
      posts: { "ig-1": "zp-1" },
    });
    const r = await s.run(true);
    expect(r).toMatchObject({ dryRun: true, left: 0 });
    expect(r.moved).toHaveLength(1);
    expect(r.duplicates).toHaveLength(1);
    expect(s.shared.writes).toEqual([]);
    expect(s.separate.writes).toEqual([]);
  });

  it("повторное нажатие ничего не дублирует", async () => {
    const s = setup({
      separate: [
        rule({ id: "sep-1", platformPostId: "ig-1" }),
        rule({ id: "sep-2", keywords: ["a"] }),
      ],
      posts: { "ig-1": "zp-1" },
    });
    await s.run();
    const again = await s.run();
    expect(again.moved).toHaveLength(0);
    expect(s.shared.rules.filter((x) => x.accountId === TARGET)).toHaveLength(2);
  });

  it("Zernio не создал правило — исходное включено обратно", async () => {
    const s = setup({
      separate: [rule({ id: "sep-1", platformPostId: "ig-1" })],
      posts: { "ig-1": "zp-1" },
      create: () => {
        throw new Error("Zernio API 400: bad");
      },
    });
    const r = await s.run();
    expect(r.failed).toHaveLength(1);
    expect(s.separate.rules[0]!.isActive).toBe(true);
  });

  it("лимит Zernio 429 — прогон останавливается, остаток виден оператору", async () => {
    let n = 0;
    const s = setup({
      separate: [
        rule({ id: "a", keywords: ["a"] }),
        rule({ id: "b", keywords: ["b"] }),
        rule({ id: "c", keywords: ["c"] }),
      ],
      create: () => {
        if (++n === 2)
          throw new ZernioApiError("Zernio API 429", { status: 429, retryAfterSec: 6 });
      },
    });
    const r = await s.run();
    expect(r.moved.map((m) => m.id)).toEqual(["a"]);
    expect(r.left).toBe(2);
    expect(r.failed).toHaveLength(0);
    // Правило, на котором упёрлись в лимит, не пропало.
    expect(s.separate.rules.find((x) => x.id === "b")!.isActive).toBe(true);
  });

  it("429 при бюджете — ждём Retry-After и переносим всё за одно нажатие", async () => {
    let n = 0;
    let clock = 0;
    const slept: number[] = [];
    const s = setup({
      separate: [rule({ id: "a", keywords: ["a"] }), rule({ id: "b", keywords: ["b"] })],
      create: () => {
        if (++n === 2)
          throw new ZernioApiError("Zernio API 429", { status: 429, retryAfterSec: 15 });
      },
    });
    const r = await moveRulesToShared(
      {
        profileId: SHARED_PROFILE,
        targetAccountId: TARGET,
        separateProfileId: SEPARATE_PROFILE,
        dryRun: false,
      },
      {
        ...s.deps,
        now: () => clock,
        sleep: async (ms) => {
          slept.push(ms);
          clock += ms;
        },
      },
    );
    expect(r.moved.map((m) => m.id)).toEqual(["a", "b"]);
    expect(r.left).toBe(0);
    expect(slept).toEqual([15_500]);
    expect(s.shared.rules.filter((x) => x.accountId === TARGET)).toHaveLength(2);
    expect(s.separate.rules.every((x) => x.isActive === false)).toBe(true);
  });

  it("слот правила: пост и триггер; для всех постов — слова без регистра", () => {
    expect(ruleSlot(rule({ id: "x", platformPostId: "1", keywords: ["A"] }))).toBe(
      ruleSlot(rule({ id: "y", platformPostId: "1", keywords: ["b"] })),
    );
    expect(ruleSlot(rule({ id: "x", keywords: ["B", "a"] }))).toBe(
      ruleSlot(rule({ id: "y", keywords: ["a", "b "] })),
    );
    expect(ruleSlot(rule({ id: "x", keywords: ["a"], trigger: "story_reply" }))).not.toBe(
      ruleSlot(rule({ id: "y", keywords: ["a"] })),
    );
  });
});
