import Anthropic from "@anthropic-ai/sdk";
import { env, envPresence } from "@/config/env";
import { AI_GATEWAY_DEFAULT_URL, gatewayBody } from "./gateway";

/**
 * Ключ ИИ платформы. Задан AI_GATEWAY_API_KEY — все вызовы Claude идут через
 * Vercel AI Gateway (оплата в Vercel), иначе напрямую в Anthropic по
 * ANTHROPIC_API_KEY. Откат — убрать AI_GATEWAY_API_KEY из окружения.
 */
export function platformAiKey(): string | undefined {
  const e = env();
  return e.AI_GATEWAY_API_KEY?.trim() || e.ANTHROPIC_API_KEY?.trim() || undefined;
}

/** Без разбора всего окружения: годится там, где env() ещё не обязателен. */
export function platformAiConfigured(): boolean {
  const present = envPresence();
  return present.has("AI_GATEWAY_API_KEY") || present.has("ANTHROPIC_API_KEY");
}

/** Через шлюз ли идёт вызов с этим ключом: только ключ шлюза из окружения. */
export function viaGateway(apiKey: string): boolean {
  const gw = env().AI_GATEWAY_API_KEY?.trim();
  return Boolean(gw) && apiKey === gw;
}

const gatewayFetch: typeof fetch = (input, init) =>
  fetch(
    input,
    init && typeof init.body === "string" ? { ...init, body: gatewayBody(init.body) } : init,
  );

type ClientOpts = { apiKey: string; maxRetries: number; timeout: number };

/**
 * Клиент Anthropic SDK. С ключом шлюза — адрес шлюза и имена моделей
 * `anthropic/…`; формат запросов и ответов (инструменты, кеш, картинки,
 * usage) тот же. Чужой ключ (например, прогон экзамена) идёт напрямую.
 */
export function aiClient({ apiKey, maxRetries, timeout }: ClientOpts): Anthropic {
  if (!viaGateway(apiKey)) return new Anthropic({ apiKey, maxRetries, timeout });
  return new Anthropic({
    apiKey,
    maxRetries,
    timeout,
    baseURL: env().AI_GATEWAY_URL?.trim() || AI_GATEWAY_DEFAULT_URL,
    fetch: gatewayFetch,
  });
}
