/**
 * Кеш списка правил Comment-to-DM (`GET /comment-automations`).
 *
 * Раньше список читался у Zernio на каждый комментарий и каждое сообщение в
 * Direct, и под потоком комментариев Zernio отвечал 429 (лимит общий на весь
 * ключ, на все магазины) — ответ покупателю терялся. Теперь список живёт в
 * памяти экземпляра функции не дольше `ttlMs` и сбрасывается при изменении
 * правил:
 * - в этом экземпляре — сразу (`forgetAutomations`);
 * - в остальных — по версии правил в `app_settings` (ключ
 *   `ig_comment_automations_rev`): её меняет каждое сохранение, удаление,
 *   включение и приведение правила, а чтение сверяет версию с той, под
 *   которой список был закеширован.
 * Правку правила мимо нас (в кабинете Zernio) кеш увидит не позже `ttlMs`.
 *
 * Кешируются только настоящие клиенты Zernio (`markCacheable` в
 * makeAutomationApi): подставные в тестах читаются как раньше, на каждый вызов.
 * Неудачное чтение не кешируется, одновременные промахи ждут один запрос.
 */
import type { CommentAutomation } from "../automations.server";

export const AUTOMATIONS_CACHE = {
  ttlMs: 60_000,
  now: () => Date.now(),
};

/** Ключ версии правил в app_settings клиента. */
export const AUTOMATIONS_REV_KEY = "ig_comment_automations_rev";

type Lister = { list: (profileId?: string) => Promise<CommentAutomation[]> };

type Entry = { at: number; rev: string; rules: Promise<CommentAutomation[]> };

const cacheable = new WeakMap<object, number>();
let nextApiId = 1;
/** tenantId → (api|profile → запись). */
const byTenant = new Map<string, Map<string, Entry>>();

/** Разрешить кеш для этого клиента Zernio (только настоящие клиенты). */
export function markCacheable<T extends object>(api: T): T {
  if (!cacheable.has(api)) cacheable.set(api, nextApiId++);
  return api;
}

/**
 * Список правил профиля: из кеша, если запись моложе `ttlMs` и снята при той
 * же версии правил, иначе — у Zernio.
 */
export function cachedAutomationList(
  tenantId: string,
  rev: string,
  api: Lister,
  profileId: string | undefined,
): Promise<CommentAutomation[]> {
  const apiId = cacheable.get(api);
  if (apiId === undefined) return api.list(profileId);
  let tenant = byTenant.get(tenantId);
  if (!tenant) byTenant.set(tenantId, (tenant = new Map()));
  const key = `${apiId}|${profileId ?? ""}`;
  const now = AUTOMATIONS_CACHE.now();
  const hit = tenant.get(key);
  if (hit && hit.rev === rev && now - hit.at < AUTOMATIONS_CACHE.ttlMs) return hit.rules;
  const rules = api.list(profileId);
  const entry: Entry = { at: now, rev, rules };
  tenant.set(key, entry);
  const own = tenant;
  rules.catch(() => {
    if (own.get(key) === entry) own.delete(key);
  });
  return rules;
}

/** Правила клиента изменились: забыть его закешированные списки в этом экземпляре. */
export function forgetAutomations(tenantId: string): void {
  byTenant.delete(tenantId);
}

/** Новая версия правил для `app_settings` — уникальна между экземплярами. */
export function nextAutomationsRev(): string {
  return `${AUTOMATIONS_CACHE.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Для тестов: пустой кеш. */
export function resetAutomationsCacheForTests(): void {
  byTenant.clear();
}
