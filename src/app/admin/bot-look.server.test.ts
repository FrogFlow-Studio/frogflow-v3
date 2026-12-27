import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb, type FakeDb } from "../../../tests/fake-db";
import { setEnvForTests } from "@/config/env";
import type { Tenant } from "@/core/tenant/types";
import type { BotLook, BotMenu } from "@/core/bot-look/look";

/** «Внешний вид бота»: что видит продавец и что сохраняется в bots.settings.bot_look. */
let db: FakeDb;
vi.mock("@/core/db/client.server", () => ({ serviceDb: () => db, tenantDb: () => db }));

const { botLook, saveBotLook } = await import("./bot-look.server");
const { tenantContext, invalidateTenantDirectory } = await import("@/core/tenant/resolve.server");

const BOT = "00000000-0000-4000-8000-0000000000aa";
type Saved = {
  rev: number;
  slug?: string;
  bot_look?: BotLook;
  bot_texts?: Record<string, unknown>;
};
const settings = () => db.tables.bots![0]!.settings as Saved;
const ctx = (modules: Record<string, boolean> = { multi_language: true }) =>
  tenantContext({
    id: BOT,
    name: "Лавка",
    status: "active",
    vertical: "digital",
    modules,
    archived: false,
    settings: settings(),
  } as unknown as Tenant);
const save = (menu: BotMenu, more: Partial<Parameters<typeof saveBotLook>[1]> = {}) =>
  saveBotLook(ctx(), { languages: ["ru", "kk", "en", "uz"], menu, welcome: {}, ...more });

beforeEach(() => {
  setEnvForTests({});
  invalidateTenantDirectory();
  db = fakeDb();
  db.tables.bots = [
    {
      id: BOT,
      name: "Лавка",
      slug: "lavka",
      settings: { served_by: "v2", rev: 4, slug: "lavka" },
    },
  ];
  db.tables.app_settings = [];
});
afterEach(() => setEnvForTests(undefined));

describe("страница «Внешний вид бота»", () => {
  it("показывает обычное меню на всех языках и приветствие", async () => {
    const v = await botLook(ctx());
    expect(v.multi).toBe(true);
    expect(v.languages).toEqual(["ru", "kk", "en", "uz"]);
    expect(v.rows.ru[0]!.map((c) => c.key)).toEqual(["catalog", "search"]);
    expect(v.rows.kk[0]![0]!.text).not.toBe("");
    expect(v.welcome.standard.ru).toContain("Лавка");
    expect(v.menu).toEqual({});
  });
  it("сохраняет языки, меню и приветствие, чужие настройки на месте", async () => {
    await save(
      { hidden: ["search"], labels: { catalog: { ru: "Духи" } } },
      { languages: ["kk", "ru"], welcome: { ru: "Привет!" } },
    );
    expect(settings()).toMatchObject({
      rev: 5,
      slug: "lavka",
      bot_look: {
        languages: ["kk", "ru"],
        menu: { hidden: ["search"], labels: { catalog: { ru: "Духи" } } },
      },
      bot_texts: { welcome: { telegram: { ru: "Привет!" } } },
    });
  });
  it("переименовали дважды — оба прежних названия помнятся", async () => {
    await save({ labels: { catalog: { ru: "Духи" } } });
    await save({ labels: { catalog: { ru: "Ароматы" } } });
    await save({ labels: { catalog: { ru: "Парфюм" } } });
    expect(settings().bot_look!.menu!.past!.map((x) => x.text)).toEqual(["Ароматы", "Духи"]);
  });
  it("все языки и обычное меню — настройки пустые", async () => {
    await save({ hidden: ["search"] });
    await save({});
    expect(settings().bot_look).toEqual({ languages: null, menu: null });
  });
  it("без «Мультиязычности» сохраняется один язык", async () => {
    await saveBotLook(ctx({}), { languages: ["kk", "ru"], menu: {}, welcome: {} });
    expect(settings().bot_look!.languages).toEqual(["kk"]);
  });
  it("одинаковые названия, пустой список языков и плохая ссылка не сохраняются", async () => {
    await expect(save({ labels: { search: { ru: "📚 Каталог" } } })).rejects.toMatchObject({
      key: "err.botLook.same",
    });
    await expect(save({}, { languages: [] })).rejects.toMatchObject({
      key: "err.botLook.languages",
    });
    await expect(
      save({ own: [{ id: "a", label: { ru: "Сайт" }, text: { ru: "Вот" }, url: "мойсайт" }] }),
    ).rejects.toMatchObject({ key: "err.botLook.url" });
    expect(settings().rev).toBe(4);
  });
});
