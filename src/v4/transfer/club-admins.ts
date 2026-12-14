import { rejectedForSure, type TelegramApi } from "@/channels/telegram/api";
import type { ClubBotAdmin } from "./shop-carry";

type Member = {
  status?: string;
  can_invite_users?: boolean;
  can_restrict_members?: boolean;
};

/**
 * Админ ли бот группы клуба с правом приглашать и банить (ссылки 068 и
 * исключение 068/170). Id бота — число до «:» в токене. Telegram точно
 * отказал (бота нет в группе, группы нет) — «не админ»; обрыв и 5xx — «не
 * удалось спросить».
 */
export async function clubBotAdmin(
  api: TelegramApi,
  token: string,
  chatId: string,
): Promise<ClubBotAdmin> {
  const botUserId = Number(token.split(":")[0]);
  if (!Number.isSafeInteger(botUserId) || botUserId <= 0) return "unknown";
  try {
    const r = await api.call<Member>("getChatMember", { chat_id: chatId, user_id: botUserId });
    if (!r.ok) return rejectedForSure(r) ? "not_admin" : "unknown";
    const m = r.result ?? {};
    if (m.status === "creator") return "admin";
    return m.status === "administrator" && m.can_invite_users && m.can_restrict_members
      ? "admin"
      : "not_admin";
  } catch {
    return "unknown";
  }
}
