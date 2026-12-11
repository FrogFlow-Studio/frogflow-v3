/**
 * Claude через Vercel AI Gateway — чистые правила. Шлюз принимает формат
 * Anthropic Messages как есть, отличается только имя модели: `anthropic/…`,
 * версия через точку и без даты (`claude-haiku-4-5-20251001` →
 * `anthropic/claude-haiku-4.5`). Цены у шлюза те же, что у Anthropic, без
 * наценки, поэтому расход клиентов и наценка оператора не меняются.
 */
export const AI_GATEWAY_DEFAULT_URL = "https://ai-gateway.vercel.sh";

const ANTHROPIC_ID = /^claude-([a-z]+)-(\d+)(?:-(\d))?(?:-\d{8})?$/;

/** Имя модели для шлюза; уже записанное через `провайдер/` не трогаем. */
export function gatewayModel(model: string): string {
  if (model.includes("/")) return model;
  const m = ANTHROPIC_ID.exec(model);
  if (!m) return `anthropic/${model}`;
  const [, family, major, minor] = m;
  return `anthropic/claude-${family}-${major}${minor ? `.${minor}` : ""}`;
}

/**
 * Временная подмена модели (решение владельца 01.12.2026: на Claude нет
 * денег). `model` — модель шлюза для ВСЕХ вызовов (`google/gemini-3.8-flash`),
 * `googleKey` — свой ключ Google (BYOK), тогда шлюз не тратит кредиты.
 * Пусто — Claude как раньше.
 */
export type GatewayOverride = { model?: string; googleKey?: string };

/**
 * Тело запроса к шлюзу: то же JSON, с заменой `model`. Не JSON или без
 * `model` (count_tokens и прочее) — без изменений.
 */
export function gatewayBody(body: string, override: GatewayOverride = {}): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return body;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return body;
  const rec = parsed as Record<string, unknown>;
  if (typeof rec.model !== "string") return body;
  const model = override.model?.trim() || gatewayModel(rec.model);
  const out: Record<string, unknown> = { ...rec, model };
  const googleKey = override.googleKey?.trim();
  if (googleKey && model.startsWith("google/")) {
    out.providerOptions = { gateway: { byok: { google: [{ apiKey: googleKey }] } } };
  }
  return JSON.stringify(out);
}
