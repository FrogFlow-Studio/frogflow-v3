import { telegramApi } from "@/channels/telegram/api";
import { env } from "@/config/env";
import type { TenantContext } from "@/core/tenant/resolve.server";
import type { SendOutcome } from "@/v4/core/cases/cases";
import { laneOf } from "@/core/tenant/directory";
import { postTelegramCard } from "@/v4/channels/senders.server";
import type { CardPost } from "@/v4/channels/shop-hook";
import { listFunnels } from "@/v4/channels/funnel";
import { startFunnel } from "@/v4/channels/funnel-start";
import type { V4Db } from "@/v4/core/db";
import { v4DbOf } from "./v4-today.server";

/**
 * Список воронок магазина v4. Схема не открыта в API — «не подключена»,
 * не сбой. Холста здесь нет: имя, пуск и виды шагов.
 */

export type V4FunnelList =
  | { state: "not_connected" }
  | {
      state: "ready";
      funnels: { id: string; name: string; trigger: string; steps: string[] }[];
      /** Продажи по валютам, без суммы между валютами. */
      sales: { currency: string; amountMinor: number }[];
      /** Кто написал и кто из них уже оплатил. */
      wrote: number;
      paid: number;
    };

const SCHEMA = /schema must be one of|PGRST106/i;

export async function loadV4Funnels(
  ctx: Pick<TenantContext, "db" | "tenant">,
): Promise<V4FunnelList> {
  try {
    const db = v4DbOf(ctx);
    const rows = await listFunnels(db, ctx.tenant.id);
    const days = await db.call("sales_days", { p_bot_id: ctx.tenant.id });
    const sales = new Map<string, number>();
    for (const row of days) {
      const currency = String(row.currency ?? "");
      if (!currency) continue;
      sales.set(currency, (sales.get(currency) ?? 0) + Number(row.amount_minor ?? 0));
    }
    const pulse = (await db.call("growth_pulse", { p_bot_id: ctx.tenant.id }))[0]?.growth_pulse as
      { wrote?: number; paid?: number } | string | undefined;
    const body =
      typeof pulse === "string" ? (JSON.parse(pulse) as { wrote?: number; paid?: number }) : pulse;
    return {
      state: "ready",
      funnels: rows.map((f) => ({
        id: f.id,
        name: f.name,
        trigger: f.triggerValue ? `${f.triggerKind}:${f.triggerValue}` : f.triggerKind,
        steps: f.steps.map((s) => s.kind),
      })),
      sales: [...sales.entries()].map(([currency, amountMinor]) => ({ currency, amountMinor })),
      wrote: Number(body?.wrote ?? 0),
      paid: Number(body?.paid ?? 0),
    };
  } catch (e) {
    if (e instanceof Error && SCHEMA.test(e.message)) return { state: "not_connected" };
    throw e;
  }
}

export type BroadcastPost = (message: CardPost) => Promise<SendOutcome>;

export type BroadcastReport = {
  ok: true;
  /** Telegram принял карточку. */
  sent: number;
  /** Обрыв или 5xx: могло дойти, повторно не шлём. */
  unknown: number;
  /** Telegram точно не принял (заблокировал бота, чат удалён). */
  failed: number;
  /** Уже получали по этому номеру запуска. */
  repeat: number;
  /** Время вышло: тот же номер запуска продолжит с оставшихся. */
  more: boolean;
};

const PAGE = 200;
/** Бюджет одного вызова меньше 120 с (CLAUDE.md): остальным — повторный пуск тем же номером. */
const BUDGET_MS = 90_000;

function telegramPost(ctx: Pick<TenantContext, "secrets">): BroadcastPost | null {
  let token = "";
  try {
    token = ctx.secrets.telegramToken();
  } catch {
    return null;
  }
  if (!token) return null;
  const api = telegramApi(token, env().TELEGRAM_API_BASE);
  return async (message) => (await postTelegramCard(api, message)).outcome;
}

/**
 * Рассылка покупателям магазина в Telegram (Instagram и WhatsApp без шаблона
 * пишут только в окне 24 часов, туда рассылка не идёт). Отметка — воронка, номер
 * запуска и чат — ставится до отправки: двойной клик, повтор и второй запуск
 * с тем же номером второй карточки никому не шлют. Новый номер шлёт снова.
 * Только магазин, который обслуживает v4.
 */
export async function runV4Broadcast(
  ctx: Pick<TenantContext, "db" | "tenant" | "secrets">,
  input: { funnelId: string; runId: string },
  deps: { db?: V4Db; post?: BroadcastPost | null; budgetMs?: number; now?: () => number } = {},
): Promise<BroadcastReport | { ok: false; code: "not_found" | "not_v4" | "no_telegram" }> {
  if (laneOf(ctx.tenant.settings?.served_by) !== "v4") return { ok: false, code: "not_v4" };
  const db = deps.db ?? v4DbOf(ctx);
  const funnels = await listFunnels(db, ctx.tenant.id);
  const funnel = funnels.find((f) => f.id === input.funnelId && f.triggerKind === "broadcast");
  if (!funnel) return { ok: false, code: "not_found" };
  const post = deps.post === undefined ? telegramPost(ctx) : deps.post;
  if (!post) return { ok: false, code: "no_telegram" };
  const now = deps.now ?? Date.now;
  const deadline = now() + (deps.budgetMs ?? BUDGET_MS);
  const report: BroadcastReport = {
    ok: true,
    sent: 0,
    unknown: 0,
    failed: 0,
    repeat: 0,
    more: false,
  };
  let after = "";
  for (;;) {
    const page = await db.call("broadcast_audience", {
      p_bot_id: ctx.tenant.id,
      p_after: after,
      p_limit: PAGE,
    });
    for (const row of page) {
      if (now() > deadline) {
        report.more = true;
        return report;
      }
      const chatId = String(row.external_id);
      after = chatId;
      const run = await startFunnel(db, {
        botId: ctx.tenant.id,
        channel: "telegram",
        chatId,
        triggerKind: "broadcast",
        triggerValue: funnel.triggerValue,
        funnelId: funnel.id,
        windowOpen: true,
        lang: typeof row.language === "string" ? row.language : "ru",
        eventId: `${input.runId}:${chatId}`,
      });
      if (run.repeat) {
        report.repeat += 1;
        continue;
      }
      if (!run.delivery) continue;
      const card = run.delivery.card;
      report[
        await post({
          chatId,
          text: card.text,
          buttons: card.buttons,
          ...(card.photoUrl ? { photoUrl: card.photoUrl } : {}),
        })
      ] += 1;
    }
    if (page.length < PAGE) return report;
  }
}
