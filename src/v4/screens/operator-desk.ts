import { closeCase } from "../core/cases/cases";
import type { V4Db } from "../core/db";
import type { CaseKind } from "../core/cases/cases";
import { attention, CASE_CARDS } from "./screens";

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
  /** Деньги по книгам и валютам: валюты не складываются, итога «в тенге» нет (23.4). */
  books: MoneyBook[];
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
  empty_descriptions: "пустое описание",
  open_cases: "открытые дела",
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

/**
 * Денежное дело со стола не закрывается: «Закрыть» иначе только гасит сигнал
 * и не кладёт оплату в книгу. «Оплачено» отсюда не пишется.
 */
const MONEY_KINDS = new Set([
  "underpaid",
  "payment_on_closed",
  "payment_unmatched",
  "currency_mismatch",
  "chargeback",
  "payment_without_order",
]);

export function isMoneyCase(kind: string | null | undefined): boolean {
  return kind != null && MONEY_KINDS.has(kind);
}

export const MONEY_STAYS = "Со стола не проводится";

export function caseTitleRu(kind: string): string {
  return CASE_CARDS[kind as CaseKind]?.title.ru ?? kind;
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
      `Подтверждённые счета ${input.confirmedInvoices}`,
      input.unpaidInvoices > 0
        ? `Неоплаченный счёт ${input.unpaidInvoices}`
        : "Неоплаченных счетов нет",
      `Выручка книги платформы ${line("billing")}`,
    ].join("\n"),
    sales: `Выручка магазина ${line("sales")}`,
  };
}

const LEAD_KINDS = new Set(["lead", "module_request"]);

/** Лиды и заявки на модуль не стоят в одном списке с застрявшим магазином. */
export function splitQueue(kinds: string[]): { leads: string[]; stuck: string[] } {
  return {
    leads: kinds.filter((k) => LEAD_KINDS.has(k)),
    stuck: kinds.filter((k) => !LEAD_KINDS.has(k)),
  };
}

export type QueueCase = {
  id: string;
  botId: string;
  shop: string;
  kind: string;
  title: string;
};

/** Те же два списка, но делами: магазин, вид и заголовок, не имя вида. */
export function splitQueueCases(items: QueueCase[]): { leads: QueueCase[]; stuck: QueueCase[] } {
  return {
    leads: items.filter((i) => LEAD_KINDS.has(i.kind)),
    stuck: items.filter((i) => !LEAD_KINDS.has(i.kind)),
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
  const screen = await attention(db);
  let kind: string | null = screen.cases.find((c) => c.id === input.caseId)?.kind ?? null;
  if (!kind) {
    const desk = await loadOperatorDesk(db);
    kind = desk.unbooked.find((c) => c.id === input.caseId)?.kind ?? null;
  }
  if (isMoneyCase(kind)) return { ok: false, href: null, wrotePaid: false };
  const closed = await closeCase(db, {
    botId: input.botId,
    caseId: input.caseId,
    note: "Закрыл оператор, оплату не подтверждал",
    by: input.by,
  });
  return { ok: closed.ok, href: null, wrotePaid: false };
}
