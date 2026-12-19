import type { TenantContext } from "@/core/tenant/resolve.server";
import { customerFromRow } from "@/core/customers/customers";
import { getSettings, updateSettingAtomic, updateSettingStamped } from "@/core/settings/settings";
import { loadTasks } from "@/core/consultant/tasks";
import {
  EXAMPLES_KEY,
  examplesFromExport,
  mergeExamples,
  parseExampleBank,
  serializeBank,
  type ExportLine,
} from "@/core/consultant/pricelist/examples";
import {
  dialogLines,
  LEARNING_MAX_DIALOGS,
  LEARNING_SETTING_KEY,
  LEARNING_WEEK_KEY,
  learningNotice,
  learningWeek,
} from "@/core/consultant/pricelist/learning";
import { sellerLocaleSafe } from "@/core/ai/seller-text";
import { escapeHtml } from "@/channels/telegram/copy";
import { inChunks } from "@/lib/in-chunks";
import { liveTransport, type ZernioTransport } from "./api.server";
import { isPersonMessage, sentByZernioScenario } from "./manager-guard";

/** Сколько разбор одного магазина может читать переписку Zernio. */
export const LEARNING_BUDGET_MS = 30_000;

export type LearningRun = {
  ran: boolean;
  cut?: boolean;
  reason?: string;
  dialogs?: number;
  unread?: number;
  added?: number;
  notified?: boolean;
};

/**
 * Цикл обучения (core/consultant/pricelist/learning): раз в неделю — ответы
 * менеджеров в разговорах, переданных ему за неделю, в банк примеров
 * неодобренными и одно сообщение продавцу. Переписку читаем в Zernio (наши
 * исходящие вебхук не присылает); ничего не отправляем покупателям.
 * Вызывается из runPricelistJobs — список клиентов уже только v2.
 */
export async function learnFromManagers(
  ctx: TenantContext,
  now = new Date(),
  transport: ZernioTransport = liveTransport,
  notify: (ctx: TenantContext, html: string) => Promise<number> = async (c, html) =>
    (await import("@/channels/telegram/notify")).notifyAdminsHtml(c, html, { kind: "system" }),
): Promise<LearningRun> {
  const s = await getSettings(ctx, [LEARNING_SETTING_KEY, LEARNING_WEEK_KEY]);
  if (s[LEARNING_SETTING_KEY]?.trim() !== "on") return { ran: false, reason: "off" };
  const { week, due, since } = learningWeek(now, ctx.timezone);
  if (!due) return { ran: false, reason: "not_due" };
  if (s[LEARNING_WEEK_KEY] === week) return { ran: false, reason: "already" };
  // Условная отметка недели: из двух кронов разбор делает тот, чья запись прошла.
  const claim = await updateSettingAtomic(ctx, LEARNING_WEEK_KEY, (raw) =>
    raw === week ? null : week,
  );
  if (claim !== "written") return { ran: false, reason: claim === "skipped" ? "already" : claim };

  // Сбой после отметки — отметку снимаем, чтобы следующий крон разобрал неделю заново:
  // «не прочитали» не равно «ничего нового».
  const release = () =>
    updateSettingAtomic(ctx, LEARNING_WEEK_KEY, (raw) => (raw === week ? "" : null)).catch(
      () => "failed" as const,
    );
  try {
    return await collect(ctx, since, transport, notify, release);
  } catch (e) {
    await release();
    throw e;
  }
}

async function collect(
  ctx: TenantContext,
  since: string,
  transport: ZernioTransport,
  notify: (ctx: TenantContext, html: string) => Promise<number>,
  release: () => Promise<unknown>,
): Promise<LearningRun> {
  // Задачи не прочитались — не знаем, кого смотреть: бросаем, отметка снимается.
  const tasks = await loadTasks(ctx);
  const keys = [
    ...new Set(
      tasks
        .filter((t) => t.at >= since)
        .sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id))
        .map((t) => t.userKey),
    ),
  ].slice(0, LEARNING_MAX_DIALOGS);
  if (!keys.length) return { ran: true, dialogs: 0, added: 0 };

  const rows = await inChunks(
    keys,
    (chunk) => ctx.db.from("bot_users").select("*").in("user_key", chunk),
    "обучение консультанта: покупатели",
  );
  const lines: ExportLine[] = [];
  let unread = 0;
  let n = 0;
  // Общий срок разбора магазина: функция крона одна на всех, и остальным магазинам
  // нужно время. Не успели — сохраняем то, что прочитали.
  const deadline = Date.now() + LEARNING_BUDGET_MS;
  let cut = false;
  for (const row of rows) {
    if (Date.now() > deadline) {
      cut = true;
      break;
    }
    const customer = customerFromRow(row);
    if (!customer.zernioConversationId || !customer.zernioAccountId) continue;
    const memory = (customer.state.consultant ?? {}) as {
      recent?: { role: string; text: string }[];
      relayed?: string[];
    };
    const ours = [
      ...(memory.recent ?? []).filter((t) => t.role === "assistant").map((t) => t.text),
      ...(memory.relayed ?? []).map(String),
    ];
    let tail;
    try {
      tail = await transport.tail(customer.zernioAccountId, customer.zernioConversationId);
    } catch {
      unread++;
      continue;
    }
    n++;
    lines.push(
      ...dialogLines(
        n,
        tail.map((m) => ({
          incoming: m.direction === "incoming",
          person: isPersonMessage(m, ours),
          scenario: sentByZernioScenario(m),
          text: (m.message ?? "").trim(),
          at: m.createdAt ?? null,
        })),
      ),
    );
  }
  const fresh = examplesFromExport(lines);
  let added = 0;
  if (fresh.length) {
    // Банк большой — условие записи по метке времени, не по всему значению (431).
    const write = await updateSettingStamped(ctx, EXAMPLES_KEY, (raw) => {
      const merged = mergeExamples(parseExampleBank(raw), fresh);
      added = merged.added;
      return merged.added ? serializeBank(merged.bank) : null;
    });
    if (write === "failed") {
      await release();
      return { ran: false, reason: "write_failed", dialogs: n, added: 0 };
    }
  }
  // Пары уже в банке: сбой уведомления не снимает отметку недели (повтор не нашёл бы
  // новых пар и не уведомил бы вовсе) — он только виден в результате.
  let notified = false;
  if (added > 0) {
    try {
      notified =
        (await notify(ctx, escapeHtml(learningNotice(await sellerLocaleSafe(ctx), added)))) > 0;
    } catch {
      notified = false;
    }
  }
  return {
    ran: true,
    dialogs: n,
    ...(unread ? { unread } : {}),
    ...(cut ? { cut: true } : {}),
    added,
    notified,
  };
}
