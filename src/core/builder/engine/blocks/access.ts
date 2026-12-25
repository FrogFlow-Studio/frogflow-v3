import type { Lang } from "@/core/builder/spec";
import type { Block, BlockContext, Conversation } from "../types";

/**
 * Блок «access.invite»: после подтверждённой оплаты выдаёт одноразовую ссылку в закрытый
 * канал или группу. Ставится в цепочку после payments.onPaid.
 *
 * params:
 *   channel      id канала или группы (бот в нём админ с правом приглашать)
 *   product      если задан, ссылка выдаётся только за оплату этого товара
 *   text         {ru,...} сообщение со ссылкой, {link} заменяется ссылкой
 *   expireHours  сколько живёт ссылка, по умолчанию 24
 *   days         срок доступа за одну оплату; без него доступ бессрочный
 *   onExpire     шаг, который запустится в конце срока (обычно блок access.revoke)
 *
 * Продление до конца срока прибавляет дни к текущему сроку, а не к сегодняшнему дню, и
 * переносит ту же задачу (ключ access:<channel>), поэтому отзыв не сработает раньше времени.
 * Переменная access.until — дата окончания (ГГГГ-ММ-ДД, UTC).
 *
 * Без оплаты в разговоре (payment.status ≠ "paid") блок уходит в onFail. За одну оплату
 * ссылка выдаётся один раз: ключ access:<channel>:<payment.id> занимается атомарно.
 */

type Text = Partial<Record<Lang, string>>;

const DEFAULT_TEXT: Text = {
  ru: "Оплата получена. Ваша ссылка для входа: {link}",
  kk: "Төлем қабылданды. Кіруге арналған сілтеме: {link}",
  uz: "To'lov qabul qilindi. Kirish havolasi: {link}",
  en: "Payment received. Your link to join: {link}",
  ky: "Төлөм кабыл алынды. Кирүү шилтемеси: {link}",
};

const isText = (v: unknown): v is Text =>
  typeof v === "object" && v !== null && Object.values(v).every((s) => typeof s === "string");

const ACC = "_acc";

/** Сроки доступа разговора: канал → конец срока (ISO). */
export function accessUntil(conv: Conversation): Record<string, string> {
  const raw = conv.vars[ACC];
  if (typeof raw !== "string") return {};
  try {
    const v = JSON.parse(raw) as Record<string, string>;
    return typeof v === "object" && v !== null ? v : {};
  } catch {
    return {};
  }
}

function setUntil(conv: Conversation, channel: string, until: string | null) {
  const all = accessUntil(conv);
  if (until) all[channel] = until;
  else delete all[channel];
  if (Object.keys(all).length) conv.vars[ACC] = JSON.stringify(all);
  else delete conv.vars[ACC];
}

export const accessInvite: Block = {
  async run(ctx: BlockContext) {
    const p = ctx.params;
    const channel = typeof p.channel === "string" ? p.channel : "";
    const pay = ctx.conv.vars.payment;
    if (!channel || typeof pay !== "object" || pay === null || pay.status !== "paid") return "fail";
    if (typeof p.product === "string" && pay.product !== p.product) return "fail";
    const payId = String(pay.id);
    const claim = await ctx.store.claim(`access:${channel}:${payId}`, ctx.conv.chatId);
    if (claim === "taken") return "fail";
    // Выдачу помнит сам разговор: ключ мог остаться занятым от попытки, которая не сохранилась,
    // и тогда клиент заплатил бы и не получил ссылку.
    const grant = `${channel}:${payId}`;
    const granted =
      typeof ctx.conv.vars._granted === "string" ? ctx.conv.vars._granted.split(",") : [];
    if (granted.includes(grant)) return "next";
    ctx.conv.vars._granted = [...granted, grant].slice(-50).join(",");
    if (typeof p.days === "number" && p.days > 0) {
      const current = Date.parse(accessUntil(ctx.conv)[channel] ?? "");
      const from =
        Number.isFinite(current) && current > ctx.now.getTime() ? current : ctx.now.getTime();
      const until = new Date(from + p.days * 86_400_000).toISOString();
      setUntil(ctx.conv, channel, until);
      ctx.conv.vars.access = { until: until.slice(0, 10), channel };
      if (typeof p.onExpire === "string")
        ctx.effects.jobs.push({
          op: "put",
          job: {
            key: `${ctx.conv.chatId}:access:${channel}`,
            chatId: ctx.conv.chatId,
            step: p.onExpire,
            at: until,
          },
        });
    }
    const hours = typeof p.expireHours === "number" && p.expireHours > 0 ? p.expireHours : 24;
    const expireAt = new Date(ctx.now.getTime() + hours * 3_600_000).toISOString();
    // {link} подставит исполнитель после создания ссылки; шаблон его не трогает.
    ctx.conv.vars.link = "{link}";
    const text = ctx.t(isText(p.text) ? p.text : DEFAULT_TEXT);
    delete ctx.conv.vars.link;
    ctx.effects.invites.push({
      chatId: ctx.conv.chatId,
      channel,
      name: `pay ${payId}`.slice(0, 32),
      text: text.includes("{link}") ? text : `${text}\n{link}`,
      expireAt,
      failNote: ctx.owner.inviteFailed(channel, ctx.conv.chatId, payId),
    });
    return "next";
  },
};

/**
 * Блок «access.revoke»: в конце срока убирает клиента из канала (он сможет вернуться,
 * оплатив снова). Если срок успели продлить, ничего не делает и уходит в onFail.
 *
 * params:
 *   channel  тот же канал, что в access.invite
 */
export const accessRevoke: Block = {
  async run(ctx: BlockContext) {
    const channel = typeof ctx.params.channel === "string" ? ctx.params.channel : "";
    if (!channel) return "fail";
    const until = Date.parse(accessUntil(ctx.conv)[channel] ?? "");
    // Нет записи о сроке или срок уже продлён: не трогаем.
    if (!Number.isFinite(until) || until > ctx.now.getTime()) return "fail";
    setUntil(ctx.conv, channel, null);
    ctx.effects.kicks.push({
      channel,
      userId: ctx.conv.chatId,
      failNote: ctx.owner.removeFailed(channel, ctx.conv.chatId),
    });
    ctx.effects.ownerNotes.push({
      text: ctx.owner.accessEnded(channel, ctx.conv.chatId),
      about: "chat",
    });
    return "next";
  },
};
