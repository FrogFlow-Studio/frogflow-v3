import { SYSTEM } from "../i18n";
import type { Block, Row } from "../types";

/** Заявка клиента в закрытый канал: {channel, title}. Живёт, пока на неё не ответили. */
export const JOIN = "join";

/**
 * channel.member: пускает дальше только подписанных на канал. Остальным показывает канал и
 * кнопку проверки и ждёт. Узнать нельзя (бот не админ канала) — запасной шаг и записка
 * владельцу, одна в день: иначе её повторял бы каждый клиент.
 */
export const channelMember: Block = {
  async run(ctx, input) {
    const { conv, effects, params } = ctx;
    const channel = String(params.channel);
    const member = await ctx.isMember(channel, conv.chatId);
    if (member) return "next";
    if (member === null) {
      const key = `blind:${channel}:${ctx.today}`;
      if ((await ctx.store.claim(key, conv.chatId)) === "claimed") {
        effects.claimed.push(key);
        effects.ownerNotes.push({ text: ctx.owner.memberUnknown(channel), about: "trouble" });
      }
      return "fail";
    }
    const url = typeof params.link === "string" ? params.link : `https://t.me/${channel.slice(1)}`;
    const text = (params.text as Parameters<typeof ctx.t>[0] | undefined) ?? SYSTEM.subscribeFirst;
    effects.messages.push({
      chatId: conv.chatId,
      text: ctx.t(input ? SYSTEM.notMember : text),
      buttons: [
        { text: ctx.t(SYSTEM.openChannel), url },
        { text: ctx.t(SYSTEM.checkMember), data: ctx.callback("check") },
      ],
    });
    return "wait";
  },
};

/** access.approve: отвечает на заявку в закрытый канал. Заявки нет — запасной шаг. */
export const accessApprove: Block = {
  async run({ conv, effects, params, owner, who }) {
    const join = conv.vars[JOIN] as Row | undefined;
    if (typeof join?.channel !== "string") return "fail";
    delete conv.vars[JOIN];
    const approve = params.decline !== true;
    effects.joins.push({
      channel: join.channel,
      userId: conv.chatId,
      approve,
      failNote: owner.joinFailed(String(join.title || join.channel), who, approve),
    });
    return "next";
  },
};
