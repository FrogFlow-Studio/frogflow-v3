import { CHAT_ID } from "@/core/builder/chat-id";
import { z } from "zod/v4";
import { env } from "@/config/env";
import { isBlocked } from "@/core/customers/customers";
import { takeShared } from "@/core/storefront/rate-limit";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { telegramApi } from "../api";
import { builderSignal } from "./handle.server";

/** Событие от сайта, CRM или таблицы владельца: что случилось и с каким клиентом. */
const Event = z.object({
  event: z.string().regex(/^[a-z0-9_-]{1,40}$/),
  chat_id: z.union([z.string().regex(CHAT_ID), z.number().int().positive()]),
  /** Номер события у сервиса: повтор с тем же номером бот пропустит. */
  id: z
    .union([z.string(), z.number()])
    .transform(String)
    .pipe(z.string().regex(/^[^\s]{1,80}$/))
    .optional(),
  data: z.record(z.string(), z.unknown()).optional(),
});

export const INBOUND_BYTES = 20_000;
const BUDGET = { limit: 300, windowMs: 60_000 };

export interface Answer {
  status: number;
  body: { ok: boolean; error?: string; sent?: number };
}
const no = (status: number, error: string): Answer => ({ status, body: { ok: false, error } });

/** Ключ уже проверен. Ответы по-английски: их читает программист или сценарий сервиса. */
export async function serviceEvent(ctx: TenantContext, raw: string): Promise<Answer> {
  const version = ctx.tenant.settings.builder?.live_version;
  if (!version || ctx.tenant.status !== "active") return no(409, "bot_not_running");
  if (raw.length > INBOUND_BYTES) return no(413, "too_large");
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return no(400, "bad_json");
  }
  const r = Event.safeParse(json);
  if (!r.success) return no(400, `bad_field: ${r.error.issues[0]?.path.join(".") || "body"}`);
  if (!(await takeShared(ctx, "builder_in", "bot", BUDGET))) return no(429, "too_many");
  const { event, id, data } = r.data;
  const chatId = String(r.data.chat_id);
  const { loadSpec } = await import("@/core/builder/live.server");
  const spec = await loadSpec(ctx, version);
  if (!spec.events?.some((e) => e.code === event)) return no(404, "unknown_event");
  if (await isBlocked(ctx, Number(chatId))) return no(403, "client_blocked");
  const api = telegramApi(ctx.secrets.telegramToken(), env().TELEGRAM_API_BASE);
  const done = await builderSignal(ctx, api, version, {
    chatId,
    code: event,
    data: data ?? {},
    ...(id ? { id } : {}),
  });
  // Разговор занят: ничего не отправлено, повторить безопасно.
  if (done.status === "conflict") return no(503, "busy_retry");
  // Боту можно писать только тому, кто его уже запускал.
  if (!done.known) return no(404, "unknown_client");
  return { status: 200, body: { ok: true, sent: done.sent } };
}
