import type { TelegramApi } from "@/channels/telegram/api";
import type { V4Db } from "../core/db";
import { reportError } from "@/lib/errors";
import { callClubBots } from "./club-chat";

/**
 * Вход в закрытый чат клуба по чужой ссылке (170; в v3 — core/vip/join-guard).
 * Ссылка ученику одноразовая (member_limit 1) с именем «access <8 знаков id
 * доступа>», но войти по ней может любой, кому её переслали. Telegram присылает
 * боту-админу chat_member: вошёл не владелец ссылки и у него нет своего живого
 * доступа к этому клубу — бан и сразу разбан (вернуться можно, если купит),
 * продавцу уведомление. Вход не по нашей ссылке и вход админа не трогаем;
 * базу не прочитали — тоже не трогаем (ошибка уходит наверх).
 */
export type ClubJoinUpdate = {
  chat?: { id?: number | string };
  old_chat_member?: { status?: string };
  new_chat_member?: {
    status?: string;
    user?: { id?: number; username?: string; first_name?: string; is_bot?: boolean };
  };
  invite_link?: { name?: string };
};

export type ClubJoinResult = "ignore" | "allow" | "kicked" | "kick_failed";

const IN_GROUP = new Set(["member", "administrator", "creator", "restricted"]);
const LINK_NAME = /^access ([0-9a-f]{8})$/i;

/** Префикс id доступа из имени нашей ссылки; null — ссылка не наша. */
export function clubLinkPrefix(name: string | undefined): string | null {
  const m = LINK_NAME.exec(name ?? "");
  return m ? m[1]!.toLowerCase() : null;
}

/** Кто вошёл — для продавца: @ник или имя, и id Telegram. */
export function joinerLabel(user: { id?: number; username?: string; first_name?: string }) {
  const name = user.username ? `@${user.username}` : (user.first_name ?? "").trim();
  return `${name ? `${name}, ` : ""}id ${user.id ?? "—"}`.slice(0, 80);
}

export async function guardClubJoin(
  deps: { db: V4Db; botId: string; bots: readonly TelegramApi[]; now?: () => number },
  u: ClubJoinUpdate,
): Promise<ClubJoinResult> {
  const user = u.new_chat_member?.user;
  const status = u.new_chat_member?.status;
  if (!user?.id || user.is_bot) return "ignore";
  if (!IN_GROUP.has(status ?? "") || IN_GROUP.has(u.old_chat_member?.status ?? "")) return "ignore";
  if (status === "administrator" || status === "creator") return "ignore";
  const prefix = clubLinkPrefix(u.invite_link?.name);
  const chat = u.chat?.id;
  if (!prefix || chat == null || deps.bots.length === 0) return "ignore";
  const now = deps.now ?? Date.now;
  const verdict = (
    await deps.db.call("club_join_check", {
      p_bot_id: deps.botId,
      p_chat_id: String(chat),
      p_access_prefix: prefix,
      p_tg_user: String(user.id),
      p_now: new Date(now()).toISOString(),
    })
  )[0]?.club_join_check as { verdict?: string; access_id?: string } | null | undefined;
  if (verdict?.verdict !== "kick" || !verdict.access_id)
    return verdict?.verdict === "allow" ? "allow" : "ignore";
  const ban = await callClubBots(deps.bots, "banChatMember", {
    chat_id: chat,
    user_id: user.id,
  }).catch(() => ({ ok: false }) as const);
  if (ban.ok)
    await callClubBots(deps.bots, "unbanChatMember", {
      chat_id: chat,
      user_id: user.id,
      only_if_banned: true,
    })
      // Бан не снят — купив доступ, человек не войдёт: в журнал.
      .then((r) =>
        r.ok
          ? undefined
          : reportError(new Error("v4 club: бан не снят после входа по чужой ссылке"), {
              where: "v4:club:join-unban",
              botId: deps.botId,
            }),
      )
      .catch((e: unknown) => reportError(e, { where: "v4:club:join-unban", botId: deps.botId }));
  await deps.db.call("club_join_kicked", {
    p_bot_id: deps.botId,
    p_access_id: verdict.access_id,
    p_tg_user: String(user.id),
    p_who: joinerLabel(user),
    p_kicked: ban.ok,
  });
  return ban.ok ? "kicked" : "kick_failed";
}
