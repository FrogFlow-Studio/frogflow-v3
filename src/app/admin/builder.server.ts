import { randomUUID } from "node:crypto";
import { subscriptionExpiresAt } from "@/app/operator/billing-payments.server";
import { platformAiKey } from "@/core/ai/client.server";
import { readPolicy } from "@/core/billing/subscription";
import { aiAccess, type AiAccess } from "@/core/builder/build/access";
import {
  advanceDraft,
  changeDraft,
  endBusy,
  isBusy,
  readDraft,
  specHash,
  takeBusy,
  type AdvanceResult,
  type EditResult,
} from "@/core/builder/build/draft.server";
import {
  answerQuestions,
  cancelWork,
  newDraft,
  nextRequest,
  startEdit,
  undoEdit,
} from "@/core/builder/build/machine";
import type { AskModel } from "@/core/builder/build/model.server";
import { runChecks } from "@/core/builder/build/scenarios";
import { builderDb } from "@/core/builder/db";
import { loadSpec } from "@/core/builder/live.server";
import { publishSpec } from "@/core/builder/publish.server";
import { serviceDb } from "@/core/db/client.server";
import { servedByV2 } from "@/core/tenant/directory";
import { patchTenantSettings, type TenantContext } from "@/core/tenant/resolve.server";
import { previewReadonly } from "@/lib/preview";
import { serverFailure } from "@/lib/server-failure";
import { UserError } from "@/core/i18n/user-error";

/**
 * «Свой бот» в админке: черновик, сборка и правки ИИ, публикация и откат. Раздел скрыт, пока
 * магазину служебно не поставлен settings.builder_on: экранов ещё нет.
 */
export function assertBuilderOn(ctx: TenantContext): void {
  if (!servedByV2(ctx.tenant) || !ctx.tenant.settings.builder_on)
    throw new UserError("err.builder.off", "Конструктор ботов для этого магазина не включён.");
}

export async function builderAiAccess(ctx: TenantContext, now = new Date()): Promise<AiAccess> {
  return aiAccess({
    aiOn: Boolean(platformAiKey()) && !previewReadonly(),
    suspended: ctx.tenant.status === "suspended",
    trialUntil: ctx.tenant.settings.billing?.trial_until,
    expiresAt: await subscriptionExpiresAt(ctx.tenant.id),
    policy: readPolicy(ctx.tenant.settings),
    now,
  });
}

export async function builderState(ctx: TenantContext) {
  assertBuilderOn(ctx);
  const [saved, ai] = await Promise.all([readDraft(ctx), builderAiAccess(ctx)]);
  const d = saved.draft;
  return {
    ai,
    busy: isBusy(saved),
    liveVersion: ctx.tenant.settings.builder?.live_version ?? null,
    draft: d && {
      id: d.id,
      phase: d.phase,
      description: d.description,
      questions: d.questions,
      answers: d.answers,
      task: d.work?.task ?? null,
      error: d.error,
      /** Описание бота строкой JSON: серверная функция не пропускает поля типа unknown. */
      spec: d.built ? JSON.stringify(d.built.spec) : null,
      checks: d.results.map(({ name, ok, transcript }) => ({ name, ok, transcript })),
      undo: d.undo.map((u) => u.instruction),
      /** Номер версии, если этот черновик уже опубликован без новых правок. */
      publishedVersion:
        d.built && saved.published?.hash === specHash(d.built.spec)
          ? saved.published.version
          : null,
    },
  };
}
export type BuilderState = Awaited<ReturnType<typeof builderState>>;

export type BuilderOutcome = EditResult | AdvanceResult | Exclude<AiAccess, "ok">;

/** Действия, за которыми следует платный вызов модели, требуют подписки. */
async function withAi<T>(
  ctx: TenantContext,
  run: () => Promise<T>,
): Promise<T | Exclude<AiAccess, "ok">> {
  assertBuilderOn(ctx);
  const access = await builderAiAccess(ctx);
  return access === "ok" ? run() : access;
}

export const describeBot = (ctx: TenantContext, description: string): Promise<BuilderOutcome> =>
  withAi(ctx, () => changeDraft(ctx, () => newDraft(randomUUID(), new Date(), description)));

export const answerBuilder = (
  ctx: TenantContext,
  draftId: string,
  answers: string[],
): Promise<BuilderOutcome> =>
  withAi(ctx, () => changeDraft(ctx, (d) => (d?.id === draftId ? answerQuestions(d, answers) : d)));

export const askEdit = (
  ctx: TenantContext,
  draftId: string,
  instruction: string,
): Promise<BuilderOutcome> =>
  withAi(ctx, () => changeDraft(ctx, (d) => (d?.id === draftId ? startEdit(d, instruction) : d)));

/** Один шаг сборки. Страница зовёт его, пока черновик в работе. */
export async function advanceBuilder(ctx: TenantContext, ask?: AskModel): Promise<BuilderOutcome> {
  return withAi(ctx, async () => {
    const { draft } = await readDraft(ctx);
    if (!draft || !nextRequest(draft)) return "idle";
    if (ask) return advanceDraft(ctx, ask);
    const { liveBuilderModel } = await import("@/core/builder/build/model.server");
    return advanceDraft(ctx, await liveBuilderModel(platformAiKey()!));
  });
}

/** Отмена правки и работы ИИ не требуют: доступны и на бесплатной неделе. */
export async function undoBuilder(ctx: TenantContext, draftId: string): Promise<EditResult> {
  assertBuilderOn(ctx);
  return changeDraft(ctx, (d) => (d?.id === draftId ? undoEdit(d) : d));
}
export async function cancelBuilder(ctx: TenantContext, draftId: string): Promise<EditResult> {
  assertBuilderOn(ctx);
  return changeDraft(ctx, (d) => (d?.id === draftId && d.phase !== "ready" ? cancelWork(d) : d), {
    whileBusy: true,
  });
}

export type LaunchResult =
  | {
      ok: true;
      version: number | null;
      /** Telegram принял настройки бота (вебхук и меню). false — их повторит крон. */
      telegram: boolean;
    }
  | { ok: false; reason: "busy" | "not_ready" | "checks" | "no_version" };

/** Ставит версию, которая отвечает клиентам, и обновляет меню бота. null — бот магазина. */
async function setLive(ctx: TenantContext, version: number | null): Promise<LaunchResult> {
  await patchTenantSettings(ctx.tenant.id, { builder: { live_version: version } });
  let telegram = false;
  try {
    const { requireTenant } = await import("@/core/tenant/resolve.server");
    const { ensureTelegramWebhook } = await import("@/channels/telegram/webhook-setup.server");
    const fresh = await requireTenant({ by: "id", value: ctx.tenant.id });
    telegram = (await ensureTelegramWebhook(fresh)).ok;
  } catch (e) {
    console.warn(`[builder:${ctx.tenant.id}] меню бота после запуска:`, e);
  }
  return { ok: true, version, telegram };
}

/**
 * Запуск черновика. Проверки гоняем заново здесь, на том самом описании, которое публикуем:
 * отметке «готов» в черновике одной не верим. Повторный клик новой версии не заводит.
 */
export async function publishBuilder(
  ctx: TenantContext,
  draftId: string,
  actor: string,
): Promise<LaunchResult> {
  assertBuilderOn(ctx);
  const read = await readDraft(ctx);
  const d = read.draft;
  if (d?.id !== draftId || d.phase !== "ready" || !d.built)
    return { ok: false, reason: "not_ready" };
  const mine = await takeBusy(ctx, read);
  if (!mine) return { ok: false, reason: "busy" };
  let published = read.published;
  try {
    const { spec, scenarios } = d.built;
    if (!(await runChecks(spec, scenarios, d.now)).ok) return { ok: false, reason: "checks" };
    const hash = specHash(spec);
    if (published?.hash !== hash) {
      const r = await publishSpec(serviceDb(), ctx.tenant.id, spec, actor);
      if (!r.ok) return { ok: false, reason: "checks" };
      published = { version: r.version, hash };
    }
    return await setLive(ctx, published.version);
  } finally {
    await endBusy(ctx, mine, { published });
  }
}

/** Откат: прежняя версия или null — вернуть обычного бота магазина. Записи и заказы не меняются. */
export async function rollbackBuilder(
  ctx: TenantContext,
  version: number | null,
): Promise<LaunchResult> {
  assertBuilderOn(ctx);
  if (version !== null) {
    const { data, error } = await builderDb(ctx.db)
      .from("versions")
      .select("version")
      .eq("bot_id", ctx.tenant.id)
      .eq("version", version)
      .maybeSingle();
    if (error) throw serverFailure(`Конструктор, версии: ${error.message}`);
    if (!data) return { ok: false, reason: "no_version" };
    // Описание, которое движок больше не читает, оставило бы клиентов без ответа.
    await loadSpec(ctx, version);
  }
  return setLive(ctx, version);
}

const PAGE = 20;

/** Версии от новых к старым, по PAGE; before — номер последней показанной. */
export async function builderVersions(ctx: TenantContext, before?: number) {
  assertBuilderOn(ctx);
  let q = builderDb(ctx.db)
    .from("versions")
    .select("version, created_at, created_by")
    .eq("bot_id", ctx.tenant.id)
    .order("version", { ascending: false })
    .limit(PAGE + 1);
  if (before) q = q.lt("version", before);
  const { data, error } = await q;
  if (error) throw serverFailure(`Конструктор, версии: ${error.message}`);
  return {
    versions: data.slice(0, PAGE).map((v) => ({
      version: v.version,
      at: v.created_at,
      by: v.created_by,
    })),
    more: data.length > PAGE,
  };
}
