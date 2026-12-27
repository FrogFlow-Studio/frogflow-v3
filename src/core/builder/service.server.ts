import { requestPinned, safeWebhookUrl, signBody } from "@/core/crm/webhook";
import type { ServiceCall, ServiceResult } from "./engine";

/**
 * Отправка данных клиента из шага «Отправить в сервис». Тело — JSON: номер отправки (по нему
 * сервис узнаёт повтор), чат клиента и данные. Подпись — HMAC-SHA256 тела ключом связи.
 */
const TIMEOUT_MS = 10_000;

/** Google отвечает на запрос к скрипту переходом на другой свой адрес: ответ лежит там. */
const SCRIPT_HOST = "script.google.com";
const SCRIPT_ANSWER = "script.googleusercontent.com";

export interface ServiceOptions {
  bot: string;
  /** Ключ связи; нет — запрос уходит без подписи. */
  key?: string | null;
  /** Проба черновика: сервис видит пометку и может такие данные не записывать. */
  test?: boolean;
  now?: () => Date;
  request?: typeof requestPinned;
}

export async function sendToService(
  call: ServiceCall,
  { bot, key, test, now = () => new Date(), request = requestPinned }: ServiceOptions,
): Promise<ServiceResult> {
  if (!safeWebhookUrl(call.url)) return { ok: false, error: "https" };
  const body = JSON.stringify({
    id: call.id,
    bot,
    chat_id: call.chatId,
    at: now().toISOString(),
    ...(test ? { test: true } : {}),
    data: call.data,
  });
  const ask = () =>
    request({
      method: "POST",
      url: call.url,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "user-agent": "FrogFlow-Bot/1.0",
        "idempotency-key": call.id,
        ...(key ? { "x-frogflow-signature": signBody(body, key) } : {}),
      },
      body,
      timeoutMs: TIMEOUT_MS,
    });
  let r = await ask();
  // Соединения не было, данные точно не ушли: только тогда пробуем ещё раз.
  if (!r.ok && r.notSent) r = await ask();
  if (!r.ok) return { ok: false, error: r.timedOut ? "timeout" : r.error.slice(0, 120) };
  if (r.status === 302 && r.location && new URL(call.url).hostname === SCRIPT_HOST) {
    if (!URL.canParse(r.location) || new URL(r.location).hostname !== SCRIPT_ANSWER)
      return { ok: false, error: "Google 302" };
    const script = await request({
      method: "GET",
      url: r.location,
      headers: {},
      timeoutMs: TIMEOUT_MS,
    });
    // Скрипт уже отработал: недочитанный ответ не делает отправку неудачной.
    return { ok: true, body: script.ok && script.status < 300 ? script.body : "" };
  }
  if (r.status < 200 || r.status >= 300) return { ok: false, error: `HTTP ${r.status}` };
  return { ok: true, body: r.body };
}
