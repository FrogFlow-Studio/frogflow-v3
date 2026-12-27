import type { Lang } from "@/core/builder/spec";
import { holdCode, unpaidKey } from "./codes";
import { SYSTEM } from "../i18n";
import { money } from "../money";
import type { Block, BlockContext, Inbound, OutButton, Row, Vars } from "../types";
import { snapshot } from "../snapshot";
import { render } from "../template";

/** Таблица счетов бота: пишут блоки оплаты, читает сверка. */
export const INVOICES = "invoices";

/**
 * Блок «pay.invoice»: выставляет счёт и сразу идёт дальше (обычно к сообщению «после оплаты
 * пришлём доступ»). Оплату подтверждает только эквайер: тогда придёт событие оплаты и
 * сработает payments.onPaid; сам блок «оплачено» не пишет.
 *
 * params:
 *   product      код товара (для access.invite и отчётов)
 *   title        {ru,...} название в счёте
 *   description  {ru,...}
 *   amount       число или шаблон "{order.total}"
 *   currency     "XTR" (Telegram Stars), "KZT", ...; по умолчанию "KZT"
 *   provider     касса владельца (acquirers.ts) или без неё — все подключённые; для XTR "stars"
 *   saveAs       переменная счёта, по умолчанию "invoice"
 *   onPaid       шаг после оплаты этого счёта; без него payments.onPaid
 *
 *   remindAfter  через сколько минут напомнить о неоплаченном счёте
 *   cancelAfter  через сколько минут отменить его: заказ снимается, товар и код свободны
 *   monthly      Звёздами каждый месяц, пока клиент не отключит (только XTR)
 *
 * Счёт хранит и сам заказ (vars): к моменту оплаты клиент мог начать заново.
 */

type Text = Partial<Record<Lang, string>>;
const isText = (v: unknown): v is Text =>
  typeof v === "object" && v !== null && Object.values(v).every((s) => typeof s === "string");

/** Товар, название и сумма из params; null — сумма не посчиталась, счёт выставлять нельзя. */
function invoiceParams(ctx: BlockContext) {
  const p = ctx.params;
  const product = typeof p.product === "string" && p.product ? p.product : "item";
  const raw = typeof p.amount === "string" ? Number(render(p.amount, ctx.conv.vars)) : p.amount;
  const currency = typeof p.currency === "string" ? p.currency.toUpperCase() : "KZT";
  const bill = billFor(ctx);
  const free = bill !== null && bill.total === 0;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) return null;
  // Звёзды целые; у тенге и прочих — до тиынов.
  const amount = currency === "XTR" ? Math.round(raw) : Math.round(raw * 100) / 100;
  if (amount <= 0 && !free) return null;
  const title = (isText(p.title) ? ctx.t(p.title) : product).slice(0, 32);
  const saveAs = typeof p.saveAs === "string" && p.saveAs ? p.saveAs : "invoice";
  return { product, currency, amount, title, saveAs, bill };
}

/** Расчёт pay.terms, из которого берётся сумма: {bill.now}. */
function billFor(ctx: BlockContext): Row | null {
  const name = /^\{([a-z][a-z0-9_]*)\.now\}$/.exec(String(ctx.params.amount))?.[1];
  const v = name ? ctx.conv.vars[name] : null;
  return typeof v === "object" && v !== null && typeof v.now === "number" && "gift_left" in v
    ? v
    : null;
}

/** Ключ оплаченного расчёта: второй раз за него не платят. */
export const billKey = (id: unknown) => `bill:${String(id)}`;

/** Расчёт ещё можно оплатить: не оплачен, а его код никто не потратил. Иначе — куда идти. */
async function openBill(ctx: BlockContext, bill: Row | null, invoice: string) {
  if (!bill) return null;
  const key = billKey(bill.id);
  if ((await ctx.store.claimedKeys(key)).has(key)) {
    ctx.effects.messages.push({ chatId: ctx.conv.chatId, text: ctx.t(SYSTEM.billPaid) });
    return "stop" as const;
  }
  if (!bill.code) return null;
  const code = {
    code: String(bill.code),
    kind: String(bill.code_kind),
    ...(typeof bill.code_limit === "number" ? { limit: bill.code_limit } : {}),
  };
  if (await holdCode(ctx, code, invoice, typeof bill.order === "string" ? bill.order : undefined))
    return null;
  ctx.effects.messages.push({ chatId: ctx.conv.chatId, text: ctx.t(SYSTEM.codeGone) });
  return "fail" as const;
}

/** Задачи по неоплаченному счёту: !unpaid:remind:<счёт> и !unpaid:over:<счёт>. */
export const UNPAID = "!unpaid:";
/** Код держится за счётом не вечно, даже если владелец срока не поставил. */
const CODE_HOLD_MIN = 48 * 60;

function chase(ctx: BlockContext, id: string, holds: boolean) {
  const num = (v: unknown) => (typeof v === "number" && v > 0 ? v : 0);
  const over = num(ctx.params.cancelAfter) || (holds ? CODE_HOLD_MIN : 0);
  const remind = num(ctx.params.remindAfter);
  const put = (what: "remind" | "over", minutes: number) =>
    ctx.effects.jobs.push({
      op: "put",
      vars: "{}",
      job: {
        key: unpaidKey(ctx.conv.chatId, what, id),
        chatId: ctx.conv.chatId,
        step: `${UNPAID}${what}:${id}`,
        at: new Date(ctx.now.getTime() + minutes * 60_000).toISOString(),
      },
    });
  // Напоминать позже отмены незачем.
  if (remind && (!over || remind < over)) put("remind", remind);
  if (over) put("over", over);
}

/** Что счёт помнит о расчёте. */
const billRow = (bill: Row | null): Row =>
  bill
    ? {
        bill: bill.id ?? null,
        rest: bill.rest ?? 0,
        ...(bill.code ? { code: bill.code } : {}),
        ...(bill.gift
          ? { gift: bill.gift, gift_left: bill.gift_left ?? 0, gift_table: bill.code_table ?? "" }
          : {}),
      }
    : {};

/** Что счёт помнит до оплаты: переменные заказа и куда идти потом. */
const order = (ctx: BlockContext) => ({
  vars: snapshot(ctx.conv.vars),
  ...(typeof ctx.params.onPaid === "string" ? { on_paid: ctx.params.onPaid } : {}),
  ...paysOrder(ctx),
});

/** Счёт за заказ из каталога: сумма или название берутся из него, а не просто заказ был раньше. */
function paysOrder(ctx: BlockContext): { order_id?: string } {
  const bill = billFor(ctx);
  if (typeof bill?.order === "string") return { order_id: bill.order };
  const used = JSON.stringify([ctx.params.amount, ctx.params.title]);
  for (const [name, v] of Object.entries(ctx.conv.vars))
    if (
      typeof v === "object" &&
      v !== null &&
      typeof v.id === "string" &&
      typeof v.items === "string" &&
      used.includes(`{${name}.`)
    )
      return { order_id: v.id };
  return {};
}

export const payInvoice: Block = {
  async run(ctx: BlockContext) {
    const p = ctx.params;
    const inv = invoiceParams(ctx);
    if (!inv) return "fail";
    const { product, currency, amount, title, saveAs, bill } = inv;
    const monthly = currency === "XTR" && p.monthly === true;
    const provider =
      currency === "XTR" ? "stars" : typeof p.provider === "string" ? p.provider : "acquirer";
    const id = String(await ctx.store.nextSeq("invoice"));
    const stop = await openBill(ctx, bill, id);
    if (stop) return stop;
    if (amount === 0) return nothingToPay(ctx, inv, id);
    chase(ctx, id, !!bill?.code);
    const description = (isText(p.description) ? ctx.t(p.description) : title).slice(0, 255);
    ctx.effects.invoices.push({
      id,
      chatId: ctx.conv.chatId,
      product,
      title,
      description,
      amount,
      currency,
      provider,
      lang: ctx.conv.lang,
      ...(monthly ? { monthly } : {}),
    });
    ctx.conv.vars[saveAs] = { id, amount, currency, product };
    ctx.effects.rows.push({
      table: INVOICES,
      row: {
        id,
        chat_id: ctx.conv.chatId,
        product,
        title,
        description,
        amount,
        currency,
        provider,
        ...(monthly ? { monthly } : {}),
        status: "open",
        ...billRow(bill),
        ...order(ctx),
      },
    });
    return "next";
  },
};

/** Код покрыл всю сумму: счёт закрыт сразу, движок запишет это в журнал и выдаст оплаченное. */
function nothingToPay(
  ctx: BlockContext,
  inv: NonNullable<ReturnType<typeof invoiceParams>>,
  id: string,
) {
  const { product, currency, title, saveAs, bill } = inv;
  ctx.conv.vars[saveAs] = { id, amount: 0, currency, product };
  ctx.effects.rows.push({
    table: INVOICES,
    row: {
      id,
      chat_id: ctx.conv.chatId,
      product,
      title,
      amount: 0,
      currency,
      provider: "code",
      status: "paid",
      ...billRow(bill),
      ...order(ctx),
    },
  });
  return "paid" as const;
}

/**
 * Блок «pay.transfer»: перевод на Kaspi или карту. Показывает сумму и реквизиты и ждёт, пока
 * клиент нажмёт «Перевод сделан» или пришлёт чек. Продавец получает сообщение с кнопками
 * «Деньги пришли» и «Не пришли»; оплату засчитывает только его нажатие (payments.onPaid).
 * Нажатие и чек обрабатывает движок (reportTransfer): кнопка должна работать и тогда, когда
 * клиент успел уйти в другой раздел.
 *
 * params: product, title, amount, currency, saveAs — как у pay.invoice, и
 *   to        куда переводить: строка или {ru,...}, например "Kaspi +7 701 123 45 67, Айгуль А."
 *   provider  как назвать способ в журнале, по умолчанию "kaspi"
 *   text      {ru,...} свой текст; {amount} и {to} подставятся
 */
export const payTransfer: Block = {
  async run(ctx: BlockContext, input?: Inbound) {
    const p = ctx.params;
    if (input) {
      const id = typeof ctx.conv.vars._transfer === "string" ? ctx.conv.vars._transfer : null;
      ctx.effects.messages.push({
        chatId: ctx.conv.chatId,
        text: ctx.t(SYSTEM.transferHint),
        ...(id ? { buttons: [transferButton(ctx.t, id)] } : {}),
      });
      return "wait";
    }
    const inv = invoiceParams(ctx);
    const to = isText(p.to) ? ctx.t(p.to) : typeof p.to === "string" ? p.to : "";
    if (!inv || !to || inv.currency === "XTR") return "fail";
    const { product, currency, amount, title, saveAs, bill } = inv;
    const provider =
      typeof p.provider === "string" && /^[a-z0-9_]{1,20}$/.test(p.provider) ? p.provider : "kaspi";
    const id = String(await ctx.store.nextSeq("invoice"));
    const stop = await openBill(ctx, bill, id);
    if (stop) return stop;
    if (amount === 0) return nothingToPay(ctx, inv, id);
    chase(ctx, id, !!bill?.code);
    ctx.conv.vars[saveAs] = { id, amount, currency, product };
    ctx.effects.rows.push({
      table: INVOICES,
      row: {
        id,
        chat_id: ctx.conv.chatId,
        product,
        title,
        amount,
        currency,
        provider,
        method: "transfer",
        to,
        status: "open",
        ...billRow(bill),
        ...order(ctx),
      },
    });
    ctx.conv.vars._transfer = id;
    // Сумму и реквизиты подставляем сами: переменных с такими именами в разговоре может не быть.
    const { amount: a0, to: t0 } = ctx.conv.vars;
    ctx.conv.vars.amount = money(amount, currency);
    ctx.conv.vars.to = to;
    const text = ctx.t(isText(p.text) ? p.text : SYSTEM.transferAsk);
    restore(ctx.conv.vars, "amount", a0);
    restore(ctx.conv.vars, "to", t0);
    ctx.effects.messages.push({
      chatId: ctx.conv.chatId,
      text,
      buttons: [transferButton(ctx.t, id)],
    });
    return "wait";
  },
};

function restore(vars: Vars, key: string, value: Vars[string] | undefined) {
  if (value === undefined) delete vars[key];
  else vars[key] = value;
}

export function transferButton(t: BlockContext["t"], invoiceId: string): OutButton {
  return { text: t(SYSTEM.transferPaidButton), data: `k:${invoiceId}`, style: "success" };
}
