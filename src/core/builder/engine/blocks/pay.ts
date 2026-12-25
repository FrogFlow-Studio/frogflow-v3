import type { Lang } from "@/core/builder/spec";
import type { Block, BlockContext } from "../types";
import { render } from "../template";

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
 */

type Text = Partial<Record<Lang, string>>;
const isText = (v: unknown): v is Text =>
  typeof v === "object" && v !== null && Object.values(v).every((s) => typeof s === "string");

export const payInvoice: Block = {
  async run(ctx: BlockContext) {
    const p = ctx.params;
    const product = typeof p.product === "string" && p.product ? p.product : "item";
    const raw = typeof p.amount === "string" ? Number(render(p.amount, ctx.conv.vars)) : p.amount;
    const currency = typeof p.currency === "string" ? p.currency.toUpperCase() : "KZT";
    if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return "fail";
    // Звёзды целые; у тенге и прочих — до тиынов.
    const amount = currency === "XTR" ? Math.round(raw) : Math.round(raw * 100) / 100;
    if (amount <= 0) return "fail";
    const provider =
      currency === "XTR" ? "stars" : typeof p.provider === "string" ? p.provider : "acquirer";
    const id = String(await ctx.store.nextSeq("invoice"));
    const title = (isText(p.title) ? ctx.t(p.title) : product).slice(0, 32);
    const description = (isText(p.description) ? ctx.t(p.description) : title).slice(0, 255);
    const invoice = {
      id,
      chatId: ctx.conv.chatId,
      product,
      title,
      description,
      amount,
      currency,
      provider,
    };
    ctx.effects.invoices.push(invoice);
    ctx.effects.rows.push({
      table: "invoices",
      row: { id, chat_id: ctx.conv.chatId, product, amount, currency, provider, status: "open" },
    });
    const saveAs = typeof p.saveAs === "string" && p.saveAs ? p.saveAs : "invoice";
    ctx.conv.vars[saveAs] = { id, amount, currency, product };
    return "next";
  },
};
