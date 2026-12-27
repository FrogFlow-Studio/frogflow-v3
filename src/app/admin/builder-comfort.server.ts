import { randomBytes, randomUUID } from "node:crypto";
import { assertBuilderOn, refreshTelegram } from "./builder.server";
import { Clip } from "@/core/builder/build/copy";
import { readDraft } from "@/core/builder/build/draft.server";
import { builderDb } from "@/core/builder/db";
import { loadSpec } from "@/core/builder/live.server";
import { activeTest, TEST_ARG, TEST_PREFIX } from "@/core/builder/test-chat.server";
import { serviceDb } from "@/core/db/client.server";
import { getSettingStrict, updateSettingStamped } from "@/core/settings/settings";
import { patchTenantSettings, type TenantContext } from "@/core/tenant/resolve.server";
import { serverFailure } from "@/lib/server-failure";

/** Удобство сборки: проверочная ссылка, описание прежней версии и своя библиотека кусков. */

/** Сколько живёт проверочная ссылка. */
export const TEST_HOURS = 24;

/** Ссылка на пробу черновика, если она открыта. */
export function testLink(ctx: TenantContext): { url: string; until: string } | null {
  const t = activeTest(ctx.tenant.settings);
  const name = ctx.tenant.settings.telegram?.username;
  return t && name
    ? { url: `https://t.me/${name}?start=${TEST_ARG}${t.token}`, until: t.until }
    : null;
}

export type OpenTestResult =
  { ok: true; telegram: boolean } | { ok: false; reason: "no_draft" | "no_telegram" };

/** Новая ссылка: прежняя перестаёт работать, записи прошлой пробы стираются. */
export async function openTest(ctx: TenantContext): Promise<OpenTestResult> {
  assertBuilderOn(ctx);
  if (!ctx.tenant.telegramTokenEnc || !ctx.tenant.settings.telegram?.username)
    return { ok: false, reason: "no_telegram" };
  if (!(await readDraft(ctx)).draft?.built) return { ok: false, reason: "no_draft" };
  await patchTenantSettings(ctx.tenant.id, { builder_test: null });
  await wipeTest(ctx);
  await patchTenantSettings(ctx.tenant.id, {
    builder_test: {
      token: randomBytes(16).toString("base64url"),
      until: new Date(Date.now() + TEST_HOURS * 3_600_000).toISOString(),
    },
  });
  return { ok: true, telegram: await refreshTelegram(ctx) };
}

/** Закрыть ссылку: все, кто по ней вошёл, снова говорят с обычным ботом. */
export async function closeTest(ctx: TenantContext): Promise<void> {
  assertBuilderOn(ctx);
  await patchTenantSettings(ctx.tenant.id, { builder_test: null });
  await wipeTest(ctx);
  await refreshTelegram(ctx);
}

/** Стирает только строки пробы: у них у всех приставка «test:». */
async function wipeTest(ctx: TenantContext): Promise<void> {
  const db = builderDb(serviceDb());
  const mine = `${TEST_PREFIX}%`;
  const bot = ctx.tenant.id;
  const done = await Promise.all([
    db.from("jobs").delete().eq("bot_id", bot).like("key", mine),
    db.from("claims").delete().eq("bot_id", bot).like("key", mine),
    db.from("records").delete().eq("bot_id", bot).like("table_key", mine),
    db.from("conversations").delete().eq("bot_id", bot).like("chat_id", mine),
    db.from("seqs").delete().eq("bot_id", bot).like("name", mine),
  ]);
  const error = done.find((r) => r.error)?.error;
  if (error) throw serverFailure(`Конструктор, проба: ${error.message}`);
}

/** Описание прежней версии строкой JSON: экран сам сравнит его с черновиком. */
export async function versionSpec(ctx: TenantContext, version: number): Promise<string | null> {
  assertBuilderOn(ctx);
  const { data, error } = await builderDb(ctx.db)
    .from("versions")
    .select("version")
    .eq("bot_id", ctx.tenant.id)
    .eq("version", version)
    .maybeSingle();
  if (error) throw serverFailure(`Конструктор, версии: ${error.message}`);
  return data ? JSON.stringify(await loadSpec(ctx, version)) : null;
}

export const LIBRARY_KEY = "builder_library";
export const MAX_LIBRARY = 30;
/** Кусок больше этого не хранится: вся библиотека лежит в одной строке настроек. */
export const MAX_ITEM_CHARS = 60_000;

interface Item {
  id: string;
  at: string;
  clip: unknown;
}

function items(raw: string | null): Item[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    if (Array.isArray(v)) return v as Item[];
  } catch {
    // Ниже: лучше ошибка, чем молча начать с пустой библиотеки и затереть прежнюю.
  }
  throw serverFailure("Конструктор: библиотека повреждена");
}

/** Библиотека магазина, новое сверху. Кусок, который больше не читается, видно, но не вставить. */
export async function readLibrary(ctx: TenantContext) {
  assertBuilderOn(ctx);
  return items(await getSettingStrict(ctx, LIBRARY_KEY)).map(({ id, at, clip }) => {
    const r = Clip.safeParse(clip);
    return {
      id,
      at,
      title: r.success ? r.data.title : ((clip as { title?: string } | null)?.title ?? ""),
      steps: r.success ? Object.keys(r.data.steps).length : 0,
      clip: r.success ? JSON.stringify(r.data) : null,
    };
  });
}

export type SaveClipResult = "ok" | "bad" | "big" | "full";

export async function saveClip(
  ctx: TenantContext,
  title: string,
  raw: string,
): Promise<SaveClipResult> {
  assertBuilderOn(ctx);
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return "bad";
  }
  const r = Clip.safeParse(parsed);
  if (!r.success || !r.data.steps[r.data.root]) return "bad";
  if (raw.length > MAX_ITEM_CHARS) return "big";
  const item: Item = {
    id: randomUUID(),
    at: new Date().toISOString(),
    // Магазин ставит сервер: по нему решается, видны ли вставке загруженные файлы.
    clip: { ...r.data, title, shop: ctx.tenant.id },
  };
  const done = await updateSettingStamped(ctx, LIBRARY_KEY, (cur) => {
    const all = items(cur);
    return all.length >= MAX_LIBRARY ? null : JSON.stringify([item, ...all]);
  });
  if (done === "failed") throw serverFailure("Конструктор: библиотека не записана");
  return done === "written" ? "ok" : "full";
}

export async function deleteClip(ctx: TenantContext, id: string): Promise<void> {
  assertBuilderOn(ctx);
  const done = await updateSettingStamped(ctx, LIBRARY_KEY, (cur) => {
    const all = items(cur);
    const next = all.filter((x) => x.id !== id);
    return next.length === all.length ? null : JSON.stringify(next);
  });
  if (done === "failed") throw serverFailure("Конструктор: библиотека не записана");
}
