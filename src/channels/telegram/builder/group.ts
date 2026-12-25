/**
 * Свой бот в группе: разговор в группе бот не ведёт, чтобы ответы, номера и оплаты гостей не
 * видели все участники. На команду, обращённую к нему, бот отвечает в группе одним сообщением с
 * кнопкой «Написать лично», дальше разговор идёт в личке.
 */
const TEXT: Record<string, { text: string; button: string }> = {
  ru: {
    text: "Отвечу лично, чтобы ваши данные не видела вся группа.",
    button: "💬 Написать лично",
  },
  kk: {
    text: "Деректеріңізді бүкіл топ көрмеуі үшін жеке жауап беремін.",
    button: "💬 Жеке жазу",
  },
  uz: {
    text: "Ma'lumotlaringizni butun guruh ko'rmasligi uchun shaxsan javob beraman.",
    button: "💬 Shaxsan yozish",
  },
  en: {
    text: "I'll reply in private so the whole group doesn't see your details.",
    button: "💬 Message me privately",
  },
  ky: {
    text: "Маалыматыңызды бүт топ көрбөшү үчүн жеке жооп берем.",
    button: "💬 Жеке жазуу",
  },
};

/** Ответ на команду в группе. null — команда не нам (обращена к другому боту) или имени нет. */
export function groupReply(o: {
  chatId: number;
  messageId: number;
  mention?: string | undefined;
  languageCode?: string | undefined;
  username: string | undefined;
}): Record<string, unknown> | null {
  const me = o.username?.replace(/^@/, "");
  if (!me) return null;
  if (o.mention && o.mention.toLowerCase() !== me.toLowerCase()) return null;
  const t = TEXT[(o.languageCode ?? "ru").slice(0, 2)] ?? TEXT.ru!;
  return {
    chat_id: o.chatId,
    text: t.text,
    reply_parameters: { message_id: o.messageId, allow_sending_without_reply: true },
    reply_markup: { inline_keyboard: [[{ text: t.button, url: `https://t.me/${me}?start=g` }]] },
  };
}
