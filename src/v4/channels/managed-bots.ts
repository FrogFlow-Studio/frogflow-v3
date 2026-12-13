import { attempt, type V4Db, type V4Result } from "../core/db";

/**
 * Бот магазина без BotFather (Telegram Managed Bots, Bot API 9.6; этап 10.9).
 * Бот-создатель платформы (в BotFather включён Bot Management Mode) даёт
 * продавцу ссылку https://t.me/newbot/<создатель>/<имя>?name=<название>;
 * продавец подтверждает одним нажатием, бот принадлежит ему. Telegram шлёт
 * создателю апдейт managed_bot {user, bot}; по нему берём заявку магазина,
 * просим токен getManagedBotToken и подключаем бота как обычный токен.
 */

/** Имя бота по Telegram: 5–32 знака [a-z0-9_], с буквы, кончается на «bot». */
export function suggestedBotUsername(seed: string, botId: string): string {
  const base = seed
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^[^a-z]+/, "")
    .replace(/_+/g, "_")
    .replace(/_$/, "")
    .slice(0, 22);
  const head = base.length >= 3 ? base : `shop_${botId.replace(/-/g, "").slice(0, 6)}`;
  const name = head.endsWith("bot") ? head : `${head}_bot`;
  return name.replace(/_+/g, "_");
}

export function managedBotLink(manager: string, username: string, name: string): string {
  const q = name.trim() ? `?name=${encodeURIComponent(name.trim().slice(0, 64))}` : "";
  return `https://t.me/newbot/${encodeURIComponent(manager)}/${encodeURIComponent(username)}${q}`;
}

export function claimManagedBot(
  db: V4Db,
  input: { botId: string; username: string; ownerTg: number | null },
): Promise<V4Result<true>> {
  return attempt(async () => {
    await db.call("claim_managed_bot", {
      p_bot_id: input.botId,
      p_username: input.username,
      p_owner_tg: input.ownerTg,
    });
    return true as const;
  });
}

export type ManagedBotEvent = { creatorTg: number; botTg: number; username: string };

/** Апдейт managed_bot (ManagedBotUpdated {user, bot}); прочее — null. */
export function managedBotEvent(update: unknown): ManagedBotEvent | null {
  const m = (update as { managed_bot?: unknown } | null)?.managed_bot as
    { user?: { id?: unknown }; bot?: { id?: unknown; username?: unknown } } | undefined;
  const creator = Number(m?.user?.id);
  const bot = Number(m?.bot?.id);
  const username = typeof m?.bot?.username === "string" ? m.bot.username : "";
  if (!Number.isSafeInteger(creator) || !Number.isSafeInteger(bot) || !username) return null;
  return { creatorTg: creator, botTg: bot, username };
}

export type ManagedBotOutcome =
  | { kind: "connected"; botId: string; username: string }
  | { kind: "no_claim" }
  | { kind: "ignored" };

/**
 * Обработать апдейт бот-создателя. Заявку берёт база условной записью; токен
 * не пришёл или подключение упало — заявка возвращается и ошибка летит выше
 * (маршрут отвечает 500, Telegram повторит апдейт: getManagedBotToken
 * только читает, повтор безопасен).
 */
export async function handleManagedBot(deps: {
  /** v4 под service_role: заявки не магазинные. */
  db: V4Db;
  update: unknown;
  token: (botTg: number) => Promise<string | null>;
  connect: (botId: string, token: string) => Promise<void>;
}): Promise<ManagedBotOutcome> {
  const ev = managedBotEvent(deps.update);
  if (!ev) return { kind: "ignored" };
  const taken = await deps.db.call("take_managed_bot_claim", {
    p_username: ev.username,
    p_creator_tg: ev.creatorTg,
    p_managed_tg: ev.botTg,
  });
  const botId = taken[0]?.take_managed_bot_claim;
  if (typeof botId !== "string" || !botId) return { kind: "no_claim" };
  try {
    const token = await deps.token(ev.botTg);
    if (!token) throw new Error("getManagedBotToken: токен не получен");
    await deps.connect(botId, token);
  } catch (e) {
    await deps.db.call("release_managed_bot_claim", { p_bot_id: botId, p_managed_tg: ev.botTg });
    throw e;
  }
  return { kind: "connected", botId, username: ev.username };
}
