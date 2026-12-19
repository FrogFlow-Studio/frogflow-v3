import type { JournalItem } from "@/core/assistant/agent/undo.server";
import { env } from "@/config/env";
import { platformAiKey } from "@/core/ai/client.server";
import type { AdminRole } from "@/core/auth/roles";
import type { CatalogEntry } from "@/core/assistant/agent/catalog-types";
import { anthropicAgentModel, type AgentModel } from "@/core/assistant/agent/model";
import { claim, propose } from "@/core/assistant/agent/proposals.server";
import {
  type AssistantEvent,
  errorText,
  runAssistant,
  type AssistantLang,
  type AssistantResult,
  type HistoryItem,
  type Wallet,
} from "@/core/assistant/agent/run";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { previewReadonly } from "@/lib/preview";

/**
 * ИИ-помощник магазина (окно на главной админки). Свой у каждого магазина:
 * магазин и роль — из сессии, расход — с ИИ-баланса этого магазина (с
 * наценкой платформы), функции — те же, что у продавца, под его ролью.
 */

/**
 * Бронь на один ход модели, $ API: Opus 5.5. Обычный ход ~$0,02–0,04; первый
 * за час пишет кэш памятки функций (~$0,2) — бронь его покрывает.
 */
export const TURN_RESERVE_USD = 0.3;

export type ShopAssistantState = {
  /** Ключ ИИ на платформе есть и это не предпросмотр. */
  available: boolean;
  balanceUsd: number;
  /** Окно открывается само при входе: только если ИИ-баланс есть (Яков 19.12). */
  autoOpen: boolean;
};

export async function shopAssistantState(ctx: TenantContext): Promise<ShopAssistantState> {
  const { aiBalancePeek } = await import("@/core/ai/balance");
  const b = await aiBalancePeek(ctx);
  const balanceUsd = b?.usd ?? 0;
  const available = Boolean(platformAiKey()) && !previewReadonly();
  return { available, balanceUsd, autoOpen: available && balanceUsd > 0 };
}

export function shopWallet(ctx: TenantContext): Wallet {
  let hold: import("@/core/ai/balance").AiHold | null = null;
  return {
    async hold() {
      const { aiReserve } = await import("@/core/ai/balance");
      const h = await aiReserve(ctx, "assistant", TURN_RESERVE_USD);
      if (typeof h === "string") return h;
      hold = h;
      return "ok";
    },
    async settle(apiUsd) {
      const { aiSettle } = await import("@/core/ai/balance");
      if (hold) await aiSettle(ctx, hold, apiUsd);
      hold = null;
    },
    async release() {
      const { aiRelease } = await import("@/core/ai/balance");
      if (hold) await aiRelease(ctx, hold);
      hold = null;
    },
  };
}

export const shopWho = (botId: string, username: string) => `admin:${botId}:${username}`;

async function catalog(): Promise<CatalogEntry[]> {
  return (await import("@/app/assistant/catalog.gen")).ADMIN_CATALOG;
}

export async function askShopAssistant(
  who: { ctx: TenantContext; username: string; role: AdminRole },
  req: { text: string; history: HistoryItem[]; lang: AssistantLang },
  model?: AgentModel,
  onEvent?: (e: AssistantEvent) => void,
): Promise<AssistantResult | { kind: "off" }> {
  const state = await shopAssistantState(who.ctx);
  if (!state.available) return { kind: "off" };
  const { invokeEntry } = await import("@/app/assistant/invoke.server");
  const tz = who.ctx.tenant.settings.timezone ?? "Asia/Almaty";
  const about = [
    `Магазин: «${who.ctx.tenant.name}». Пишет: ${who.username}, роль ${who.role}.`,
    `Сейчас ${new Date().toLocaleString("ru-RU", { timeZone: tz })} (${tz}).`,
  ].join("\n");
  return runAssistant(
    {
      scope: "admin",
      model: model ?? (await anthropicAgentModel(platformAiKey()!, assistantModel())),
      text: req.text,
      history: req.history,
      lang: req.lang,
      about,
      ...(onEvent ? { onEvent } : {}),
    },
    {
      catalog: await catalog(),
      invoke: invokeEntry,
      propose: (entry, data, kind) =>
        propose({
          who: shopWho(who.ctx.tenant.id, who.username),
          scope: "admin",
          name: entry.name,
          data,
          kind,
        }),
      pay: shopWallet(who.ctx),
      undo: (await import("@/app/assistant/undo-deps.server")).undoDeps(
        shopWho(who.ctx.tenant.id, who.username),
        "admin",
        await catalog(),
        req.text,
      ),
    },
  );
}

/** Модель помощника: ASSISTANT_MODEL из окружения или Opus 5.5 (agent/model). */
function assistantModel(): string | undefined {
  return env().ASSISTANT_MODEL?.trim() || undefined;
}

export type YesResult = { ok: true } | { ok: false; reason: string };

/** «Да»/«Нет» под предложением: выполняет только владелец предложения, один раз, без модели. */
export async function answerShopProposal(
  who: { ctx: TenantContext; username: string },
  id: string,
  yes: boolean,
): Promise<YesResult> {
  const c = await claim(id, shopWho(who.ctx.tenant.id, who.username));
  if (!c.ok) return { ok: false, reason: c.reason };
  if (!yes) return { ok: false, reason: "declined" };
  const entry = (await catalog()).find((e) => e.name === c.proposal.name);
  if (!entry || c.proposal.scope !== "admin") return { ok: false, reason: "gone" };
  const { invokeEntry } = await import("@/app/assistant/invoke.server");
  try {
    await invokeEntry(entry, c.proposal.data);
    const { undoDeps } = await import("@/app/assistant/undo-deps.server");
    // Журнал помощника: сделано после «Да», отката нет (откат не обходит «Да»).
    await undoDeps(shopWho(who.ctx.tenant.id, who.username), "admin", await catalog())
      .journal(entry)
      .catch((e: unknown) => console.warn("[assistant] journal:", errorText(e)));
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: errorText(e) };
  }
}

/** Кнопка «Отменить» под ответом помощника: вернуть как было (7 дней, один раз). */
export async function undoShopAction(
  who: { ctx: TenantContext; username: string },
  id: string,
): Promise<YesResult> {
  const { undoDeps } = await import("@/app/assistant/undo-deps.server");
  return undoDeps(shopWho(who.ctx.tenant.id, who.username), "admin", await catalog()).run(id);
}

/**
 * Что показать на странице помощника до первой просьбы (Яков 19.12, макет):
 * «Сейчас в магазине» — сколько ждёт продавца, и «Журнал» — что помощник
 * сделал за 7 дней и что из этого можно отменить. Каждое число читается отдельно: сбой одного —
 * null (карточки нет), а не «0», и страница всё равно открывается.
 */
export type ShopAssistantHome = {
  shop: string;
  sells: boolean;
  now: {
    toShip: number | null;
    checks: number | null;
    unread: number | null;
    lowStock: number | null;
    homework: number | null;
    tickets: number | null;
  };
  /** Журнал помощника этого человека за 7 дней, свежие сверху (до 50). */
  recent: JournalItem[];
};

const JOURNAL_SHOWN = 50;

export async function shopAssistantHome(who: {
  ctx: TenantContext;
  username: string;
}): Promise<ShopAssistantHome> {
  const { ctx } = who;
  const m = ctx.tenant.modules;
  const soft =
    <T>(what: string, f: () => Promise<T>) =>
    async (): Promise<T | null> => {
      try {
        return await f();
      } catch (e) {
        console.error(
          `[admin:${ctx.tenant.id}] помощник, ${what}`,
          e instanceof Error ? e.message : e,
        );
        return null;
      }
    };
  const sells = await soft("продаёт ли", async () =>
    (await import("@/core/tenant/sells.server")).sellsNow(ctx),
  )();
  const sellsKnown = sells ?? true;
  const counts = sellsKnown
    ? await soft("заказы", async () => (await import("@/core/orders/admin")).orderCounts(ctx))()
    : null;
  const sum = (...k: string[]) => (counts ? k.reduce((s, x) => s + (counts[x] ?? 0), 0) : null);
  const [unread, lowStock, homework, tickets, recent] = await Promise.all([
    m.manager_chat
      ? soft("чат", async () => (await import("@/core/chat/chat")).totalUnread(ctx))()
      : null,
    sellsKnown
      ? soft(
          "остатки",
          async () => (await (await import("@/core/catalog/low-stock")).listLowStock(ctx)).length,
        )()
      : null,
    m.courses
      ? soft("домашние", async () =>
          (await import("@/core/courses/homework-badge")).waitingHomeworkCount(ctx),
        )()
      : null,
    m.helpdesk
      ? soft("обращения", async () =>
          (await import("@/core/helpdesk/tickets")).countOpenTickets(ctx),
        )()
      : null,
    soft("недавно", async () =>
      (await import("@/core/assistant/agent/undo.server")).listUndo(
        shopWho(ctx.tenant.id, who.username),
      ),
    )(),
  ]);
  return {
    shop: ctx.tenant.name,
    sells: sellsKnown,
    now: {
      toShip: sum("accepted", "in_production", "ready"),
      checks: sum("awaiting_confirmation"),
      unread,
      lowStock,
      homework,
      tickets,
    },
    recent: (recent ?? []).slice(0, JOURNAL_SHOWN),
  };
}
