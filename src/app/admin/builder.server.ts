import { utcOffset } from "@/core/builder/engine/clock";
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
import { paymentGaps } from "@/core/builder/acquirers.server";
import { publishSpec } from "@/core/builder/publish.server";
import { serviceDb } from "@/core/db/client.server";
import { servedByV2 } from "@/core/tenant/directory";
import { patchTenantSettings, type TenantContext } from "@/core/tenant/resolve.server";
import { previewReadonly } from "@/lib/preview";
import { serverFailure } from "@/lib/server-failure";
import { sellerLocale } from "@/core/catalog/low-stock";
import { blanks, stepOrder } from "@/core/builder/build/edit";
import { bareSpec } from "@/core/builder/build/notes";
import { manualEdit, rebuildChecks } from "@/core/builder/build/manual";
import { templateSpec, type TemplateId } from "@/core/builder/build/templates";
import { walkScenarios } from "@/core/builder/build/walk";
import type { BotSpec, Issue } from "@/core/builder/spec";
import { getSettings } from "@/core/settings/settings";
import { UserError } from "@/core/i18n/user-error";

/**
 * «Свой бот» в админке: черновик, сборка и правки ИИ, публикация и откат. Раздел скрыт, пока
 * магазину служебно не поставлен settings.builder_on.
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
  const { testLink } = await import("./builder-comfort.server");
  const liveVersion = ctx.tenant.settings.builder?.live_version ?? null;
  // Схему собирают заново, а прежний бот работает: клиенты и рассылки остаются под рукой.
  const running = !d?.built && liveVersion !== null ? await loadSpec(ctx, liveVersion) : null;
  return {
    ai,
    /** Магазин: по нему вставка узнаёт, видны ли ей загруженные файлы. */
    shop: ctx.tenant.id,
    /** Открытая проверочная ссылка на черновик. */
    test: testLink(ctx),
    busy: isBusy(saved),
    liveVersion,
    liveSpec: running && JSON.stringify(running),
    /** Имя подключённого бота; без него запускать негде. */
    telegram: ctx.tenant.telegramTokenEnc ? (ctx.tenant.settings.telegram?.username ?? "") : null,
    /** Часовой пояс магазина: в нём записывают блоки, добавленные руками. */
    utcOffset: utcOffset(ctx.timezone),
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
      /** Отпечаток описания: правка руками к другому описанию не применится. */
      hash: d.built ? specHash(d.built.spec) : null,
      /** Растёт с каждой записью: по нему экран отличает новый ответ от запоздавшего. */
      rev: saved.rev,
      /** Что ещё мешает запуску, кроме упавших разговоров. */
      ...(d.built ? launchGaps(d.built.spec) : { blanks: { steps: [], tables: [] }, lost: [] }),
      checks: d.results.map(({ name, ok, transcript }) => ({ name, ok, transcript })),
      undo: d.undo.map((u) => u.instruction),
      /** Номер версии, если этот черновик уже опубликован без новых правок. */
      publishedVersion:
        d.built && saved.published?.hash === specHash(bareSpec(d.built.spec))
          ? saved.published.version
          : null,
    },
  };
}

/** Незаполненные места готового бота и шаги, до которых не дойти. */
function launchGaps(spec: BotSpec) {
  return {
    blanks: blanks(spec),
    lost: stepOrder(spec).flatMap((s) => (s.depth === null ? [s.id] : [])),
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

/** Начать с готового бота. ИИ не нужен, поэтому доступно и на бесплатной неделе. */
export async function startTemplate(ctx: TenantContext, id: TemplateId): Promise<EditResult> {
  assertBuilderOn(ctx);
  const [locale, { shop_name }] = await Promise.all([
    sellerLocale(ctx),
    getSettings(ctx, ["shop_name"]),
  ]);
  const spec = templateSpec(id, {
    locale,
    name: shop_name ?? ctx.tenant.name,
    utcOffset: utcOffset(ctx.timezone),
  });
  const draft = newDraft(randomUUID(), new Date(), "");
  const scenarios = await walkScenarios(spec, draft.now);
  const { results } = await runChecks(spec, scenarios, draft.now);
  return changeDraft(ctx, () => ({
    ...draft,
    phase: "ready",
    work: null,
    built: { spec, scenarios, auto: true },
    results,
  }));
}

export type ManualOutcome =
  /** hash и rev — что теперь в черновике: от этого экран считает следующую правку. */
  | { result: "ok" | "nothing"; hash: string; rev: number }
  | { result: "busy" | "stale" }
  /** Так сохранить нельзя: бот перестал бы работать. */
  | { result: "invalid"; issues: Array<Pick<Issue, "code" | "path">> };

/** Правка схемы, текстов и таблиц руками. base — отпечаток описания, которое видел владелец. */
export async function editByHand(
  ctx: TenantContext,
  draftId: string,
  base: string,
  patch: unknown,
): Promise<ManualOutcome> {
  assertBuilderOn(ctx);
  let refused: ManualOutcome | null = null;
  let hash = base;
  let rev = 0;
  const result = await changeDraft(ctx, async (d, was) => {
    rev = was;
    if (d?.id !== draftId || d.phase !== "ready" || !d.built) return d;
    if (specHash(d.built.spec) !== base) {
      refused = { result: "stale" };
      return d;
    }
    const r = await manualEdit(d, patch);
    if (r.ok) {
      hash = specHash(r.draft.built!.spec);
      return r.draft;
    }
    refused = {
      result: "invalid",
      issues: r.issues.slice(0, 10).map(({ code, path }) => ({ code, path })),
    };
    return d;
  });
  return (
    refused ??
    (result === "busy" ? { result } : { result, hash, rev: result === "ok" ? rev + 1 : rev })
  );
}

/** Проверки, которые больше не подходят к схеме, составить по ней заново. */
export async function renewChecks(ctx: TenantContext, draftId: string): Promise<EditResult> {
  assertBuilderOn(ctx);
  return changeDraft(ctx, (d) => (d?.id === draftId ? rebuildChecks(d) : d));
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
  | {
      ok: false;
      reason: "busy" | "not_ready" | "checks" | "no_version" | "blanks" | "lost" | "payment";
    };

/** Ставит версию, которая отвечает клиентам, и обновляет меню бота. null — бот магазина. */
async function setLive(ctx: TenantContext, version: number | null): Promise<LaunchResult> {
  await patchTenantSettings(ctx.tenant.id, { builder: { live_version: version } });
  return { ok: true, version, telegram: await refreshTelegram(ctx) };
}

/** Вебхук и меню бота по свежим настройкам. false — не вышло, повторит крон. */
export async function refreshTelegram(ctx: TenantContext): Promise<boolean> {
  try {
    const { requireTenant } = await import("@/core/tenant/resolve.server");
    const { ensureTelegramWebhook } = await import("@/channels/telegram/webhook-setup.server");
    const fresh = await requireTenant({ by: "id", value: ctx.tenant.id });
    return (await ensureTelegramWebhook(fresh)).ok;
  } catch (e) {
    console.warn(`[builder:${ctx.tenant.id}] меню бота:`, e);
    return false;
  }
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
  const gaps = launchGaps(d.built.spec);
  if (gaps.blanks.steps.length || gaps.blanks.tables.length) return { ok: false, reason: "blanks" };
  if (gaps.lost.length) return { ok: false, reason: "lost" };
  if ((await paymentGaps(ctx, d.built.spec)).length) return { ok: false, reason: "payment" };
  const mine = await takeBusy(ctx, read);
  if (!mine) return { ok: false, reason: "busy" };
  let published = read.published;
  try {
    const { spec, scenarios } = d.built;
    if (!(await runChecks(spec, scenarios, d.now)).ok) return { ok: false, reason: "checks" };
    // Названия шагов и места на карте клиентам не видны: новой версии из-за них не заводим.
    const hash = specHash(bareSpec(spec));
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
