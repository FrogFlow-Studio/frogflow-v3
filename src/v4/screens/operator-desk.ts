import { closeCase } from "../core/cases/cases";
import type { V4Db } from "../core/db";

/**
 * Стол оператора. Читает дела и две книги. «Оплачено» отсюда не пишется,
 * флаг обслуживания не ставится. Чек по-прежнему принимает продавец.
 */

export type DeskCase = {
  id: string;
  botId: string;
  orderId?: string | null;
  orderNo?: number | null;
  buyerId?: string | null;
};

export type DeskShop = { botId: string; blockers?: string[]; balanceMicroUsd?: number };

export type OperatorDesk = {
  unbooked: DeskCase[];
  silence: DeskCase[];
  walletEmpty: DeskShop[];
  channel: DeskCase[];
  preflight: DeskShop[];
  delivery: DeskCase[];
  billingMinor: number;
  salesMinor: number;
  confirmedInvoices: number;
  unpaidInvoices: number;
};

type Row = Record<string, unknown>;

function cases(raw: unknown): DeskCase[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((r) => {
    const row = r as Row;
    return {
      id: String(row.id),
      botId: String(row.bot_id),
      orderId: (row.order_id as string | null) ?? null,
      orderNo: row.order_no == null ? null : Number(row.order_no),
      buyerId: (row.buyer_id as string | null) ?? null,
    };
  });
}

function shops(raw: unknown): DeskShop[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((r) => {
    const row = r as Row;
    const blockers = Array.isArray(row.blockers) ? row.blockers.map(String) : undefined;
    return {
      botId: String(row.bot_id),
      blockers,
      balanceMicroUsd: row.balance_micro_usd == null ? undefined : Number(row.balance_micro_usd),
    };
  });
}

export function parseDesk(raw: Row): OperatorDesk {
  return {
    unbooked: cases(raw.unbooked),
    silence: cases(raw.silence),
    walletEmpty: shops(raw.wallet_empty),
    channel: cases(raw.channel),
    preflight: shops(raw.preflight),
    delivery: cases(raw.delivery),
    billingMinor: Number(raw.billing_minor ?? 0),
    salesMinor: Number(raw.sales_minor ?? 0),
    confirmedInvoices: Number(raw.confirmed_invoices ?? 0),
    unpaidInvoices: Number(raw.unpaid_invoices ?? 0),
  };
}

export async function loadOperatorDesk(db: V4Db, now?: Date): Promise<OperatorDesk> {
  const args: Record<string, unknown> = {};
  if (now) args.p_now = now.toISOString();
  const raw = (await db.call("operator_desk", args))[0]?.operator_desk as Row | undefined;
  if (!raw) return parseDesk({});
  return parseDesk(raw);
}

const BLOCKER: Record<string, string> = {
  no_products: "нет товаров",
  no_payment_method: "нет способа оплаты",
};

export function unbookedLine(orderNo: number | null): string {
  return orderNo == null ? "Оплата не легла в книгу" : `Оплата не легла в книгу · №${orderNo}`;
}

export function silenceLine(): string {
  return "Покупатель молчит дольше 10 минут";
}

export function walletLine(): string {
  return "Кошелёк ИИ пуст";
}

export function channelLine(): string {
  return "Канал молчит";
}

export function preflightLine(blockers: string[]): string {
  const words = blockers.map((b) => BLOCKER[b] ?? b);
  return `Предполёт не пускает${words.length ? `: ${words.join(", ")}` : ""}`;
}

export function deliveryLine(orderNo: number | null): string {
  return orderNo == null ? "Выдача не дошла" : `Выдача не дошла · №${orderNo}`;
}

/** Две кнопки дела. Ни одна не пишет покупателю «оплачено». */
export function caseButtons(): { openShop: string; close: string } {
  return { openShop: "Открыть магазин", close: "Закрыть" };
}

/** Здоровье кронов и вебхуков — из Внимания, когда канал красный. */
export function healthLinks(channelRed: boolean): string[] {
  return channelRed ? ["/operator/health", "/operator/crons"] : [];
}

export type ClientCardInput = {
  botId: string;
  name: string;
  niche: string;
  modules: string[];
  tokenSet: boolean;
  channels: string[];
  team: string[];
  note: string;
  paused: boolean;
  servedBy: string;
};

/** Карточка клиента. Журнал — отсюда, не равный вход рядом с Вниманием. */
export function clientCard(input: ClientCardInput): string {
  return [
    input.name,
    `Ниша ${input.niche}`,
    `Модули ${input.modules.join(", ") || "—"}`,
    input.tokenSet ? "Токен у оператора" : "Токена нет",
    `Каналы ${input.channels.join(", ") || "—"}`,
    `Команда ${input.team.join(", ") || "—"}`,
    `Заметка ${input.note || "—"}`,
    input.paused ? "Пауза" : "Без паузы",
    `served_by ${input.servedBy}`,
    `Журнал /operator/clients/${input.botId}?tab=log`,
  ].join("\n");
}

export function moneyBoard(input: {
  billingMinor: number;
  salesMinor: number;
  confirmedInvoices: number;
  unpaidInvoices: number;
  currency: string;
}): { billing: string; sales: string } {
  const money = (minor: number) => `${(minor / 100).toFixed(2)} ${input.currency}`;
  return {
    billing: [
      "Книга платформы",
      `Продления ${input.confirmedInvoices}`,
      `Счета ${input.confirmedInvoices}`,
      input.unpaidInvoices > 0
        ? `Неоплаченный счёт ${input.unpaidInvoices}`
        : "Неоплаченных счетов нет",
      `Выручка платформы ${money(input.billingMinor)}`,
    ].join("\n"),
    sales: `Выручка магазина ${money(input.salesMinor)}`,
  };
}

/** Лиды и заявки на модуль не стоят в одном списке с застрявшим магазином. */
export function splitQueue(kinds: string[]): { leads: string[]; stuck: string[] } {
  const lead = new Set(["lead", "module_request"]);
  return {
    leads: kinds.filter((k) => lead.has(k)),
    stuck: kinds.filter((k) => !lead.has(k)),
  };
}

export type OperatorAction = "open_shop" | "close" | "mark_paid";

/**
 * Кнопка оператора. «Оплачено» не пишется: чек принимает продавец.
 * Открыть магазин — только адрес, без записи в базу.
 */
export async function operatorPress(
  db: V4Db,
  input: { action: OperatorAction; botId: string; caseId?: string; by: string },
): Promise<{ ok: boolean; href: string | null; wrotePaid: false }> {
  if (input.action === "mark_paid") return { ok: false, href: null, wrotePaid: false };
  if (input.action === "open_shop") {
    return { ok: true, href: `/operator/clients/${input.botId}`, wrotePaid: false };
  }
  if (!input.caseId) return { ok: false, href: null, wrotePaid: false };
  const closed = await closeCase(db, {
    botId: input.botId,
    caseId: input.caseId,
    note: "Закрыл оператор, оплату не подтверждал",
    by: input.by,
  });
  return { ok: closed.ok, href: null, wrotePaid: false };
}
