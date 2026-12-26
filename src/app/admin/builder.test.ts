import { utcOffset } from "@/core/builder/engine/clock";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb } from "../../../tests/fake-db";
import { salonSpec } from "@/core/builder/build/example";
import type { AskModel, BuilderReply } from "@/core/builder/build/model.server";
import { BUILDER_DRAFT_KEY, BUSY_MS, readDraft } from "@/core/builder/build/draft.server";
import type { ModelRequest } from "@/core/builder/build/machine";
import { takeClip } from "@/core/builder/build/copy";
import type { TenantContext } from "@/core/tenant/resolve.server";

/**
 * «Свой бот» целиком, кроме самой модели: вместо неё записанные ответы, живых запросов нет.
 */
const h = vi.hoisted(() => ({
  owner: [] as unknown[],
  db: null as unknown,
  expiresAt: "2099-01-01T00:00:00Z" as string | null,
  webhook: 0,
}));
vi.mock("@/core/db/client.server", () => ({ serviceDb: () => h.db }));
vi.mock("@/core/ai/client.server", () => ({ platformAiKey: () => "test-key" }));
vi.mock("@/app/operator/billing-payments.server", () => ({
  subscriptionExpiresAt: async () => h.expiresAt,
}));
vi.mock("./customer-notify.server", () => ({ api: () => "api" }));
vi.mock("@/channels/telegram/builder/handle.server", () => ({
  builderOwnerAction: async (_ctx: unknown, _api: unknown, ...rest: unknown[]) => {
    h.owner.push(rest);
    return "ок";
  },
}));
vi.mock("@/channels/telegram/webhook-setup.server", () => ({
  ensureTelegramWebhook: async () => {
    h.webhook++;
    return { ok: true, url: null, pending: 0 };
  },
}));

const {
  advanceBuilder,
  answerBuilder,
  askEdit,
  builderState,
  cancelBuilder,
  describeBot,
  editByHand,
  publishBuilder,
  renewChecks,
  rollbackBuilder,
  startTemplate,
  undoBuilder,
} = await import("./builder.server");
const { builderCsv, builderRows, builderTables, confirmTransfer } =
  await import("./builder-tables.server");

const BOT = "11111111-1111-1111-1111-111111111111";

interface Version {
  version: number;
  spec: unknown;
}

function setup(settings: Record<string, unknown> = {}) {
  const db = fakeDb({ unique: { app_settings: [["bot_id", "key"]] } });
  const all = { served_by: "v2", builder_on: true, ...settings };
  db.tables.app_settings = [
    {
      bot_id: BOT,
      key: "ai_balance",
      value: JSON.stringify({ usd: 5, low: false, empty: false }),
      updated_at: "2026-12-25T00:00:00.000Z",
    },
  ];
  db.tables.zernio_logs = [];
  db.tables.bots = [{ id: BOT, settings: { ...all, rev: 1 } }];
  // Раздел builder: те же вызовы, что у настоящей базы, её саму проверяет store-db.test.ts.
  const builder = fakeDb();
  builder.tables.versions = [];
  builder.tables.records = [];
  builder.tables.conversations = [];
  for (const t of ["jobs", "claims", "seqs"]) builder.tables[t] = [];
  const versions = () => builder.tables.versions as unknown as Version[];
  Object.assign(db, {
    schema: () => ({
      from: builder.from,
      rpc: async (_: string, a: { p_bot: string; p_spec: unknown }) => {
        const version = versions().length + 1;
        builder.tables.versions!.push({ bot_id: a.p_bot, version, spec: a.p_spec });
        return { data: version, error: null };
      },
    }),
  });
  h.db = db;
  const ctx = {
    db,
    timezone: "Asia/Almaty",
    tenant: {
      id: BOT,
      name: "Салон",
      settings: all,
      modules: {},
      status: "active",
      ownerTelegramId: 42,
    },
  } as unknown as TenantContext;
  const setting = (key: string) =>
    JSON.parse(String(db.tables.app_settings!.find((r) => r.key === key)?.value ?? "null"));
  return {
    ctx,
    versions,
    records: builder.tables.records!,
    conversations: builder.tables.conversations!,
    stored: (table: string) => builder.tables[table]!,
    settings: () => db.tables.bots![0]!.settings,
    usd: () => (setting("ai_balance") as { usd: number }).usd,
    setUsd: (usd: number) => {
      db.tables.app_settings!.find((r) => r.key === "ai_balance")!.value = JSON.stringify({
        usd,
        low: false,
        empty: false,
      });
    },
    live: () =>
      (db.tables.bots![0]!.settings as { builder?: { live_version: number | null } }).builder
        ?.live_version,
    saved: () => setting(BUILDER_DRAFT_KEY) as { busy: unknown },
    setSaved: (v: unknown) => {
      db.tables.app_settings!.find((r) => r.key === BUILDER_DRAFT_KEY)!.value = JSON.stringify(v);
    },
  };
}

/** Записанные ответы модели по 0,05 $. */
function script(...answers: unknown[]): AskModel & { asked: ModelRequest[] } {
  const asked: ModelRequest[] = [];
  return Object.assign(
    async (req: ModelRequest): Promise<BuilderReply | "busy"> => {
      asked.push(req);
      // Настоящая модель думает секунды: параллельные вызовы успевают увидеть занятость.
      await new Promise((r) => setTimeout(r, 50));
      const a = answers.shift();
      if (a === undefined) throw new Error("лишний вызов модели");
      if (a === "busy") return "busy";
      return { text: JSON.stringify(a), stop: "end_turn", apiUsd: 0.05 };
    },
    { asked },
  );
}
const scenario = {
  name: "Заявка",
  steps: [
    { do: "command", value: "start" },
    { do: "press", value: "Записаться" },
    { do: "press_first" },
    { do: "send", value: "Асель" },
    { do: "send", value: "+77011234567", expect_owner: "Асель" },
  ],
};
const farewell = (ru: string) => ({
  patch: { steps: { done: { type: "end", text: { ru, kk: "Рахмет!" } } } },
  scenarios: [],
});
const draftOf = async (ctx: TenantContext) => (await builderState(ctx)).draft!;

async function build(ctx: TenantContext) {
  await describeBot(ctx, "Запись в салон красоты");
  const ask = script({ questions: [] }, salonSpec(), { scenarios: [scenario] });
  for (let i = 0; i < 3; i++) expect(await advanceBuilder(ctx, ask)).toBe("ok");
  const d = await draftOf(ctx);
  expect(d.phase).toBe("ready");
  return d.id;
}

beforeEach(() => {
  h.expiresAt = "2099-01-01T00:00:00Z";
  h.webhook = 0;
});

describe("доступ", () => {
  it("раздел закрыт без служебного ключа и клиенту прежней платформы", async () => {
    await expect(builderState(setup({ builder_on: undefined }).ctx)).rejects.toMatchObject({
      key: "err.builder.off",
    });
    await expect(publishBuilder(setup({ served_by: "v1" }).ctx, "x", "a")).rejects.toThrow();
  });

  it("на бесплатной неделе ИИ закрыт и ничего не тратит, с подпиской открывается сразу", async () => {
    const s = setup({ billing: { trial_until: "2099-01-08" } });
    h.expiresAt = "2099-01-08T00:00:00Z";
    expect(await describeBot(s.ctx, "Запись в салон")).toBe("trial");
    expect((await builderState(s.ctx)).ai).toBe("trial");
    h.expiresAt = "2099-02-08T00:00:00Z";
    expect(await describeBot(s.ctx, "Запись в салон")).toBe("ok");
    h.expiresAt = "2099-01-08T00:00:00Z";
    const ask = script({ questions: [] });
    expect(await advanceBuilder(s.ctx, ask)).toBe("trial");
    expect(ask.asked).toHaveLength(0);
    expect(s.usd()).toBe(5);
  });
});

describe("без ИИ", () => {
  const trial = () => {
    h.expiresAt = "2099-01-08T00:00:00Z";
    return setup({ billing: { trial_until: "2099-01-08" } });
  };
  const patchText = (spec: string, from: RegExp, to: string) => {
    const before = JSON.parse(spec);
    const after = JSON.parse(spec.replace(from, to));
    return { steps: after.steps, tables: after.tables, bot: before.bot };
  };

  it("готовый бот на бесплатной неделе: правится, заполняется и запускается, ИИ не тронут", async () => {
    const s = trial();
    expect(await startTemplate(s.ctx, "tickets")).toBe("ok");
    let d = await draftOf(s.ctx);
    expect(d.phase).toBe("ready");
    expect(d.checks.every((c) => c.ok)).toBe(true);
    expect(d.blanks.steps).toEqual(["pay", "place"]);
    expect(d.blanks.tables).toEqual(["events"]);
    expect(await publishBuilder(s.ctx, d.id, "a")).toEqual({ ok: false, reason: "blanks" });

    const patch = patchText(d.spec!, /‹[^›]*›/g, "Арт 1, 12 января");
    expect(await editByHand(s.ctx, d.id, d.hash!, patch)).toMatchObject({ result: "ok" });
    d = await draftOf(s.ctx);
    expect(d.checks.filter((c) => !c.ok)).toEqual([]);
    expect(await publishBuilder(s.ctx, d.id, "a")).toMatchObject({ ok: true, version: 1 });
    expect(s.usd()).toBe(5);
  });

  it("правка чужого описания не применяется, битая отклоняется с причиной", async () => {
    const s = trial();
    await startTemplate(s.ctx, "survey");
    const d = await draftOf(s.ctx);
    expect(await editByHand(s.ctx, d.id, "прежний", { steps: { human: null } })).toEqual({
      result: "stale",
    });
    expect(await editByHand(s.ctx, d.id, d.hash!, { steps: { done: null } })).toMatchObject({
      result: "invalid",
      issues: [{ code: "unknown_step" }, { code: "unknown_step" }],
    });
    expect((await draftOf(s.ctx)).hash).toBe(d.hash);
  });

  it("две вкладки правят разом: применяется одна правка", async () => {
    const s = trial();
    await startTemplate(s.ctx, "survey");
    const d = await draftOf(s.ctx);
    const edit = (to: string) => editByHand(s.ctx, d.id, d.hash!, patchText(d.spec!, /Начать/, to));
    const r = (await Promise.all([edit("Поехали"), edit("Давайте")])).map((x) => x.result);
    expect(r.filter((x) => x === "ok")).toHaveLength(1);
  });

  it("недостижимый шаг сохраняется, но запуск его не пропускает", async () => {
    const s = trial();
    await startTemplate(s.ctx, "survey");
    const d = await draftOf(s.ctx);
    const text = { ru: "Пока", kk: "Сау" };
    await editByHand(s.ctx, d.id, d.hash!, { steps: { lost: { type: "end", text } } });
    expect((await draftOf(s.ctx)).lost).toEqual(["lost"]);
    expect(await publishBuilder(s.ctx, d.id, "a")).toEqual({ ok: false, reason: "lost" });
  });

  it("проверки собранного ИИ бота составляются заново, когда шаг убрали", async () => {
    const s = setup();
    const id = await build(s.ctx);
    let d = await draftOf(s.ctx);
    const spec = JSON.parse(d.spec!);
    spec.steps.hello.buttons.shift();
    spec.steps.hello.buttons[0].text.ru = "Помощь";
    spec.steps.hello.next = "choose_service";
    expect(await editByHand(s.ctx, id, d.hash!, { steps: spec.steps })).toMatchObject({
      result: "ok",
    });
    d = await draftOf(s.ctx);
    expect(d.checks.every((c) => c.ok)).toBe(false);
    expect(await publishBuilder(s.ctx, id, "a")).toEqual({ ok: false, reason: "checks" });
    expect(await renewChecks(s.ctx, id)).toBe("ok");
    expect((await draftOf(s.ctx)).checks.every((c) => c.ok)).toBe(true);
  });

  it("часовой пояс магазина становится смещением", () => {
    const winter = new Date("2026-12-25T00:00:00Z");
    expect(utcOffset("Asia/Almaty", winter)).toBe("+05:00");
    expect(utcOffset("UTC", winter)).toBe("+00:00");
  });
});

describe("удобство сборки", () => {
  const comfort = () => import("./builder-comfort.server");
  const template = async (settings: Record<string, unknown> = {}) => {
    const s = setup({ telegram: { username: "demo_bot" }, ...settings });
    Object.assign(s.ctx.tenant, { telegramTokenEnc: "x" });
    await startTemplate(s.ctx, "survey");
    return s;
  };
  /** Настройки магазина, какими их увидит следующий запрос. */
  const fresh = (s: ReturnType<typeof setup>): TenantContext => ({
    ...s.ctx,
    tenant: { ...s.ctx.tenant, settings: s.settings() as never },
  });

  it("проверочная ссылка: открывается, новая отменяет прежнюю, закрытая не работает", async () => {
    const { closeTest, openTest, testLink } = await comfort();
    const s = await template();
    expect(testLink(s.ctx)).toBeNull();
    expect(await openTest(s.ctx)).toEqual({ ok: true, telegram: true });
    const first = testLink(fresh(s))!;
    expect(first.url).toMatch(/^https:\/\/t\.me\/demo_bot\?start=[A-Za-z0-9_-]{1,64}$/);
    const hours = (Date.parse(first.until) - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(23.9);
    expect(hours).toBeLessThanOrEqual(24);
    await openTest(s.ctx);
    expect(testLink(fresh(s))!.url).not.toBe(first.url);
    await closeTest(s.ctx);
    expect(testLink(fresh(s))).toBeNull();
  });

  it("закрытая проба стирает только свои строки, настоящие клиенты остаются", async () => {
    const { closeTest } = await comfort();
    const s = await template();
    s.conversations.push(
      { bot_id: BOT, chat_id: "test:555" },
      { bot_id: BOT, chat_id: "555" },
      { bot_id: "другой", chat_id: "test:1" },
    );
    s.records.push(
      { id: 1, bot_id: BOT, table_key: "test:answers", data: {} },
      { id: 2, bot_id: BOT, table_key: "answers", data: {} },
    );
    await closeTest(s.ctx);
    expect(s.stored("conversations").map((r) => r.chat_id)).toEqual(["555", "test:1"]);
    expect(s.stored("records").map((r) => r.id)).toEqual([2]);
  });

  it("без черновика и без бота ссылки нет, и сказано почему", async () => {
    const { openTest } = await comfort();
    const bare = setup();
    expect(await openTest(bare.ctx)).toEqual({ ok: false, reason: "no_telegram" });
    const s = setup({ telegram: { username: "demo_bot" } });
    Object.assign(s.ctx.tenant, { telegramTokenEnc: "x" });
    expect(await openTest(s.ctx)).toEqual({ ok: false, reason: "no_draft" });
  });

  it("описание версии отдаётся только своё и существующее", async () => {
    const { versionSpec } = await comfort();
    const s = await template();
    s.versions().push({ version: 1, spec: salonSpec(), bot_id: BOT } as never);
    expect(JSON.parse((await versionSpec(s.ctx, 1))!).bot).toEqual(salonSpec().bot);
    expect(await versionSpec(s.ctx, 7)).toBeNull();
  });

  it("библиотека: сохраняет, отказывает битому и лишнему, удаляет", async () => {
    const { deleteClip, MAX_LIBRARY, readLibrary, saveClip } = await comfort();
    const s = await template();
    const spec = JSON.parse((await draftOf(s.ctx)).spec!);
    const clip = takeClip(spec, "mark", {
      branch: true,
      from: "d",
      shop: "чужой",
      title: "Кусок",
    })!;
    const raw = JSON.stringify(clip);
    expect(await saveClip(s.ctx, "Оценка", raw)).toBe("ok");
    expect(await saveClip(s.ctx, "Мусор", "{")).toBe("bad");
    expect(await saveClip(s.ctx, "Мусор", JSON.stringify({ steps: {} }))).toBe("bad");
    const [one] = await readLibrary(s.ctx);
    expect(one).toMatchObject({ title: "Оценка", steps: Object.keys(clip.steps).length });
    // Магазин в куске ставит сервер, а не браузер.
    expect(JSON.parse(one!.clip!).shop).toBe(BOT);
    for (let i = 1; i < MAX_LIBRARY; i++) expect(await saveClip(s.ctx, `К${i}`, raw)).toBe("ok");
    expect(await saveClip(s.ctx, "Лишний", raw)).toBe("full");
    await deleteClip(s.ctx, one!.id);
    expect(await readLibrary(s.ctx)).toHaveLength(MAX_LIBRARY - 1);
  });

  it("два сохранения в библиотеку разом: ни одно не потерялось", async () => {
    const { readLibrary, saveClip } = await comfort();
    const s = await template();
    const spec = JSON.parse((await draftOf(s.ctx)).spec!);
    const raw = JSON.stringify(
      takeClip(spec, "mark", { branch: false, from: "d", shop: BOT, title: "Кусок" }),
    );
    expect(await Promise.all([saveClip(s.ctx, "А", raw), saveClip(s.ctx, "Б", raw)])).toEqual([
      "ok",
      "ok",
    ]);
    expect((await readLibrary(s.ctx)).map((x) => x.title).sort()).toEqual(["А", "Б"]);
  });

  it("сохранение отвечает новым номером правки, и он растёт", async () => {
    const s = await template();
    const d = await draftOf(s.ctx);
    const spec = JSON.parse(d.spec!);
    spec.steps.done.text.ru = "Пока!";
    const r = await editByHand(s.ctx, d.id, d.hash!, { steps: { done: spec.steps.done } });
    const now = await draftOf(s.ctx);
    expect(r).toEqual({ result: "ok", hash: now.hash, rev: now.rev });
    expect(now.rev).toBeGreaterThan(d.rev);
  });
});

describe("таблицы", () => {
  const live = async () => {
    const s = setup({ builder: { live_version: 1 } });
    s.versions().push({ version: 1, spec: salonSpec(), bot_id: BOT } as never);
    Object.assign(s.ctx.tenant, { telegramTokenEnc: "x" });
    for (let i = 1; i <= 60; i++)
      s.records.push({
        id: i,
        bot_id: BOT,
        table_key: "requests",
        data: { service: "Стрижка", name: `=К${i}`, phone: "+7701", chat_id: "555" },
        created_at: "2026-12-25T06:00:00Z",
      });
    return s;
  };

  it("показывает только то, что пишет бот, страницами и без служебных полей", async () => {
    const s = await live();
    s.conversations.push(
      { bot_id: BOT, chat_id: "555" },
      { bot_id: BOT, chat_id: "556" },
      { bot_id: "другой", chat_id: "1" },
    );
    const { tables, people } = await builderTables(s.ctx);
    expect(tables.map((t) => [t.key, t.count])).toEqual([["requests", 60]]);
    expect(people).toBe(2);
    const first = await builderRows(s.ctx, "requests");
    expect(first).toMatchObject({ more: true, rows: { length: 50 } });
    expect(first.rows[0]).toMatchObject({ id: 60, cells: { name: "=К60" } });
    expect(JSON.stringify(first)).not.toContain("555");
    const rest = await builderRows(s.ctx, "requests", first.rows.at(-1)!.id);
    expect(rest).toMatchObject({ more: false, rows: { length: 10 } });
  });

  it("Excel получает все строки, формулы обезврежены, время по магазину", async () => {
    const s = await live();
    const { csv, count } = await builderCsv(s.ctx, "requests", (k, l) => l?.ru ?? k);
    expect(count).toBe(60);
    expect(csv).toContain("at;Услуга;Имя;Телефон");
    expect(csv).toContain("2026-12-25 11:00;Стрижка;'=К1;'+7701");
  });

  it("«Деньги пришли» идёт в движок от имени продавца, без запущенного бота не идёт", async () => {
    h.owner = [];
    const s = await live();
    expect(await confirmTransfer(s.ctx, "7", true, "admin:olga")).toBe("ок");
    expect(await confirmTransfer(s.ctx, "8", false, "admin:olga")).toBe("ок");
    expect(h.owner).toEqual([
      [1, "own:paid:7", "admin:olga"],
      [1, "own:no:8", "admin:olga"],
    ]);
    await expect(confirmTransfer(setup().ctx, "7", true, "a")).rejects.toMatchObject({
      key: "err.builder.notLive",
    });
  });
});

describe("сборка", () => {
  it("вопросы, ответы, готовый бот; каждый вызов списан с баланса", async () => {
    const s = setup();
    await describeBot(s.ctx, "Запись в салон красоты");
    const ask = script({ questions: ["Цены?"] }, salonSpec(), { scenarios: [scenario] });
    await advanceBuilder(s.ctx, ask);
    let d = await draftOf(s.ctx);
    expect(d).toMatchObject({ phase: "questions", questions: ["Цены?"] });
    expect(await advanceBuilder(s.ctx, ask)).toBe("idle");
    expect(await answerBuilder(s.ctx, "чужой", ["5000"])).toBe("nothing");
    expect(await answerBuilder(s.ctx, d.id, ["5000"])).toBe("ok");
    await advanceBuilder(s.ctx, ask);
    await advanceBuilder(s.ctx, ask);
    d = await draftOf(s.ctx);
    expect(d.phase).toBe("ready");
    expect(d.checks.every((c) => c.ok)).toBe(true);
    expect(s.usd()).toBeCloseTo(4.85, 5);
  });

  it("две вкладки одновременно: модель вызвана и оплачена один раз", async () => {
    const s = setup();
    await describeBot(s.ctx, "Запись в салон красоты");
    const ask = script({ questions: [] });
    const r = await Promise.all([1, 2, 3].map(() => advanceBuilder(s.ctx, ask)));
    expect(r.filter((x) => x === "ok")).toHaveLength(1);
    expect(r.filter((x) => x === "busy")).toHaveLength(2);
    expect(ask.asked).toHaveLength(1);
    expect(s.usd()).toBeCloseTo(4.95, 5);
  });

  it("не хватает баланса или модель занята: черновик цел, бронь возвращена, можно повторить", async () => {
    const s = setup();
    await describeBot(s.ctx, "Запись в салон красоты");
    s.setUsd(0.01);
    expect(await advanceBuilder(s.ctx, script())).toBe("short");
    s.setUsd(5);
    expect(await advanceBuilder(s.ctx, script("busy"))).toBe("model");
    expect(await advanceBuilder(s.ctx, script())).toBe("model");
    expect(s.usd()).toBe(5);
    expect(s.saved().busy).toBeNull();
    expect(await advanceBuilder(s.ctx, script({ questions: [] }))).toBe("ok");
  });

  it("оборванный вызов держит черновик занятым не дольше срока", async () => {
    const s = setup();
    await describeBot(s.ctx, "Запись в салон красоты");
    const saved = await readDraft(s.ctx);
    const busy = (ms: number) => ({ id: "x", until: new Date(Date.now() + ms).toISOString() });
    s.setSaved({ ...saved, busy: busy(BUSY_MS) });
    expect(await advanceBuilder(s.ctx, script())).toBe("busy");
    s.setSaved({ ...saved, busy: busy(-1) });
    expect(await advanceBuilder(s.ctx, script({ questions: [] }))).toBe("ok");
  });

  it("остановили, пока модель отвечала: её ответ не применяется", async () => {
    const s = setup();
    const id = await build(s.ctx);
    const before = (await draftOf(s.ctx)).spec;
    await askEdit(s.ctx, id, "Попрощайся иначе");
    const r = await advanceBuilder(s.ctx, async () => {
      expect(await cancelBuilder(s.ctx, id)).toBe("ok");
      return { text: JSON.stringify(farewell("Пока!")), stop: "end_turn", apiUsd: 0.05 };
    });
    expect(r).toBe("stale");
    expect(await draftOf(s.ctx)).toMatchObject({ phase: "ready", spec: before, undo: [] });
  });
});

describe("запуск и откат", () => {
  it("запуск один на двойной клик; правка видна клиентам только после нового запуска", async () => {
    const s = setup();
    const id = await build(s.ctx);
    expect(s.live()).toBeUndefined();
    const r = await Promise.all([1, 2].map(() => publishBuilder(s.ctx, id, "admin:a")));
    expect(r.filter((x) => x.ok)).toHaveLength(1);
    expect(await publishBuilder(s.ctx, id, "admin:a")).toMatchObject({ ok: true, version: 1 });
    expect(s.versions()).toHaveLength(1);
    expect(s.live()).toBe(1);

    await askEdit(s.ctx, id, "Попрощайся иначе");
    expect(await publishBuilder(s.ctx, id, "admin:a")).toEqual({ ok: false, reason: "not_ready" });
    await advanceBuilder(s.ctx, script(farewell("Пока!")));
    expect(s.live()).toBe(1);
    expect((await draftOf(s.ctx)).publishedVersion).toBeNull();
    expect(await publishBuilder(s.ctx, id, "admin:a")).toMatchObject({ ok: true, version: 2 });
    expect(s.live()).toBe(2);

    expect(await rollbackBuilder(s.ctx, 7)).toEqual({ ok: false, reason: "no_version" });
    expect(s.live()).toBe(2);
    expect(await rollbackBuilder(s.ctx, 1)).toMatchObject({ ok: true, version: 1 });
    expect(s.live()).toBe(1);
    expect(await rollbackBuilder(s.ctx, null)).toMatchObject({ ok: true, version: null });
    expect(s.live()).toBeNull();
    expect(s.versions()).toHaveLength(2);
  });

  it("бот, чьи разговоры не проходят, не запускается, даже если черновик помечен готовым", async () => {
    const s = setup();
    const id = await build(s.ctx);
    const saved = await readDraft(s.ctx);
    saved.draft!.built!.scenarios[0]!.steps[0] = { do: "command", value: "start", expect: "Алло" };
    s.setSaved(saved);
    expect(await publishBuilder(s.ctx, id, "admin:a")).toEqual({ ok: false, reason: "checks" });
    expect(s.versions()).toHaveLength(0);
    expect(s.live()).toBeUndefined();
    expect(s.saved().busy).toBeNull();
  });

  it("правка отменяется и на бесплатной неделе", async () => {
    const s = setup({ billing: { trial_until: "2098-01-08" } });
    const id = await build(s.ctx);
    const before = (await draftOf(s.ctx)).spec;
    await askEdit(s.ctx, id, "Попрощайся иначе");
    await advanceBuilder(s.ctx, script(farewell("Пока!")));
    expect((await draftOf(s.ctx)).undo).toEqual(["Попрощайся иначе"]);
    h.expiresAt = "2098-01-08T00:00:00Z";
    expect(await undoBuilder(s.ctx, id)).toBe("ok");
    expect((await draftOf(s.ctx)).spec).toBe(before);
  });
});
