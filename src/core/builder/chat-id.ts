/**
 * Номер разговора «Своего бота». В Telegram это номер человека (цифры), в Instagram и WhatsApp —
 * ключ покупателя `ig_…` или `wa_…`, тот же, что в списке покупателей. Проба пишет `test:…`.
 */
export type ChatChannel = "telegram" | "instagram" | "whatsapp";
export type MetaChannel = Exclude<ChatChannel, "telegram">;

const META = "(?:ig|wa)_[A-Za-z0-9.+-]{1,40}";
/** Для больших выражений: номер клиента любого канала. */
export const CHAT = `(?:\\d{1,20}|${META})`;
/** Номер клиента, которого назвали снаружи: админка, входящее событие, записка продавцу. */
export const CHAT_ID = new RegExp(`^${CHAT}$`);
const META_ID = new RegExp(`^${META}$`);

export const channelOf = (chat: string): ChatChannel =>
  !META_ID.test(chat) ? "telegram" : chat.startsWith("ig_") ? "instagram" : "whatsapp";

/**
 * Запущенная версия «Своего бота», если в этом канале отвечает он; иначе null, и в канале
 * по-прежнему магазин. Токен Telegram нужен: туда уходят записки продавцу.
 */
export function builderVersionIn(
  tenant: {
    telegramTokenEnc: string | null;
    settings: {
      served_by?: string | undefined;
      builder?: { live_version: number } | undefined;
      builder_channels?: MetaChannel[] | undefined;
    };
  },
  channel: MetaChannel,
): number | null {
  const s = tenant.settings;
  return s.served_by === "v2" && tenant.telegramTokenEnc && s.builder_channels?.includes(channel)
    ? (s.builder?.live_version ?? null)
    : null;
}
