import type { Lang } from "@/core/builder/spec";
import { SYSTEM } from "../i18n";
import { money } from "../money";
import type { Block, BlockContext, Inbound, OutButton, Vars } from "../types";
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
 *   provider     "stars" или имя эквайера; для XTR всегда "stars"
 *   saveAs       переменная счёта, по умолчанию "invoice"
 *   onPaid       шаг после оплаты этого счёта; без него payments.onPaid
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
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return null;
  // Звёзды целые; у тенге и прочих — до тиынов.
  const amount = currency === "XTR" ? Math.round(raw) : Math.round(raw * 100) / 100;
  if (amount <= 0) return null;
  const title = (isText(p.title) ? ctx.t(p.title) : product).slice(0, 32);
  const saveAs = typeof p.saveAs === "string" && p.saveAs ? p.saveAs : "invoice";
  return { product, currency, amount, title, saveAs };
}

/** Что счёт помнит до оплаты: переменные заказа и куда идти потом. */
const order = (ctx: BlockContext) => ({
  vars: snapshot(ctx.conv.vars),
  ...(typeof ctx.params.onPaid === "string" ? { on_paid: ctx.params.onPaid } : {}),
  ...paysOrder(ctx),
});

/** Счёт за заказ из каталога: сумма или название берутся из него, а не просто заказ был раньше. */
function paysOrder(ctx: BlockContext): { order_id?: string } {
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
    const { product, currency, amount, title, saveAs } = inv;
    const provider =
      currency === "XTR" ? "stars" : typeof p.provider === "string" ? p.provider : "acquirer";
    const id = String(await ctx.store.nextSeq("invoice"));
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
    });
    ctx.conv.vars[saveAs] = { id, amount, currency, product };
    ctx.effects.rows.push({
      table: INVOICES,
      row: {
        id,
        chat_id: ctx.conv.chatId,
        product,
        amount,
        currency,
        provider,
        status: "open",
        ...order(ctx),
      },
    });
    return "next";
  },
};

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
    const { product, currency, amount, title, saveAs } = inv;
    const provider =
      typeof p.provider === "string" && /^[a-z0-9_]{1,20}$/.test(p.provider) ? p.provider : "kaspi";
    const id = String(await ctx.store.nextSeq("invoice"));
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
        status: "open",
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
