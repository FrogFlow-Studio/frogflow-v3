import { rejectedForSure, type TelegramApi, type TgResult } from "@/channels/telegram/api";
import { reportError } from "@/lib/errors";
import type { V4Db } from "../core/db";
import type { Job, JobHandler } from "./runner";

/**
 * Закрытый чат клуба и потока (068). club_invite — одноразовая ссылка ученику в
 * Telegram: отметка club_members ставится до создания ссылки и отправки, повтор
 * задачи после отметки отправку не повторяет (могло дойти). club_remove —
 * исключение из чата, если другого живого доступа к клубу нет: бан и сразу
 * разбан, вернуться можно по новой ссылке; исключение повторять безопасно.
 *
 * Два бота (VIP-бот v3, план 14.12): у магазина, переехавшего с VIP-ботом, админ
 * группы клуба — VIP-бот, а часть участников писала только ему. Каждый вызов
 * идёт сначала основным ботом, и только если Telegram точно не принял (4xx: не
 * админ, «бот заблокирован», чата нет) — VIP-ботом. Обрыв, тайм-аут, 5xx —
 * «могло пройти», второй бот не пробуем.
 */
export const CLUB_INVITE = "club_invite";
export const CLUB_REMOVE = "club_remove";
const INVITE_DAYS = 7;

type Lang = "ru" | "kk" | "en" | "uz";
const INVITE_TEXT: Record<Lang, string> = {
  ru: "Ваша ссылка в закрытый чат «{title}»: {link}\nСсылка одноразовая, действует 7 дней. Не пересылайте её.",
  kk: "«{title}» жабық чатына сілтемеңіз: {link}\nСілтеме бір реттік, 7 күн жарамды. Оны ешкімге жібермеңіз.",
  en: "Your link to the private chat “{title}”: {link}\nThe link works once and for 7 days. Please don't forward it.",
  uz: "«{title}» yopiq chatiga havolangiz: {link}\nHavola bir martalik, 7 kun amal qiladi. Uni hech kimga yubormang.",
};
export const clubInviteText = (lang: Lang, title: string, link: string) =>
  INVITE_TEXT[lang].replace("{title}", title).replace("{link}", link);

type Plan = {
  status: string;
  kind: string;
  title: string;
  language: string;
  chat_id: string | null;
  tg_user: string | null;
  invite_claimed_at: string | null;
  member_chat: string | null;
  invite_link: string | null;
  removed: boolean;
  in_chat: boolean;
  other_active: boolean;
};

async function planOf(db: V4Db, botId: string, accessId: string): Promise<Plan | null> {
  const r = (await db.call("club_chat_plan", { p_bot_id: botId, p_access_id: accessId }))[0]
    ?.club_chat_plan as Plan | null | undefined;
  return r ?? null;
}

type ClubDeps = {
  db: V4Db;
  telegram: (botId: string) => TelegramApi | null;
  /** VIP-бот магазина (v3), если подключён: запасной для группы и сообщений клуба. */
  clubTelegram?: (botId: string) => TelegramApi | null;
  now?: () => number;
};

const botsOf = (deps: ClubDeps, botId: string): TelegramApi[] =>
  [deps.telegram(botId), deps.clubTelegram?.(botId) ?? null].filter(
    (t): t is TelegramApi => t !== null,
  );

/** Вызов первым ботом; второй — только если первый точно отклонён. */
export async function callClubBots<T>(
  bots: readonly TelegramApi[],
  method: string,
  payload: unknown,
): Promise<TgResult<T>> {
  let last: TgResult<T> = { ok: false };
  for (const tg of bots) {
    last = await tg.call<T>(method, payload);
    if (last.ok || !rejectedForSure(last)) return last;
  }
  return last;
}

const accessOf = (job: Job) =>
  typeof job.payload.access_id === "string" ? job.payload.access_id : null;

export function clubInviteHandler(deps: ClubDeps): JobHandler {
  const now = deps.now ?? Date.now;
  return async (job) => {
    const botId = job.botId;
    const accessId = accessOf(job);
    if (!botId || !accessId)
      return { ok: false, error: "задача без bot_id/access_id", retryInSec: 3600 };
    const plan = await planOf(deps.db, botId, accessId);
    // Доступа нет или закрыт, чата нет, ученик не в Telegram — приглашать некуда.
    if (!plan || plan.status !== "active" || plan.kind !== "club" || !plan.chat_id || !plan.tg_user)
      return { ok: true };
    if (plan.invite_claimed_at || plan.in_chat) return { ok: true };
    const bots = botsOf(deps, botId);
    if (bots.length === 0) return { ok: false, error: "нет бота магазина", retryInSec: 3600 };
    const at = new Date(now()).toISOString();
    const claimed = (
      await deps.db.call("claim_club_invite", {
        p_bot_id: botId,
        p_access_id: accessId,
        p_chat_id: plan.chat_id,
        p_now: at,
      })
    )[0]?.claim_club_invite;
    if (claimed !== true) return { ok: true };
    const result = async (status: "sent" | "unknown" | "failed", link: string | null) => {
      await deps.db.call("club_invite_result", {
        p_bot_id: botId,
        p_access_id: accessId,
        p_status: status,
        p_link: link,
        p_now: new Date(now()).toISOString(),
      });
      return { ok: true } as const;
    };
    let link: string | null = null;
    try {
      const r = await callClubBots<{ invite_link?: string }>(bots, "createChatInviteLink", {
        chat_id: plan.chat_id,
        name: `access ${accessId.slice(0, 8)}`,
        expire_date: Math.floor(now() / 1000) + INVITE_DAYS * 86_400,
        member_limit: 1,
      });
      link = r.ok && r.result?.invite_link ? r.result.invite_link : null;
    } catch {
      link = null;
    }
    // Ссылку не создали (бот не админ чата, чат удалён) — ученику ничего не ушло.
    if (!link) return result("failed", null);
    const lang = (["ru", "kk", "en", "uz"] as const).find((l) => l === plan.language) ?? "ru";
    try {
      // Ученик мог писать только VIP-боту: основной бот получит 403 — шлём VIP-ботом.
      const sent = await callClubBots(bots, "sendMessage", {
        chat_id: plan.tg_user,
        text: clubInviteText(lang, plan.title, link),
      });
      return result(sent.ok ? "sent" : "unknown", link);
    } catch {
      return result("unknown", link);
    }
  };
}

export function clubRemoveHandler(deps: ClubDeps): JobHandler {
  const now = deps.now ?? Date.now;
  return async (job) => {
    const botId = job.botId;
    const accessId = accessOf(job);
    if (!botId || !accessId)
      return { ok: false, error: "задача без bot_id/access_id", retryInSec: 3600 };
    const plan = await planOf(deps.db, botId, accessId);
    if (!plan || plan.removed) return { ok: true };
    const chat = plan.member_chat ?? plan.chat_id;
    if (!chat || !plan.tg_user) return { ok: true };
    const done = async (status: "removed" | "failed" | "skipped") => {
      await deps.db.call("club_remove_result", {
        p_bot_id: botId,
        p_access_id: accessId,
        p_status: status,
        p_now: new Date(now()).toISOString(),
      });
      return { ok: true } as const;
    };
    // Продлил или купил другой тариф того же клуба — остаётся в чате.
    if (plan.other_active) return plan.member_chat ? done("skipped") : { ok: true };
    const bots = botsOf(deps, botId);
    if (bots.length === 0) return { ok: false, error: "нет бота магазина", retryInSec: 3600 };
    // Ссылку, по которой ещё не вошли, гасим; сбой не мешает исключению.
    if (plan.invite_link)
      await callClubBots(bots, "revokeChatInviteLink", {
        chat_id: chat,
        invite_link: plan.invite_link,
      }).catch((e: unknown) => reportError(e, { where: "v4:club:revoke-link", botId }));
    const ban = await callClubBots(bots, "banChatMember", {
      chat_id: chat,
      user_id: Number(plan.tg_user),
    }).catch(() => ({ ok: false }) as const);
    if (!ban.ok) {
      if (job.attempts < 3) return { ok: false, error: "banChatMember не прошёл", retryInSec: 600 };
      // Доступ кончился, а человек остался в клубе: это видно в журнале ошибок,
      // а не только в итоге задачи (разбор 06.12, 17.12).
      await reportError(new Error("v4 club: участник без доступа не исключён"), {
        where: "v4:club:remove",
        botId,
      });
      return plan.member_chat ? done("failed") : { ok: true };
    }
    await callClubBots(bots, "unbanChatMember", {
      chat_id: chat,
      user_id: Number(plan.tg_user),
      only_if_banned: true,
    })
      // Не сняли бан — после продления по новой ссылке он не войдёт: в журнал.
      .then((r) =>
        r.ok
          ? undefined
          : reportError(new Error("v4 club: бан не снят после исключения"), {
              where: "v4:club:unban",
              botId,
            }),
      )
      .catch((e: unknown) => reportError(e, { where: "v4:club:unban", botId }));
    return plan.member_chat ? done("removed") : { ok: true };
  };
}
