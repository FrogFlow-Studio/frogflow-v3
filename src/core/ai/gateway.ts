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
 * Тело запроса к шлюзу: то же JSON, с заменой `model`. Не JSON или без
 * `model` (count_tokens и прочее) — без изменений.
 */
export function gatewayBody(body: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return body;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return body;
  const rec = parsed as Record<string, unknown>;
  if (typeof rec.model !== "string") return body;
  return JSON.stringify({ ...rec, model: gatewayModel(rec.model) });
}
