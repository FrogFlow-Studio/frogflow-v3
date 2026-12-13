import { env } from "@/config/env";
import { serviceDb } from "@/core/db/client.server";
import { decryptSecret, encryptSecret } from "@/core/secrets/vault";
import { telegramApi, type TelegramApi } from "@/channels/telegram/api";
import { telegramWebhookSecret } from "@/channels/telegram/secret";
import { serverFailure } from "@/lib/server-failure";
import { postgrestV4Db, type V4Db } from "@/v4/core/db";
import { handleManagedBot, type ManagedBotOutcome } from "@/v4/channels/managed-bots";

/**
 * Бот-создатель платформы (Telegram Managed Bots, этап 10.9): отдельный бот от
 * BotFather с включённым Bot Management Mode. Токен — в operator_settings,
 * зашифрован SECRETS_KEY. Вебхук — /api/telegram-manager, только managed_bot.
 */
export const MANAGER_KEYS = {
  token: "manager_bot_token",
  username: "manager_bot_username",
} as const;

/** «Бот» в адресе секрета: у бот-создателя нет магазина, секрет свой. */
export const MANAGER_SECRET_ID = "managed-bots";
const TOKEN_RE = /^\d{5,}:[\w-]{30,}$/;

async function readKeys(): Promise<Record<string, string>> {
  const { data, error } = await serviceDb()
    .from("operator_settings")
    .select("key, value")
    .in("key", Object.values(MANAGER_KEYS));
  if (error) throw serverFailure(`operator_settings: ${error.message}`);
  const out: Record<string, string> = {};
  for (const r of data ?? []) if (r.value != null) out[r.key] = r.value;
  return out;
}

async function writeKey(key: string, value: string): Promise<void> {
  const db = serviceDb();
  const { data, error: readErr } = await db
    .from("operator_settings")
    .select("key")
    .eq("key", key)
    .maybeSingle();
  if (readErr) throw serverFailure(`[managed-bot] настройка не прочитана: ${readErr.message}`);
  const { error } = data
    ? await db.from("operator_settings").update({ value }).eq("key", key)
    : await db.from("operator_settings").insert({ key, value });
  if (error) throw serverFailure(`Не удалось сохранить настройку: ${error.message}`);
}

export function managerWebhookUrl(appUrl: string): string {
  return `${appUrl.replace(/\/$/, "")}/api/telegram-manager`;
}

export async function managerBot(): Promise<{ username: string; api: TelegramApi } | null> {
  const s = await readKeys();
  const enc = s[MANAGER_KEYS.token];
  const username = s[MANAGER_KEYS.username];
  if (!enc || !username) return null;
  const e = env();
  return { username, api: telegramApi(decryptSecret(enc, e.SECRETS_KEY), e.TELEGRAM_API_BASE) };
}

export async function managerBotStatus(): Promise<{
  configured: boolean;
  username: string | null;
}> {
  const s = await readKeys();
  return {
    configured: Boolean(s[MANAGER_KEYS.token] && s[MANAGER_KEYS.username]),
    username: s[MANAGER_KEYS.username] ?? null,
  };
}

/**
 * Сохранить бот-создателя: getMe должен сказать can_manage_bots (иначе
 * Telegram не даст создавать ботов — MANAGER_PERMISSION_MISSING), затем вебхук.
 */
export async function saveManagerBot(rawToken: string): Promise<{ username: string }> {
  const token = rawToken.trim();
  if (!TOKEN_RE.test(token))
    throw new Error("Токен не похож на токен BotFather: 123456789:AA… целиком.");
  const e = env();
  const api = telegramApi(token, e.TELEGRAM_API_BASE);
  const me = await api.call<{ username?: string; can_manage_bots?: boolean }>("getMe");
  if (!me.ok) throw new Error(`Telegram не принял токен: ${me.description ?? "нет ответа"}.`);
  if (me.result?.can_manage_bots !== true)
    throw new Error(
      "У бота выключен Bot Management Mode: включите его в @BotFather (настройки бота) и сохраните снова.",
    );
  const username = me.result.username ?? "";
  if (!username) throw new Error("Telegram не вернул имя бота.");
  const set = await api.call("setWebhook", {
    url: managerWebhookUrl(e.APP_URL),
    secret_token: telegramWebhookSecret(MANAGER_SECRET_ID, e.WEBHOOK_SECRET),
    allowed_updates: ["managed_bot"],
    drop_pending_updates: false,
  });
  if (!set.ok) throw new Error(`Вебхук не встал: ${set.description ?? "нет ответа"}.`);
  await writeKey(MANAGER_KEYS.token, encryptSecret(token, e.SECRETS_KEY));
  await writeKey(MANAGER_KEYS.username, username);
  return { username };
}

const DONE: Record<string, string> = {
  ru: "✅ Бот @{bot} подключён к магазину. Проверьте его в панели: «Настройки» → Telegram.",
  kk: "✅ @{bot} боты дүкенге қосылды. Оны панельде тексеріңіз: «Баптаулар» → Telegram.",
  en: "✅ The bot @{bot} is connected to your shop. Check it in the panel: “Settings” → Telegram.",
  uz: "✅ @{bot} boti do'konga ulandi. Uni panelda tekshiring: «Sozlamalar» → Telegram.",
};
const NO_CLAIM: Record<string, string> = {
  ru: "Бот @{bot} создан, но заявки магазина на него нет. Нажмите «Создать бота» в панели ещё раз или подключите его токеном.",
  kk: "@{bot} боты жасалды, бірақ оған дүкен өтінімі жоқ. Панельде «Бот жасау» батырмасын қайта басыңыз немесе оны токенмен қосыңыз.",
  en: "The bot @{bot} was created, but no shop asked for it. Press “Create bot” in the panel again or connect it with its token.",
  uz: "@{bot} boti yaratildi, lekin unga do'kon arizasi yo'q. Paneldagi «Bot yaratish»ni yana bosing yoki uni token bilan ulang.",
};

function langOf(update: unknown): string {
  const code = (update as { managed_bot?: { user?: { language_code?: unknown } } })?.managed_bot
    ?.user?.language_code;
  const l = typeof code === "string" ? code.slice(0, 2) : "";
  return l in DONE ? l : "ru";
}

/** Апдейт бот-создателя: заявка → токен → подключение → сообщение создателю. */
export async function processManagerUpdate(
  update: unknown,
  deps: {
    manager?: { username: string; api: TelegramApi } | null;
    db?: V4Db;
    connect?: (botId: string, token: string) => Promise<void>;
  } = {},
): Promise<ManagedBotOutcome> {
  const manager = deps.manager === undefined ? await managerBot() : deps.manager;
  if (!manager) return { kind: "ignored" };
  const out = await handleManagedBot({
    db: deps.db ?? postgrestV4Db(serviceDb()),
    update,
    token: async (botTg) => {
      const r = await manager.api.call<string>("getManagedBotToken", { user_id: botTg });
      return r.ok && typeof r.result === "string" ? r.result : null;
    },
    connect: deps.connect ?? connectManaged,
  });
  const m = (update as { managed_bot?: { user?: { id?: number }; bot?: { username?: string } } })
    .managed_bot;
  const chatId = m?.user?.id;
  const text = out.kind === "connected" ? DONE : out.kind === "no_claim" ? NO_CLAIM : null;
  // Сообщение создателю — вежливость: не дошло (он не писал боту) — не повод ронять апдейт.
  if (text && chatId)
    await manager.api
      .call("sendMessage", {
        chat_id: chatId,
        text: text[langOf(update)]!.replace("{bot}", m?.bot?.username ?? ""),
      })
      .catch(() => undefined);
  return out;
}

/** Подключить бота магазину v4: тот же путь, что токен из панели, затем вебхук. */
async function connectManaged(botId: string, token: string): Promise<void> {
  const { connectTelegram, reinstallWebhook } = await import("./operator.server");
  const { requireTenant } = await import("@/core/tenant/resolve.server");
  const { servedByV4 } = await import("@/core/tenant/directory");
  // Заявки бывают только у магазинов v4; магазин успел уйти с v4 — не трогаем.
  if (!servedByV4(await requireTenant({ by: "id", value: botId })))
    throw new Error("магазин не на v4");
  await connectTelegram(botId, token, "managed_bot");
  const hook = await reinstallWebhook(botId, "managed_bot");
  if (!hook.ok) throw new Error(`вебхук бота не встал: ${hook.error ?? "нет ответа"}`);
}
