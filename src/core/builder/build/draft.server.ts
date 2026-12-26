import { createHash, randomUUID } from "node:crypto";
import type { AiHold } from "@/core/ai/balance";
import { updateSettingStamped } from "@/core/settings/settings";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { serverFailure } from "@/lib/server-failure";
import type { BotSpec } from "../spec";
import { accept, nextRequest, type Draft } from "./machine";
import type { AskModel } from "./model.server";

/**
 * Черновик бота магазина: одна строка app_settings. Каждая запись растит rev и сверяет его,
 * поэтому две вкладки не затирают друг друга. Перед платным вызовом модели ставится занятость
 * (busy): вторая вкладка в это время не платит за тот же шаг.
 */
export const BUILDER_DRAFT_KEY = "builder_draft";
/** Дольше функция не живёт (120 с): занятость старше значит, что вызов оборвался. */
export const BUSY_MS = 150_000;
/** Бронь на один вызов, $ API: описание и правила на входе, до PIECE_TOKENS на выходе. */
export const CALL_RESERVE_USD = 0.3;

export interface Saved {
  rev: number;
  draft: Draft | null;
  busy: { id: string; until: string } | null;
  /** Последняя версия, опубликованная из черновика, и отпечаток её описания. */
  published: { version: number; hash: string } | null;
}

const EMPTY: Saved = { rev: 0, draft: null, busy: null, published: null };

function parse(raw: string | null): Saved {
  if (!raw) return EMPTY;
  try {
    const v = JSON.parse(raw) as Partial<Saved>;
    return { ...EMPTY, ...v };
  } catch {
    // Черновик не читается: лучше ошибка, чем молча начать с пустого и затереть его.
    throw serverFailure("Конструктор: черновик повреждён");
  }
}

export async function readDraft(ctx: TenantContext): Promise<Saved> {
  const { data, error } = await ctx.db
    .from("app_settings")
    .select("value")
    .eq("key", BUILDER_DRAFT_KEY)
    .maybeSingle();
  if (error) throw serverFailure(`Конструктор, черновик: ${error.message}`);
  return parse(data?.value ?? null);
}

export const isBusy = (s: Saved, now = new Date()) =>
  s.busy !== null && Date.parse(s.busy.until) > now.getTime();

/** Записывает изменение, если с чтения никто ничего не менял. false — кто-то успел раньше. */
async function write(
  ctx: TenantContext,
  read: Saved,
  next: Partial<Omit<Saved, "rev">>,
): Promise<boolean> {
  const r = await updateSettingStamped(ctx, BUILDER_DRAFT_KEY, (raw) => {
    const cur = parse(raw);
    if (cur.rev !== read.rev) return null;
    return JSON.stringify({ ...cur, ...next, rev: cur.rev + 1 });
  });
  if (r === "failed") throw serverFailure("Конструктор: черновик не записан");
  return r === "written";
}

export type EditResult = "ok" | "busy" | "nothing";

/**
 * Изменение черновика без модели. busy — идёт вызов модели или черновик только что изменили;
 * nothing — в этом состоянии менять нечего (изменение вернуло тот же черновик).
 */
export async function changeDraft(
  ctx: TenantContext,
  /** rev — версия строки до записи; после удачной записи она на единицу больше. */
  change: (d: Draft | null, rev: number) => Draft | null | Promise<Draft | null>,
  opts: { whileBusy?: boolean; now?: Date } = {},
): Promise<EditResult> {
  const read = await readDraft(ctx);
  if (!opts.whileBusy && isBusy(read, opts.now)) return "busy";
  const draft = await change(read.draft, read.rev);
  if (draft === read.draft) return "nothing";
  // Занятость снимаем: ответ модели, начатый до изменения, уже не применится.
  return (await write(ctx, read, { draft, busy: null })) ? "ok" : "busy";
}

/** Занять черновик на время долгой работы. null — уже занят. */
export async function takeBusy(
  ctx: TenantContext,
  read: Saved,
  now = new Date(),
): Promise<Saved | null> {
  if (isBusy(read, now)) return null;
  const busy = { id: randomUUID(), until: new Date(now.getTime() + BUSY_MS).toISOString() };
  return (await write(ctx, read, { busy })) ? { ...read, busy, rev: read.rev + 1 } : null;
}

export async function endBusy(
  ctx: TenantContext,
  mine: Saved,
  next: Partial<Pick<Saved, "draft" | "published">> = {},
): Promise<boolean> {
  return write(ctx, mine, { ...next, busy: null });
}

export type AdvanceResult =
  | "ok"
  /** Делать нечего: черновик ждёт владельца или готов. */
  | "idle"
  | "busy"
  /** На ИИ-балансе не хватает на вызов. */
  | "short"
  /** Модель перегружена или вызов сорвался: черновик на месте, можно повторить. */
  | "model"
  /** Пока модель отвечала, владелец отменил или начал заново: ответ не применён. */
  | "stale";

/** Один шаг работы: ровно один вызов модели, оплаченный с ИИ-баланса магазина. */
export async function advanceDraft(ctx: TenantContext, ask: AskModel): Promise<AdvanceResult> {
  const read = await readDraft(ctx);
  const req = read.draft && nextRequest(read.draft);
  if (!read.draft || !req) return "idle";
  const mine = await takeBusy(ctx, read);
  if (!mine) return "busy";
  const { aiReserve, aiRelease, aiSettle } = await import("@/core/ai/balance");
  let hold: AiHold | "short" | "failed" = "failed";
  try {
    hold = await aiReserve(ctx, "builder", CALL_RESERVE_USD);
    if (typeof hold === "string") {
      await endBusy(ctx, mine);
      return hold === "short" ? "short" : "model";
    }
    const reply = await ask(req);
    if (reply === "busy") {
      await aiRelease(ctx, hold);
      await endBusy(ctx, mine);
      return "model";
    }
    await aiSettle(ctx, hold, reply.apiUsd);
    hold = "failed";
    const draft = await accept(read.draft, reply);
    return (await endBusy(ctx, mine, { draft })) ? "ok" : "stale";
  } catch (e) {
    console.error(`[builder:${ctx.tenant.id}] шаг сборки:`, e);
    if (typeof hold !== "string") await aiRelease(ctx, hold);
    await endBusy(ctx, mine).catch(() => false);
    return "model";
  }
}

export const specHash = (spec: BotSpec) =>
  createHash("sha256").update(JSON.stringify(spec)).digest("hex").slice(0, 32);
