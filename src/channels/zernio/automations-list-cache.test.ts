import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb } from "../../../tests/fake-db";
import type { TenantContext } from "@/core/tenant/resolve.server";
import {
  handleCommentReceived,
  listAutomations,
  toggleAutomation,
  type AutomationApi,
  type CommentAutomation,
} from "./automations.server";
import {
  AUTOMATIONS_CACHE,
  AUTOMATIONS_REV_KEY,
  markCacheable,
  resetAutomationsCacheForTests,
} from "./automations/list-cache";

const BOT = "33333333-3333-3333-3333-333333333333";

const rule = (over: Partial<CommentAutomation> = {}): CommentAutomation => ({
  id: "rule1",
  name: "Хочу",
  accountId: "acc-1",
  keywords: ["хочу"],
  dmMessage: "Привет! Ответьте «+», пришлю ссылку",
  repeatPolicy: { mode: "every_comment", cooldownHours: 24 },
  ...over,
});

function setup(opts: { cacheable?: boolean; rules?: () => CommentAutomation[] } = {}) {
  const db = fakeDb({ unique: { zernio_logs: [["bot_id", "event_id"]] } });
  db.tables.app_settings = [
    {
      bot_id: BOT,
      key: "ig_comment_automations_meta",
      value: JSON.stringify({
        rule1: {
          twoStepDm: true,
          secondDmMessage: "Держите материалы",
          replyPrompt: "",
          repeatPolicySetAt: "ok",
        },
      }),
    },
  ];
  db.tables.bot_users = [
    { bot_id: BOT, platform: "instagram", username: "anya", zernio_conversation_id: "conv-1" },
    { bot_id: BOT, platform: "instagram", username: "boris", zernio_conversation_id: "conv-2" },
  ];
  db.tables.zernio_logs = [];
  const ctx = {
    tenant: {
      id: BOT,
      settings: {
        served_by: "v2",
        zernio: { profile_id: "p-1", accounts: [{ id: "acc-1", platform: "instagram" }] },
        telegram: { username: "platform_default_bot" },
      },
      modules: { instagram: true },
    },
    db,
  } as unknown as TenantContext;
  const list = vi.fn(async () => (opts.rules ?? (() => [rule()]))());
  const update = vi.fn(async (id: string) => ({ id }) as CommentAutomation);
  const inbox = vi.fn(async () => ({ ok: true }));
  const api = { list, update, inbox } as unknown as AutomationApi;
  if (opts.cacheable !== false) markCacheable(api);
  const rev = () => db.tables.app_settings!.find((r) => r.key === AUTOMATIONS_REV_KEY)?.value;
  return { ctx, api, list, update, inbox, db, rev };
}

let now = 1_000_000;
beforeEach(() => {
  resetAutomationsCacheForTests();
  now = 1_000_000;
  vi.spyOn(AUTOMATIONS_CACHE, "now").mockImplementation(() => now);
});
afterEach(() => vi.restoreAllMocks());

describe("кеш списка правил Zernio", () => {
  it("второе чтение за минуту не идёт в Zernio, правила те же", async () => {
    const { ctx, api, list } = setup();
    const first = await listAutomations(ctx, api);
    now += 59_000;
    const second = await listAutomations(ctx, api);
    expect(list).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);
    expect(second[0]?.secondDmMessage).toBe("Держите материалы");
  });

  it("через минуту список читается у Zernio заново", async () => {
    const { ctx, api, list } = setup();
    await listAutomations(ctx, api);
    now += 60_000;
    await listAutomations(ctx, api);
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("мета продавца читается из базы на каждом чтении, не из кеша", async () => {
    const { ctx, api, db, list } = setup();
    await listAutomations(ctx, api);
    db.tables.app_settings![0]!.value = JSON.stringify({
      rule1: { twoStepDm: true, secondDmMessage: "Новый текст", replyPrompt: "" },
    });
    const rules = await listAutomations(ctx, api);
    expect(list).toHaveBeenCalledTimes(1);
    expect(rules[0]?.secondDmMessage).toBe("Новый текст");
  });

  it("включение или выключение правила сбрасывает кеш и меняет версию правил в базе", async () => {
    const { ctx, api, list, update, rev } = setup();
    await listAutomations(ctx, api);
    expect(rev()).toBeUndefined();
    expect(await toggleAutomation(ctx, "rule1", false, api)).toBe(true);
    expect(update).toHaveBeenCalledWith("rule1", { isActive: false });
    const after = rev();
    expect(after).toEqual(expect.any(String));
    await listAutomations(ctx, api);
    // toggle сам читает список (ownedAutomation) из кеша, после правки — новое чтение.
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("правку в другом экземпляре видно сразу: другая версия в базе — список читается заново", async () => {
    const { ctx, api, db, list } = setup();
    await listAutomations(ctx, api);
    db.tables.app_settings!.push({ bot_id: BOT, key: AUTOMATIONS_REV_KEY, value: "other-1" });
    await listAutomations(ctx, api);
    expect(list).toHaveBeenCalledTimes(2);
    await listAutomations(ctx, api);
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("неудачное чтение (429) не кешируется: следующее идёт в Zernio", async () => {
    let fail = true;
    const { ctx, api, list } = setup({
      rules: () => {
        if (fail) throw new Error("Zernio 429: rate limit");
        return [rule()];
      },
    });
    await expect(listAutomations(ctx, api)).rejects.toThrow("429");
    fail = false;
    expect(await listAutomations(ctx, api)).toHaveLength(1);
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("одновременные чтения ждут один запрос к Zernio", async () => {
    const { ctx, api, list } = setup();
    await Promise.all([1, 2, 3, 4, 5].map(() => listAutomations(ctx, api)));
    expect(list).toHaveBeenCalledTimes(1);
  });

  it("подставной клиент без markCacheable читается каждый раз, как раньше", async () => {
    const { ctx, api, list } = setup({ cacheable: false });
    await listAutomations(ctx, api);
    await listAutomations(ctx, api);
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("правило, приведённое при чтении (PATCH у Zernio), сбрасывает кеш и меняет версию правил", async () => {
    let zernioHasPolicy = false;
    const { ctx, api, db, list, update, rev } = setup({
      rules: () => [
        rule({
          repeatPolicy: zernioHasPolicy ? { mode: "every_comment", cooldownHours: 24 } : undefined,
        }),
      ],
    });
    // Без отметки о повторе в мете — правилу ставится «раз в сутки» при чтении.
    db.tables.app_settings![0]!.value = JSON.stringify({
      rule1: { twoStepDm: true, secondDmMessage: "Держите материалы", replyPrompt: "" },
    });
    update.mockImplementation(async (id: string) => {
      zernioHasPolicy = true;
      return { id } as CommentAutomation;
    });
    await listAutomations(ctx, api);
    expect(update).toHaveBeenCalledWith("rule1", {
      repeatPolicy: { mode: "every_comment", cooldownHours: 24 },
    });
    expect(rev()).toEqual(expect.any(String));
    const rules = await listAutomations(ctx, api);
    expect(list).toHaveBeenCalledTimes(2);
    expect(rules[0]?.repeatPolicy).toEqual({ mode: "every_comment", cooldownHours: 24 });
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("два комментария подряд: правила у Zernio читаются один раз, оба покупателя получают второе сообщение", async () => {
    const { ctx, api, list, inbox } = setup();
    const comment = (id: string, username: string) => ({
      account: { id: "acc-1" },
      comment: { id, text: "Хочу!", author: { id: `u-${id}`, username } },
    });
    const a = await handleCommentReceived(ctx, comment("c-1", "anya"), api, { delayMs: 0 });
    const b = await handleCommentReceived(ctx, comment("c-2", "boris"), api, { delayMs: 0 });
    expect(a.note).toBe("второе сообщение @anya");
    expect(b.note).toBe("второе сообщение @boris");
    expect(inbox).toHaveBeenCalledTimes(2);
    expect(list).toHaveBeenCalledTimes(1);
  });
});
