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
  buyerName?: string | null;
  kind?: string | null;
};

export type MoneyBook = { book: "billing" | "sales"; currency: string; minor: number };

export type DeskShop = { botId: string; blockers?: string[]; balanceMicroUsd?: number };

export type OperatorDesk = {
  unbooked: DeskCase[];
  silence: DeskCase[];
  walletEmpty: DeskShop[];
  channel: DeskCase[];
  preflight: DeskShop[];
  delivery: DeskCase[];
  books: MoneyBook[];
  /** Сумма книги платформы в KZT. Другие валюты остаются в books. */
  billingMinor: number;
  /** Сумма выручки магазина в KZT. Другие валюты остаются в books. */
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
      buyerName: (row.buyer_name as string | null) ?? null,
      kind: (row.kind as string | null) ?? null,
    };
  });
}

function booksOf(raw: unknown): MoneyBook[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((r) => {
    const row = r as Row;
    const book = row.book === "billing" ? "billing" : "sales";
    return { book, currency: String(row.currency), minor: Number(row.minor) };
  });
}

function minorOf(books: MoneyBook[], book: MoneyBook["book"], currency: string): number {
  return books.find((b) => b.book === book && b.currency === currency)?.minor ?? 0;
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
    books: booksOf(raw.books),
    billingMinor: minorOf(booksOf(raw.books), "billing", "KZT"),
    salesMinor: minorOf(booksOf(raw.books), "sales", "KZT"),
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

export function unbookedLine(orderNo: number | null, shop?: string, buyer?: string | null): string {
  const base =
    orderNo == null ? "Оплата не легла в книгу" : `Оплата не легла в книгу · №${orderNo}`;
  return [base, shop, buyer].filter((p) => p).join(" · ");
}

export function silenceLine(shop?: string, buyer?: string | null): string {
  return ["Покупатель молчит дольше 10 минут", shop, buyer].filter((p) => p).join(" · ");
}

export function walletLine(shop?: string): string {
  return ["Кошелёк ИИ пуст", shop].filter((p) => p).join(" · ");
}

export function channelLine(shop?: string): string {
  return ["Канал молчит", shop].filter((p) => p).join(" · ");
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
  books: MoneyBook[];
  confirmedInvoices: number;
  unpaidInvoices: number;
}): { billing: string; sales: string } {
  const line = (book: MoneyBook["book"]) => {
    const rows = input.books.filter((b) => b.book === book && b.minor !== 0);
    if (rows.length === 0) return "0.00";
    return rows.map((b) => `${(b.minor / 100).toFixed(2)} ${b.currency}`).join(", ");
  };
  return {
    billing: [
      "Книга платформы",
      `Продления ${input.confirmedInvoices}`,
      `Счета ${input.confirmedInvoices}`,
      input.unpaidInvoices > 0
        ? `Неоплаченный счёт ${input.unpaidInvoices}`
        : "Неоплаченных счетов нет",
      `Выручка платформы ${line("billing")}`,
    ].join("\n"),
    sales: `Выручка магазина ${line("sales")}`,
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
