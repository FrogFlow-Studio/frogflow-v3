import { telegramApi, type TelegramApi } from "@/channels/telegram/api";
import { env } from "@/config/env";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { clubBotAdmin } from "@/v4/transfer/club-admins";
import type { ClubBotAdmin } from "@/v4/transfer/shop-carry";

/**
 * Какие боты ведут чат клуба (068, 170). Ссылку, напоминание и исключение
 * делает основной бот; кому он написать не может (человек писал только
 * VIP-боту), — VIP-бот, если модуль VIP включён и токен на месте. Админ ли
 * каждый в чате — getChatMember, только чтение.
 */
export type ClubBotsChat = {
  chatId: string;
  main: ClubBotAdmin;
  vip: ClubBotAdmin | "none";
};

export type ClubBots = {
  /** @имя основного бота, если известно. */
  main: string | null;
  /** VIP-бот подключён; bot — его @имя, если известно. */
  vip: { bot: string | null } | null;
  chats: ClubBotsChat[];
};

type Ctx = Pick<TenantContext, "tenant" | "secrets">;
type ApiOf = (token: string) => TelegramApi;

const apiOf: ApiOf = (token) => telegramApi(token, env().TELEGRAM_API_BASE);

/** Есть ли у магазина VIP-бот, который может подменить основной в клубе. */
export function hasClubVip(ctx: Ctx): boolean {
  return Boolean(ctx.tenant.modules.vip && ctx.tenant.settings.vip?.token_enc);
}

/** Админ ли основной и VIP-бот одного чата. Нет токена основного — «не админ». */
export function clubAdminsOf(ctx: Ctx, api: ApiOf = apiOf) {
  return async (chatId: string): Promise<{ main: ClubBotAdmin; vip: ClubBotAdmin | "none" }> => {
    const ask = async (token: () => string) => {
      let t = "";
      try {
        t = token();
      } catch {
        return null;
      }
      return clubBotAdmin(api(t), t, chatId);
    };
    const [main, vip] = await Promise.all([
      ask(() => ctx.secrets.telegramToken()),
      hasClubVip(ctx) ? ask(() => ctx.secrets.vipToken()) : Promise.resolve("none" as const),
    ]);
    return { main: main ?? "not_admin", vip: vip ?? "unknown" };
  };
}

/** Состояние ботов для всех чатов клуба: чат клуба и свои чаты потоков, без повторов. */
export async function clubBotsOf(
  ctx: Ctx,
  chatIds: readonly (string | null)[],
  api: ApiOf = apiOf,
): Promise<ClubBots> {
  const ids = [...new Set(chatIds.filter((c): c is string => Boolean(c?.trim())))];
  const admins = clubAdminsOf(ctx, api);
  const chats = await Promise.all(
    ids.map(async (chatId) => ({ chatId, ...(await admins(chatId)) })),
  );
  const name = (u: string | undefined) => (u && /^[A-Za-z0-9_]{5,32}$/.test(u) ? `@${u}` : null);
  return {
    main: name(ctx.tenant.settings.telegram?.username),
    vip: hasClubVip(ctx) ? { bot: name(ctx.tenant.settings.vip?.username) } : null,
    chats,
  };
}
