import type { TenantContext } from "@/core/tenant/resolve.server";
import { getSetting, updateSettingStamped } from "@/core/settings/settings";
import { findStoryTag, listStoryTags } from "./story-tags";

/**
 * Публикации, товаров которых консультант не знает. BOVI 16–23.12: восемь из
 * десяти переспросов «что на сторис?» пришлись на две сторис — их видео модель
 * не видит, а продавец не знал, что их надо отметить. Список показывает панель:
 * «про эту сторис спросили пятеро — отметьте товар».
 */
export const UNKNOWN_STORIES_KEY = "consultant_unknown_stories_json";
/** Сторис живёт сутки, вопросы по ней — несколько дней. */
const FRESH_MS = 14 * 24 * 3600_000;
const MAX = 20;
const PEOPLE_MAX = 50;

export type UnknownStory = {
  id: string;
  /** Адрес медиа на CDN Meta: живёт недолго, открыть можно не всегда. */
  url: string | null;
  people: string[];
  lastText: string;
  lastAt: string;
};
export type UnknownStoryAsk = {
  id: string;
  url: string | null;
  who: string;
  text: string;
  at: Date;
};

export function parseUnknownStories(raw: string | null | undefined): UnknownStory[] {
  try {
    const arr = JSON.parse(raw || "[]") as unknown;
    if (!Array.isArray(arr)) return [];
    return arr.filter(
      (s): s is UnknownStory =>
        Boolean(s) &&
        typeof s === "object" &&
        typeof (s as UnknownStory).id === "string" &&
        typeof (s as UnknownStory).lastAt === "string" &&
        typeof (s as UnknownStory).lastText === "string" &&
        Array.isArray((s as UnknownStory).people),
    );
  } catch {
    return [];
  }
}

/** Вопрос по публикации — в список; одни эмодзи вопросом не считаются. */
export function addUnknownStory(list: UnknownStory[], ask: UnknownStoryAsk): UnknownStory[] {
  if (!/[\p{L}\p{N}]/u.test(ask.text)) return list;
  const prev = list.find((s) => s.id === ask.id);
  const people = prev?.people ?? [];
  const next: UnknownStory = {
    id: ask.id,
    url: ask.url ?? prev?.url ?? null,
    people: ask.who && !people.includes(ask.who) ? [...people, ask.who].slice(-PEOPLE_MAX) : people,
    lastText: ask.text.trim().slice(0, 150),
    lastAt: ask.at.toISOString(),
  };
  return [next, ...list.filter((s) => s.id !== ask.id)].slice(0, MAX);
}

/** Записать вопрос. Сбой записи ответу покупателю не мешает. */
export async function recordUnknownStory(ctx: TenantContext, ask: UnknownStoryAsk): Promise<void> {
  await updateSettingStamped(ctx, UNKNOWN_STORIES_KEY, (raw) => {
    const list = parseUnknownStories(raw);
    const next = addUnknownStory(list, ask);
    return next === list ? null : JSON.stringify(next);
  }).catch((e: unknown) =>
    console.error(`[consultant:${ctx.tenant.id}] неизвестная публикация не записана`, e),
  );
}

/** Что ещё не отмечено: где больше людей спросило — первым. */
export async function listUnknownStories(
  ctx: TenantContext,
  now = new Date(),
): Promise<UnknownStory[]> {
  const [raw, tags] = await Promise.all([getSetting(ctx, UNKNOWN_STORIES_KEY), listStoryTags(ctx)]);
  return parseUnknownStories(raw)
    .filter((s) => s.people.length > 0)
    .filter((s) => now.getTime() - Date.parse(s.lastAt) < FRESH_MS)
    .filter((s) => !findStoryTag(tags, s.id, null))
    .sort((a, b) => b.people.length - a.people.length || b.lastAt.localeCompare(a.lastAt));
}
