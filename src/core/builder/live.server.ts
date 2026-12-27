import { fromStored } from "./spec/order";
import type { Db } from "@/core/db/client.server";
import { serverFailure } from "@/lib/server-failure";
import { validateSpec, type BotSpec } from "./spec";
import { builderDb } from "./db";

/** Опубликованная версия не меняется, поэтому её можно держать в памяти функции. */
const cache = new Map<string, BotSpec>();
const CACHE_MAX = 200;

/** Описание бота нужной версии; ошибка, если версии нет или она больше не проходит проверку. */
export async function loadSpec(
  ctx: { db: Db; tenant: { id: string } },
  version: number,
): Promise<BotSpec> {
  const key = `${ctx.tenant.id}:${version}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const { data, error } = await builderDb(ctx.db)
    .from("versions")
    .select("spec")
    .eq("bot_id", ctx.tenant.id)
    .eq("version", version)
    .maybeSingle();
  if (error) throw serverFailure(`Конструктор, описание бота: ${error.message}`);
  if (!data) throw serverFailure(`Конструктор: нет версии ${version}`);
  const r = validateSpec(fromStored(data.spec));
  if (!r.ok)
    throw serverFailure(
      `Конструктор: версия ${version} не проходит проверку (${r.issues[0]?.path}: ${r.issues[0]?.message})`,
    );
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
  cache.set(key, r.spec);
  return r.spec;
}
