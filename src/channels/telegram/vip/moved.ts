import type { TelegramApi } from "../api";

/**
 * Магазин переехал на v4 (решение Якова 06.12: подписчиков VIP переносим в
 * клуб v4). VIP-бот v3 больше не продаёт и не продлевает: на личное сообщение
 * он один раз за обновление отвечает, куда идти — в основной бот магазина, где
 * подписка теперь живёт. Группу клуба ведёт основной бот, а если админ группы
 * — VIP-бот, то он (v4: club-chat.ts, club-join.ts).
 */
const MOVED = {
  ru: (link: string) =>
    `Подписка теперь оформляется и продлевается в основном боте магазина: ${link}`,
  kk: (link: string) =>
    `Жазылым енді дүкеннің негізгі ботында рәсімделеді және ұзартылады: ${link}`,
  en: (link: string) => `Subscriptions are now bought and renewed in the shop's main bot: ${link}`,
  uz: (link: string) =>
    `Obuna endi do'konning asosiy botida rasmiylashtiriladi va uzaytiriladi: ${link}`,
} as const;

type Lang = keyof typeof MOVED;

export function vipMovedText(languageCode: string | undefined, mainBot: string): string {
  const code = (languageCode ?? "").slice(0, 2).toLowerCase();
  const lang: Lang = code === "kk" || code === "en" || code === "uz" ? code : "ru";
  return MOVED[lang](`https://t.me/${mainBot}?start=src_vip`);
}

type VipUpdate = {
  message?: {
    chat?: { id?: number; type?: string };
    from?: { language_code?: string; is_bot?: boolean };
  };
};

/** Ответ VIP-бота подписчику магазина v4. Группы и каналы молчат; без основного бота — молчит. */
export async function answerVipMoved(
  api: TelegramApi,
  update: unknown,
  mainBot: string | undefined,
): Promise<boolean> {
  const m = (update as VipUpdate).message;
  const chatId = m?.chat?.id;
  if (!mainBot || !/^[A-Za-z0-9_]{5,32}$/.test(mainBot)) return false;
  if (!m || m.chat?.type !== "private" || m.from?.is_bot || typeof chatId !== "number")
    return false;
  const r = await api.call("sendMessage", {
    chat_id: chatId,
    text: vipMovedText(m.from?.language_code, mainBot),
    disable_web_page_preview: true,
  });
  return r.ok;
}
