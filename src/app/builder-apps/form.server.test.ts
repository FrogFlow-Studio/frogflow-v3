import { describe, expect, it, vi } from "vitest";
import { simChat } from "@/core/builder/sim/chat";
import { MemoryStore } from "@/core/builder/sim/memory";
import type { BotSpec } from "@/core/builder/spec";
import { signInitData } from "@/core/storefront/init-data";
import type { TenantContext } from "@/core/tenant/resolve.server";

const h = vi.hoisted(() => ({ store: null as unknown, spec: null as unknown }));
vi.mock("@/core/builder/store.server", () => ({ builderStore: () => h.store }));
vi.mock("@/core/builder/live.server", () => ({ loadSpec: async () => h.spec }));

const { formLayout } = await import("./form.server");

const TOKEN = "123:TEST";
// 23:30 по UTC — у владельца в Алматы уже следующий день.
const NOW = new Date("2026-11-09T23:30:00Z");
const ru = (s: string) => ({ ru: s });

const spec = {
  specVersion: 1,
  bot: { name: "Анкета", languages: ["ru"], defaultLanguage: "ru" },
  tables: {},
  start: "form",
  steps: {
    form: { type: "form", text: ru("Анкета"), next: "name" },
    name: { type: "ask", text: ru("**Имя**"), input: "text", saveAs: "name", next: "mail" },
    mail: {
      type: "ask",
      text: ru("Почта, {name|гость}"),
      input: "email",
      saveAs: "mail",
      known: true,
      next: "day",
    },
    day: {
      type: "ask",
      text: ru("Когда?"),
      input: "date",
      check: { min: 0 },
      error: ru("Только будущее"),
      skip: true,
      saveAs: "day",
      next: "photo",
    },
    photo: { type: "ask", text: ru("Фото"), input: "photo", saveAs: "photo", next: "done" },
    done: { type: "end", text: ru("Готово") },
  },
} as unknown as BotSpec;

async function setup(settings: Record<string, unknown> = {}) {
  const store = new MemoryStore();
  h.store = store;
  h.spec = spec;
  const chat = simChat(spec, { store, chatId: "42", now: () => NOW });
  await chat.command("start");
  const ctx = {
    timezone: "Asia/Almaty",
    tenant: {
      id: "b",
      settings: { served_by: "v2", builder_on: true, builder: { live_version: 1 }, ...settings },
      telegramTokenEnc: "enc",
    },
    secrets: { telegramToken: () => TOKEN },
  } as unknown as TenantContext;
  return { ctx, chat, store };
}
const initData = (id: number) =>
  signInitData(
    { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id }) },
    TOKEN,
  );

describe("анкета на странице внутри чата", () => {
  it("показывает вопросы своего шага без разметки, до первого, что бывает только в чате", async () => {
    const { ctx } = await setup();
    const r = await formLayout(ctx, initData(42), NOW);
    expect(r).toMatchObject({ ok: true, today: "2026-11-10", lang: "ru" });
    if (!r.ok) return;
    expect(r.questions.map((q) => [q.id, q.text, q.error])).toEqual([
      ["name", "Имя", null],
      ["mail", "Почта, гость", null],
      ["day", "Когда?", "Только будущее"],
    ]);
    expect(r.questions[2]!.step).toMatchObject({ check: { min: 0 }, skip: true });
  });

  it("известное не спрашивает", async () => {
    const { ctx, store } = await setup();
    const conv = (await store.getConversation("42"))!;
    conv.vars.mail = "a@b.kz";
    await store.saveConversation(conv, conv.rev);
    const r = await formLayout(ctx, initData(42), NOW);
    expect(r.ok && r.questions.map((q) => q.id)).toEqual(["name", "day"]);
  });

  it("гостю на другом шаге, без подписи и у выключенного бота анкеты нет", async () => {
    const { ctx, chat } = await setup();
    expect(await formLayout(ctx, initData(7), NOW)).toEqual({ ok: false, reason: "unknown" });
    expect(await formLayout(ctx, "user=1&hash=bad", NOW)).toMatchObject({ reason: "auth" });
    await chat.send("Ответить в чате");
    expect(await formLayout(ctx, initData(42), NOW)).toEqual({ ok: false, reason: "unknown" });
    for (const s of [{ served_by: "v1" }, { builder_on: false }, { builder: {} }]) {
      const other = await setup(s);
      expect(await formLayout(other.ctx, initData(42), NOW)).toEqual({ ok: false, reason: "off" });
    }
  });
});
