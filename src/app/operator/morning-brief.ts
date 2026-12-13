import { escapeHtml } from "@/channels/telegram/copy";
import type { ClientView } from "./operator.server";
import type { AttentionScreen } from "@/v4/screens/screens";

/**
 * Утренняя сводка оператору: кому позвонить сегодня. Чистая часть — отбор
 * клиентов и текст; отправка и отметка «один раз в день» — в
 * `morning-brief.server.ts`.
 */
export const MORNING_HOUR = 8;
/** Telegram режет сообщение на 4096 знаках; клиентов сверх этого числа — строкой «и ещё N». */
const MAX_LINES = 25;

type Row = { id: string; name: string; reasons: string[]; risk: number };

export function morningRows(
  clients: readonly (Pick<ClientView, "id" | "name" | "pulse" | "subscription" | "health"> & {
    status?: ClientView["status"];
  })[],
): Row[] {
  const rows: Row[] = [];
  for (const c of clients) {
    // Приостановленный уже обработан: его просрочка не должна вытеснять живых (см. suspendedCount).
    if (c.status === "suspended") continue;
    const reasons: string[] = [];
    let risk = 0;
    const p = c.pulse;
    if (p?.quiet) {
      risk += p.risk;
      if (p.ordersDropped)
        reasons.push(`оплаченные заказы ${p.recent} против ${p.previous} (${p.changePct}%)`);
      if (p.noLogin)
        reasons.push(
          p.daysSinceLogin === null
            ? "продавец не заходил 90+ дней"
            : `продавец не заходил ${p.daysSinceLogin} дн`,
        );
    }
    const s = c.subscription;
    if (s.state === "overdue" || s.state === "grace_over") {
      risk += 100;
      reasons.push(`подписка просрочена на ${Math.abs(s.daysLeft ?? 0)} дн`);
    } else if (s.state === "expiring") {
      risk += 40;
      reasons.push(`подписка истекает через ${Math.max(0, s.daysLeft ?? 0)} дн`);
    }
    if (c.health && !c.health.ok) {
      risk += 120;
      reasons.push(`сбой: ${(c.health.error ?? "бот не отвечает").slice(0, 120)}`);
    }
    if (reasons.length) rows.push({ id: c.id, name: c.name, reasons, risk });
  }
  return rows.sort((a, b) => b.risk - a.risk || a.name.localeCompare(b.name, "ru"));
}

export const PULSE_UNREAD_LINE = "⚠️ пульс клиентов не прочитан — затихших не видно";

/** Пульс не прочитан ни у одного клиента v2 (loadPulse упал): «затихших нет» тут не утверждаем. */
export function pulseUnread(clients: readonly Pick<ClientView, "pulse">[]): boolean {
  return clients.length > 0 && clients.every((c) => !c.pulse);
}

/** Сколько клиентов приостановлено: в строки сводки они не входят, идут одной итоговой строкой. */
export function suspendedCount(clients: readonly { status?: ClientView["status"] }[]): number {
  return clients.filter((c) => c.status === "suspended").length;
}

export const V4_UNREAD_LINE = "⚠️ магазины v4 не прочитаны — их дел не видно";
const LIGHT_RANK = { red: 0, yellow: 1, green: 2 } as const;

/**
 * Блок магазинов v4 (этап 10.2): светофор пульта (v4.attention) — сколько
 * магазинов, заказов за 2 дня, и кто горит: красные и жёлтые с первыми делами
 * (молчит бот — дело сторожа bot_silent). Магазинов v4 нет — пусто; не
 * прочитан — одна честная строка. Зелёные магазины строк не дают.
 */
export function v4MorningLines(
  screen: AttentionScreen | "unread" | null,
  names: Record<string, string>,
  base: string,
): string[] {
  if (screen === null) return [];
  if (screen === "unread") return [V4_UNREAD_LINE];
  if (screen.shops.length === 0) return [];
  const orders = screen.shops.reduce((a, s) => a + s.orders2d, 0);
  const lit = screen.shops
    .filter((s) => s.light !== "green")
    .sort(
      (a, b) =>
        LIGHT_RANK[a.light] - LIGHT_RANK[b.light] ||
        b.openCases - a.openCases ||
        a.botId.localeCompare(b.botId),
    );
  const head =
    `🆕 <b>Магазины v4</b>: ${screen.shops.length}, заказов за 2 дня ${orders}` +
    (lit.length ? `, горят ${lit.length}` : ", всё спокойно");
  const lines = [head];
  for (const s of lit.slice(0, MAX_LINES)) {
    const titles = [
      ...new Set(screen.cases.filter((c) => c.botId === s.botId).map((c) => c.title)),
    ].slice(0, 3);
    const mark = s.light === "red" ? "🔴" : "🟡";
    const name = escapeHtml(names[s.botId] ?? s.botId.slice(0, 8));
    lines.push(
      `${mark} <a href="${base}/operator/clients/${s.botId}">${name}</a> — открытых дел ${s.openCases}` +
        (titles.length ? `: ${titles.map(escapeHtml).join("; ")}` : ""),
    );
  }
  if (lit.length > MAX_LINES) lines.push(`…и ещё ${lit.length - MAX_LINES}`);
  return lines;
}

/** null — звонить некому, сообщение не шлём. */
export function morningText(
  rows: Row[],
  base: string,
  pulseMissing = false,
  suspended = 0,
  v4Lines: string[] = [],
): string | null {
  const v4Tail = v4Lines.length ? `\n\n${v4Lines.join("\n")}` : "";
  if (rows.length === 0 && !pulseMissing) {
    // Звонить некому, но в v4 что-то горит или не прочитано — шлём только блок v4.
    const v4Alarm = v4Lines.length > 1 || v4Lines[0] === V4_UNREAD_LINE;
    return v4Alarm ? `☀️ <b>Утро</b>${v4Tail}` : null;
  }
  const lines = rows
    .slice(0, MAX_LINES)
    .map(
      (r) =>
        `• <a href="${base}/operator/clients/${r.id}">${escapeHtml(r.name)}</a> — ${r.reasons
          .map(escapeHtml)
          .join("; ")}`,
    );
  if (rows.length > MAX_LINES) lines.push(`…и ещё ${rows.length - MAX_LINES}`);
  if (suspended > 0) lines.push(`⏸ приостановлено: ${suspended}`);
  if (pulseMissing) lines.push(PULSE_UNREAD_LINE);
  return `☀️ <b>Кому позвонить сегодня</b> (${rows.length})\n\n${lines.join("\n")}${v4Tail}`;
}

/** Дата и час по поясу платформы: день — ключ отметки «уже слали». */
export function localDayHour(now: Date, timeZone: string): { day: string; hour: number } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((x) => [x.type, x.value]),
  );
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}
