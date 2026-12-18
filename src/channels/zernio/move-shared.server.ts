/**
 * Возврат магазина с отдельного подключения Zernio (ZERNIO_EDUCATIONAL_*,
 * PR #304) в общий аккаунт Zernio платформы. Порядок для оператора:
 * 1) «Привязать профиль v1» — профиль магазина в общем Zernio;
 * 2) Instagram магазина подключён в этот профиль (переподключение из админки);
 * 3) эта кнопка: правила «комментарий → Direct» отдельного подключения и
 *    правила общего профиля на старом (отключённом) аккаунте создаются заново
 *    на текущем аккаунте общего профиля, с нашей метой (два шага, кнопки);
 *    исходные правила выключаются, не удаляются — откат возможен.
 *
 * Правило у Zernio привязано к аккаунту и к id записи поста этого аккаунта,
 * поэтому перенос — создание заново: id записи поста ищется в постах нового
 * аккаунта по media id Instagram. Пост не найден — правило не трогаем и
 * называем оператору. Прогон идемпотентен: правило, которое уже есть на новом
 * аккаунте (тот же пост и триггер, а для «всех постов» — те же слова), второй
 * раз не создаётся. Zernio пускает 60 запросов в минуту, поэтому за прогон —
 * не больше MOVE_BATCH правил и бюджет времени; остальное — следующим нажатием.
 */
import { env } from "@/config/env";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { buildAutomationBody } from "@/core/instagram/comment-rules";
import {
  automationId,
  getAutomationsMeta,
  liveAutomationApi,
  makeAutomationApi,
  noteAutomationsChanged,
  rateLimitOf,
  setAutomationMeta,
  type AutomationApi,
  type AutomationMeta,
  type CommentAutomation,
} from "./automations.server";

export const MOVE_BATCH = 30;
export const MOVE_BUDGET_MS = 80_000;

export type MoveItem = { id: string; name: string; from: "separate" | "old_account" };
export type MoveReport = {
  dryRun: boolean;
  target: { id: string; username?: string };
  /** Перенесено (или будет перенесено при dryRun): старый id → новый. */
  moved: Array<MoveItem & { newId?: string }>;
  /** Уже есть на новом аккаунте — исходное выключено (или будет). */
  duplicates: MoveItem[];
  /** Не перенесено: причина для оператора. */
  failed: Array<MoveItem & { reason: string }>;
  /** Не успели в этот прогон (лимит Zernio или бюджет) — нажать ещё раз. */
  left: number;
};

export type MoveDeps = {
  shared: AutomationApi;
  separate: AutomationApi | null;
  /** media id Instagram → id записи поста в Zernio для нового аккаунта. */
  posts: () => Promise<Map<string, string>>;
  meta: () => Promise<Record<string, AutomationMeta>>;
  setMeta: (id: string, meta: AutomationMeta) => Promise<void>;
  now: () => number;
  /** Пауза перед повтором после 429 (по Retry-After). */
  sleep?: (ms: number) => Promise<void>;
};

/**
 * Лимит Zernio (60 запросов в минуту на ключ) общий с живыми событиями
 * магазинов: 429 здесь обычен. Ждём Retry-After и повторяем, пока укладываемся
 * в бюджет прогона; иначе отдаём ошибку дальше — остаток следующим нажатием.
 * 429 значит «не принято», повтор не задвоит запись.
 */
async function patient<T>(deps: MoveDeps, started: number, fn: () => Promise<T>): Promise<T> {
  for (;;) {
    try {
      return await fn();
    } catch (e) {
      const sec = rateLimitOf(e);
      const wait = sec === null ? null : Math.max(1, sec) * 1000 + 500;
      if (wait === null || !deps.sleep || deps.now() + wait - started > MOVE_BUDGET_MS) throw e;
      await deps.sleep(wait);
    }
  }
}

type Candidate = { rule: CommentAutomation; from: MoveItem["from"] };

const trig = (a: { trigger?: string }) => a.trigger || "comment";
const kw = (a: { keywords?: string[] }) =>
  (a.keywords ?? [])
    .map((k) => k.toLowerCase().trim())
    .filter(Boolean)
    .sort()
    .join("|");

/** Одно правило на пост и триггер; «на все посты» различаются словами. */
export function ruleSlot(a: CommentAutomation): string {
  return a.platformPostId ? `${trig(a)}:post:${a.platformPostId}` : `${trig(a)}:all:${kw(a)}`;
}

/** Тело создания на новом аккаунте: поля Zernio правила, без id, счётчиков и кнопок. */
export function movedBody(
  a: CommentAutomation,
  target: { accountId: string; profileId: string; postId: string | null },
): Record<string, unknown> {
  const body = buildAutomationBody({
    name: a.name,
    trigger: a.trigger,
    accountId: target.accountId,
    profileId: target.profileId,
    platformPostId: a.platformPostId ?? undefined,
    postId: target.postId ?? undefined,
    keywords: a.keywords ?? [],
    matchMode: a.matchMode,
    dmMessage: a.dmMessage,
    commentReply: a.commentReply,
    dmMessageVariations: a.dmMessageVariations,
    commentReplyVariations: a.commentReplyVariations,
    linkTracking: a.linkTracking,
    clickTag: a.clickTag,
    isActive: a.isActive !== false,
  });
  if (a.repeatPolicy) body.repeatPolicy = a.repeatPolicy;
  return body;
}

export async function moveRulesToShared(
  input: {
    profileId: string;
    targetAccountId: string;
    targetUsername?: string;
    separateProfileId: string | null;
    dryRun: boolean;
  },
  deps: MoveDeps,
): Promise<MoveReport> {
  const started = deps.now();
  const { profileId, targetAccountId } = input;
  const wait = <T>(fn: () => Promise<T>) => patient(deps, started, fn);
  const sharedRules = await wait(() => deps.shared.list(profileId));
  const separateRules =
    deps.separate && input.separateProfileId
      ? await wait(() => deps.separate!.list(input.separateProfileId!))
      : [];
  const onTarget = sharedRules.filter(
    (a) => a.accountId === targetAccountId && a.isActive !== false,
  );
  const taken = new Set(onTarget.map(ruleSlot));
  // Сначала правила отдельного подключения: они новее старых на общем профиле.
  const candidates: Candidate[] = [
    ...separateRules.map((rule) => ({ rule, from: "separate" as const })),
    ...sharedRules
      .filter((a) => a.accountId !== targetAccountId)
      .map((rule) => ({ rule, from: "old_account" as const })),
  ].filter(({ rule }) => rule.isActive !== false);

  const report: MoveReport = {
    dryRun: input.dryRun,
    target: { id: targetAccountId, username: input.targetUsername },
    moved: [],
    duplicates: [],
    failed: [],
    left: 0,
  };
  if (!candidates.length) return report;
  const [posts, meta] = await Promise.all([wait(() => deps.posts()), deps.meta()]);

  let done = 0;
  for (let i = 0; i < candidates.length; i++) {
    const { rule, from } = candidates[i]!;
    const id = automationId(rule);
    const item: MoveItem = { id, name: rule.name, from };
    const source = from === "separate" ? deps.separate! : deps.shared;
    if (!input.dryRun && (done >= MOVE_BATCH || deps.now() - started > MOVE_BUDGET_MS)) {
      report.left = candidates.length - i;
      break;
    }
    const slot = ruleSlot(rule);
    if (taken.has(slot)) {
      report.duplicates.push(item);
      if (!input.dryRun) {
        try {
          await wait(() => source.update(id, { isActive: false }));
          done++;
        } catch (e) {
          if (rateLimitOf(e) !== null) {
            report.left = candidates.length - i;
            break;
          }
          report.failed.push({ ...item, reason: errText(e) });
        }
      }
      continue;
    }
    let postId: string | null = null;
    if (rule.platformPostId) {
      postId = posts.get(rule.platformPostId) ?? null;
      if (!postId) {
        report.failed.push({
          ...item,
          reason: "пост не найден среди публикаций нового аккаунта — пересохраните правило вручную",
        });
        continue;
      }
    }
    let body: Record<string, unknown>;
    try {
      body = movedBody(rule, { accountId: targetAccountId, profileId, postId });
    } catch (e) {
      report.failed.push({ ...item, reason: errText(e) });
      continue;
    }
    if (input.dryRun) {
      report.moved.push(item);
      taken.add(slot);
      continue;
    }
    try {
      // Сначала выключаем исходное (Zernio держит одно активное правило на пост),
      // при неудаче создания включаем обратно: правило не должно пропасть.
      await wait(() => source.update(id, { isActive: false }));
      let created: CommentAutomation;
      try {
        created = await wait(() => deps.shared.create(body));
      } catch (e) {
        await wait(() => source.update(id, { isActive: true })).catch(() => undefined);
        throw e;
      }
      const newId = automationId(created);
      if (!newId) {
        await wait(() => source.update(id, { isActive: true })).catch(() => undefined);
        throw new Error("Zernio не вернул id правила");
      }
      if (meta[id]) await deps.setMeta(newId, meta[id]);
      report.moved.push({ ...item, newId });
      taken.add(slot);
      done++;
    } catch (e) {
      if (rateLimitOf(e) !== null) {
        report.left = candidates.length - i;
        break;
      }
      report.failed.push({ ...item, reason: errText(e) });
    }
  }
  return report;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Живые зависимости для магазина: общий ключ, отдельное подключение из окружения. */
export function liveMoveDeps(
  ctx: TenantContext,
  targetAccountId: string,
  listPosts: (
    ctx: TenantContext,
    accountId: string,
  ) => Promise<Array<{ platformPostId: string; zernioPostId: string | null }>>,
): MoveDeps {
  const separateProfile = env().ZERNIO_EDUCATIONAL_PROFILE_ID?.trim();
  return {
    shared: liveAutomationApi,
    separate: separateProfile ? makeAutomationApi(separateProfile) : null,
    posts: async () => {
      const list = await listPosts(ctx, targetAccountId);
      return new Map(
        list.flatMap((p) => (p.zernioPostId ? [[p.platformPostId, p.zernioPostId] as const] : [])),
      );
    },
    meta: () => getAutomationsMeta(ctx),
    setMeta: (id, m) => setAutomationMeta(ctx, id, m),
    now: () => Date.now(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  };
}

/**
 * Кнопка оператора: проверить (dryRun) или перенести правила магазина в общий
 * Zernio. Только клиенты v2 и только после привязки профиля общего Zernio.
 */
export async function moveTenantToSharedZernio(
  botId: string,
  dryRun: boolean,
): Promise<MoveReport & { webhook?: string }> {
  const [
    { requireTenant, tenantContext, patchTenantSettings },
    { servedByV2 },
    { syncAccounts, syncV2Webhook },
    { isEducationalZernioProfile },
    { listPosts },
  ] = await Promise.all([
    import("@/core/tenant/resolve.server"),
    import("@/core/tenant/directory"),
    import("./connect.server"),
    import("./api.server"),
    import("./automations.server"),
  ]);
  const tenant = await requireTenant({ by: "id", value: botId });
  if (!servedByV2(tenant)) throw new Error("Магазин не на v2: его Instagram ведёт v1.");
  const profileId = tenant.settings.zernio?.profile_id;
  if (!profileId || isEducationalZernioProfile(profileId))
    throw new Error(
      "Сначала привяжите магазину профиль общего Zernio (поле «Привязать профиль v1»).",
    );
  const separateAccount = env().ZERNIO_EDUCATIONAL_ACCOUNT_ID?.trim() || null;
  const sync = await syncAccounts(tenant);
  const live = sync.accounts.filter(
    (a) => a.platform === "instagram" && !a.expired && a.id !== separateAccount,
  );
  if (live.length !== 1)
    throw new Error(
      live.length
        ? `В профиле ${live.length} аккаунта Instagram — оставьте один.`
        : "В профиле общего Zernio нет подключённого Instagram: подключите его из админки магазина и нажмите ещё раз.",
    );
  const target = live[0]!;
  const fresh = await requireTenant({ by: "id", value: botId });
  const ctx = tenantContext(fresh);
  const report = await moveRulesToShared(
    {
      profileId,
      targetAccountId: target.id,
      targetUsername: target.username,
      separateProfileId: env().ZERNIO_EDUCATIONAL_PROFILE_ID?.trim() || null,
      dryRun,
    },
    liveMoveDeps(ctx, target.id, listPosts),
  );
  if (dryRun) return report;
  // Правила переехали на другой аккаунт: кешированные списки правил устарели.
  await noteAutomationsChanged(ctx);
  if (separateAccount && sync.accountIds.includes(separateAccount))
    await patchTenantSettings(botId, {
      zernio: { account_ids: sync.accountIds.filter((id) => id !== separateAccount) },
    });
  let webhook: string | undefined;
  try {
    const w = await syncV2Webhook();
    webhook = JSON.stringify(w).slice(0, 300);
  } catch (e) {
    webhook = `вебхук не обновлён: ${errText(e)}`;
  }
  return { ...report, webhook };
}
