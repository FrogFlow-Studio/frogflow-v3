import type { Lang } from "@/core/builder/spec";
import { SYSTEM } from "../i18n";
import { money } from "../money";
import { render } from "../template";
import type { Block, BlockContext } from "../types";
import { ticketCode } from "./ticket";

/**
 * Блок «gift.issue»: подарочный сертификат на сумму. Ставится в цепочку после оплаты. Сертификат —
 * строка таблицы: code, amount, left. Тот, кому его подарили, вводит код в блоке pay.terms; что не
 * потратил, остаётся на следующий раз.
 *
 * params:
 *   amount    на какую сумму: число или шаблон, по умолчанию "{payment.amount}"
 *   currency  по умолчанию "KZT": купить сертификат можно и за Звёзды, а номинал в тенге
 *   table     таблица сертификатов, по умолчанию gifts
 *   days      сколько дней действует; без него бессрочный
 *   text      {ru,...} свой текст; {gift.code}, {gift.sum}, {gift.until}
 *
 * За одну оплату один сертификат. Переменная gift: code, sum, until.
 */
type Text = Partial<Record<Lang, string>>;
const isText = (v: unknown): v is Text =>
  typeof v === "object" && v !== null && Object.values(v).every((s) => typeof s === "string");

export const giftIssue: Block = {
  async run(ctx: BlockContext) {
    const p = ctx.params;
    const pay = ctx.conv.vars.payment;
    if (typeof pay !== "object" || pay === null || pay.status !== "paid") return "fail";
    const raw =
      typeof p.amount === "number"
        ? p.amount
        : Number(
            render(typeof p.amount === "string" ? p.amount : "{payment.amount}", ctx.conv.vars),
          );
    if (!Number.isFinite(raw) || raw <= 0) return "fail";
    const amount = Math.round(raw * 100) / 100;
    const claim = await ctx.store.claim(
      `gift-issue:${ctx.step}:${String(pay.id)}`,
      ctx.conv.chatId,
    );
    if (claim !== "claimed") return "next";
    ctx.effects.claimed.push(`gift-issue:${ctx.step}:${String(pay.id)}`);
    const currency = typeof p.currency === "string" ? p.currency : "KZT";
    // Код вводят руками: 10 знаков без похожих друг на друга букв и цифр.
    const code = ticketCode().slice(0, 10);
    const until =
      typeof p.days === "number" && p.days > 0
        ? new Date(Date.parse(`${ctx.today}T00:00:00Z`) + p.days * 86_400_000)
            .toISOString()
            .slice(0, 10)
        : "";
    ctx.effects.rows.push({
      table: typeof p.table === "string" ? p.table : "gifts",
      row: {
        id: code,
        code,
        amount,
        left: amount,
        currency,
        until,
        status: "active",
        chat: ctx.conv.chatId,
        payment: String(pay.id),
      },
    });
    ctx.conv.vars.gift = {
      code,
      sum: money(amount, currency),
      until: until.split("-").reverse().join("."),
    };
    const text = ctx.t(isText(p.text) ? p.text : until ? SYSTEM.giftUntil : SYSTEM.gift);
    ctx.effects.messages.push({
      chatId: ctx.conv.chatId,
      text,
      buttons: [
        { text: ctx.t(SYSTEM.giftCopy), copy: code },
        ...(ctx.botLink
          ? [
              {
                text: ctx.t(SYSTEM.giftShare),
                url: `https://t.me/share/url?${new URLSearchParams({ url: ctx.botLink, text })}`,
              },
            ]
          : []),
      ],
    });
    return "next";
  },
};
