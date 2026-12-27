import { createHmac, randomBytes } from "node:crypto";
import { env } from "@/config/env";
import { decryptSecret, encryptSecret, isEncryptedSecret } from "@/core/secrets/vault";
import { patchTenantSettings } from "@/core/tenant/resolve.server";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { timingSafeSecretEqual } from "@/lib/safe-equal";

/**
 * Ключ связи: один на бота. Им подписаны запросы шага «Отправить в сервис», с ним сайт или CRM
 * владельца присылает события. Хранится зашифрованным, целиком показывается один раз.
 */
export function linkKey(ctx: TenantContext): string | null {
  const enc = ctx.tenant.settings.builder_link?.key_enc;
  return isEncryptedSecret(enc) ? decryptSecret(enc, env().SECRETS_KEY) : null;
}

/** Новый ключ; прежний перестаёт действовать сразу. */
export async function renewLinkKey(ctx: TenantContext): Promise<string> {
  const key = `ffb_${randomBytes(24).toString("base64url")}`;
  await patchTenantSettings(ctx.tenant.id, {
    builder_link: { key_enc: encryptSecret(key, env().SECRETS_KEY) },
  });
  return key;
}

export function linkKeyFits(ctx: TenantContext, given: string | null): boolean {
  const key = linkKey(ctx);
  return key !== null && !!given && timingSafeSecretEqual(key, given);
}

/** Ключ ленты записей: выводится из ключа связи и меняется вместе с ним, но событий не пускает. */
export function calendarKey(ctx: TenantContext): string | null {
  const key = linkKey(ctx);
  return key && createHmac("sha256", key).update("calendar").digest("hex").slice(0, 40);
}

export function calendarKeyFits(ctx: TenantContext, given: string | null): boolean {
  const key = calendarKey(ctx);
  return key !== null && !!given && timingSafeSecretEqual(key, given);
}
