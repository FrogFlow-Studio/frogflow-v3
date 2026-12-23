import { describe, expect, it } from "vitest";
import { fakeDb } from "../../../tests/fake-db";
import type { TenantContext } from "@/core/tenant/resolve.server";
import {
  addUnknownStory,
  listUnknownStories,
  parseUnknownStories,
  recordUnknownStory,
  UNKNOWN_STORIES_KEY,
} from "./unknown-stories";
import { STORY_TAGS_KEY } from "./story-tags";

const at = (d: number) => new Date(Date.UTC(2026, 11, d, 10));
const ask = (id: string, who: string, text = "Цена?", d = 20) => ({
  id,
  url: "https://cdn.test/s.mp4",
  who,
  text,
  at: at(d),
});

describe("публикации, которые консультант не узнал", () => {
  it("считает людей, а не сообщения, и помнит последний вопрос", () => {
    let list = addUnknownStory([], ask("s1", "@a"));
    list = addUnknownStory(list, ask("s1", "@a", "Ну что?"));
    list = addUnknownStory(list, ask("s1", "@b", "Сколько стоит набор?", 21));
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: "s1",
      people: ["@a", "@b"],
      lastText: "Сколько стоит набор?",
    });
  });

  it("одни эмодзи — не вопрос о цене: не записываем", () => {
    expect(addUnknownStory([], ask("s1", "@a", "🔥"))).toEqual([]);
  });

  it("запись без покупателя (23.12 сюда попала пометка для модели) не показывается", async () => {
    const db = fakeDb();
    db.tables.app_settings = [];
    const ctx = { tenant: { id: "b1" }, db } as unknown as TenantContext;
    await recordUnknownStory(ctx, ask("s1", "", "[Это комментарий под публикацией"));
    expect(await listUnknownStories(ctx, at(22))).toEqual([]);
  });

  it("битое значение — пустой список, а не падение", () => {
    expect(parseUnknownStories("{oops")).toEqual([]);
    expect(parseUnknownStories('[{"id":1}]')).toEqual([]);
  });

  it("отмеченная продавцом сторис из списка уходит; больше людей — выше; старше 14 дней — не показываем", async () => {
    const db = fakeDb();
    db.tables.app_settings = [];
    const ctx = { tenant: { id: "b1" }, db } as unknown as TenantContext;
    await recordUnknownStory(ctx, ask("one", "@a"));
    await recordUnknownStory(ctx, ask("two", "@a"));
    await recordUnknownStory(ctx, ask("two", "@b"));
    await recordUnknownStory(ctx, ask("tagged", "@c"));
    await recordUnknownStory(ctx, ask("old", "@d", "Цена?", 1));
    expect(db.tables.app_settings!.some((r) => r.key === UNKNOWN_STORIES_KEY)).toBe(true);
    db.tables.app_settings!.push({
      bot_id: "b1",
      key: STORY_TAGS_KEY,
      value: JSON.stringify([{ id: "st1", story_id: "tagged", product_name: "Халат" }]),
    });
    expect((await listUnknownStories(ctx, at(22))).map((s) => s.id)).toEqual(["two", "one"]);
  });
});
