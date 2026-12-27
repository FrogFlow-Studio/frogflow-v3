import { zonedDayToUtc } from "@/core/export/csv";
import { rejectedForSure } from "@/channels/telegram/api";
import { builderDb } from "@/core/builder/db";
import type { Row } from "@/core/builder/engine";
import { INVOICES } from "@/core/builder/engine/blocks/pay";
import type { BotSpec } from "@/core/builder/spec";
import { moneyOf, refundLeft, type MoneyRow } from "@/core/builder/money";
import { eachPage } from "@/core/db/page";
import { UserError } from "@/core/i18n/user-error";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { serverFailure } from "@/lib/server-failure";
import { assertBuilderOn } from "./builder.server";
import { specs } from "./builder-tables.server";

/** Деньги «Своего бота»: возврат клиенту и отчёт за месяц или год. */

const fail = (what: string, error: { message: string }) =>
  serverFailure(`Конструктор, ${what}: ${error.message}`);

/** Журналы оплат: у работающего бота и у черновика таблица может называться по-разному. */
export const moneyTables = (all: BotSpec[]) => [
  ...new Set(["payments", ...all.flatMap((s) => (s.payments ? [s.payments.table] : []))]),
];

/**
 * Вернуть деньги клиенту. Звёзды возвращает Telegram: сперва он, потом журнал. Телеграм второй раз
 * те же Звёзды не вернёт, поэтому после сбоя кнопку можно нажать ещё раз. Остальное продавец
 * возвращает сам в своей кассе или банке, бот записывает возврат и пишет клиенту.
 * was — сколько было возвращено, когда продавец открыл форму: вторая вкладка не вернёт дважды.
 */
export async function refundPayment(
  ctx: TenantContext,
  input: { id: number; amount: number; was: number },
  actor: string,
): Promise<{ stillRenews: boolean }> {
  assertBuilderOn(ctx);
  if (!ctx.tenant.telegramTokenEnc)
    throw new UserError(
      "err.builder.notLive",
      "Бот сейчас не запущен, ответ клиенту не уйдёт. Запустите бота и нажмите ещё раз.",
    );
  const { data, error } = await builderDb(ctx.db)
    .from("records")
    .select("data")
    .eq("bot_id", ctx.tenant.id)
    .in("table_key", moneyTables(await specs(ctx)))
    .eq("id", input.id)
    .maybeSingle();
  if (error) throw fail("возврат", error);
  const pay = data?.data as Row | undefined;
  const left = pay ? refundLeft(pay) : 0;
  const was = Number(pay?.refunded ?? 0);
  if (!pay || !left || was !== input.was)
    throw new UserError(
      "err.builder.refundGone",
      "Эти деньги уже возвращены или платёж изменился. Обновите страницу.",
    );
  const stars = pay.provider === "stars";
  if (!(input.amount > 0) || input.amount > left || (stars && input.amount !== left))
    throw new UserError(
      "err.builder.refundSum",
      "Вернуть можно не больше, чем клиент заплатил. Проверьте сумму.",
    );
  const chatId = String(pay.chat_id ?? "");
  if (!chatId)
    throw new UserError(
      "err.builder.refundNobody",
      "Данные этого клиента удалены, вернуть деньги через бота нельзя.",
    );
  const { api } = await import("./customer-notify.server");
  const tg = api(ctx);
  const paymentId = String(pay.id);
  let stillRenews = false;
  if (stars) {
    const who = { user_id: Number(chatId), telegram_payment_charge_id: paymentId };
    const r = await tg.call("refundStarPayment", who);
    if (!r.ok && !/ALREADY_REFUNDED/i.test(r.description ?? ""))
      throw rejectedForSure(r)
        ? new UserError(
            "err.builder.refundRefused",
            "Telegram не вернул Звёзды: {why}. Деньги остались у вас.",
            { why: r.description ?? "" },
          )
        : new UserError(
            "err.builder.refundUnknown",
            "Telegram не ответил. Нажмите ещё раз: дважды одни и те же Звёзды он не вернёт.",
          );
    if (await isMonthly(ctx, pay)) {
      const off = await tg.call("editUserStarSubscription", { ...who, is_canceled: true });
      stillRenews = !off.ok;
    }
  }
  const { builderMoney } = await import("@/channels/telegram/builder/handle.server");
  const { versionOf } = await import("@/channels/telegram/builder/acquirer.server");
  const noted = await builderMoney(ctx, tg, await versionOf(ctx), {
    kind: "refund",
    chatId,
    paymentId,
    provider: String(pay.provider),
    amount: input.amount,
    was,
    by: actor,
  });
  // Про Звёзды Telegram мог написать боту раньше нас: возврат уже в журнале.
  if (!noted && !stars)
    throw new UserError(
      "err.builder.refundGone",
      "Эти деньги уже возвращены или платёж изменился. Обновите страницу.",
    );
  return { stillRenews };
}

async function isMonthly(ctx: TenantContext, pay: Row): Promise<boolean> {
  if (!pay.invoice_id) return false;
  const { data, error } = await builderDb(ctx.db)
    .from("records")
    .select("data")
    .eq("bot_id", ctx.tenant.id)
    .eq("table_key", INVOICES)
    .eq("ref", String(pay.invoice_id))
    .order("id")
    .limit(1);
  if (error) throw fail("возврат, счёт", error);
  return (data[0]?.data as Row | undefined)?.monthly === true;
}

/** Сколько пришло и сколько вернули: за месяц по дням или за год по месяцам, время магазина. */
export async function moneyReport(ctx: TenantContext, period: string) {
  assertBuilderOn(ctx);
  const year = period.length === 4;
  const from = year ? `${period}-01-01` : `${period}-01`;
  const to = year
    ? `${period}-12-31`
    : new Date(Date.UTC(Number(period.slice(0, 4)), Number(period.slice(5)), 0))
        .toISOString()
        .slice(0, 10);
  const rows: MoneyRow[] = [];
  const tables = moneyTables(await specs(ctx));
  await eachPage<{ data: Row; created_at: string }>(
    (a, b) =>
      builderDb(ctx.db)
        .from("records")
        .select("data, created_at")
        .eq("bot_id", ctx.tenant.id)
        .in("table_key", tables)
        .gte("created_at", zonedDayToUtc(from, ctx.timezone))
        .lte("created_at", zonedDayToUtc(to, ctx.timezone, true))
        .order("id")
        .range(a, b) as never,
    "Конструктор, отчёт по деньгам",
    (page) => void rows.push(...page.map((r) => ({ at: r.created_at, data: r.data }))),
  );
  return { period, currencies: moneyOf(rows, ctx.timezone, year) };
}
