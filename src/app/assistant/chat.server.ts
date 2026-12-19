import { createHash } from "node:crypto";
import { serviceDb } from "@/core/db/client.server";
import { getSettingStrict, setSetting } from "@/core/settings/settings";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { serverFailure } from "@/lib/server-failure";
import { cleanChat, type ChatMsg } from "./chat";

/**
 * Где лежит разговор: у магазина — строка app_settings своего магазина
 * (роль арендатора, ключ по логину сотрудника: у каждого свой разговор),
 * у оператора — строка operator_settings. Схема не меняется. Запись —
 * последняя побеждает: это разговор одного человека, чужого в нём нет.
 */
export const CHAT_PREFIX = "assistant_chat:";
const keyOf = (who: string) =>
  `${CHAT_PREFIX}${createHash("sha256").update(who).digest("hex").slice(0, 16)}`;

const parse = (raw: string | null, scope: "admin" | "operator") => {
  if (!raw) return [];
  try {
    return cleanChat(JSON.parse(raw), scope);
  } catch {
    return [];
  }
};

export async function loadShopChat(ctx: TenantContext, username: string): Promise<ChatMsg[]> {
  return parse(await getSettingStrict(ctx, keyOf(username)), "admin");
}

export async function saveShopChat(
  ctx: TenantContext,
  username: string,
  msgs: unknown,
): Promise<void> {
  await setSetting(ctx, keyOf(username), JSON.stringify(cleanChat(msgs, "admin")));
}

const OPERATOR_KEY = keyOf("operator");

export async function loadOperatorChat(): Promise<ChatMsg[]> {
  const { data, error } = await serviceDb()
    .from("operator_settings")
    .select("value")
    .eq("key", OPERATOR_KEY)
    .maybeSingle();
  if (error) throw serverFailure(`assistant chat: ${error.message}`);
  return parse(data?.value ?? null, "operator");
}

export async function saveOperatorChat(msgs: unknown): Promise<void> {
  const value = JSON.stringify(cleanChat(msgs, "operator"));
  const { error } = await serviceDb()
    .from("operator_settings")
    .upsert({ key: OPERATOR_KEY, value }, { onConflict: "key" });
  if (error) throw serverFailure(`assistant chat: ${error.message}`);
}
