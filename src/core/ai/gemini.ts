/**
 * Временно (решение владельца 01.12.2026, на Claude нет денег): вызовы ИИ в
 * формате Anthropic Messages уходят напрямую в Google Gemini по ключу Google
 * AI Studio. Код платформы не меняется: клиент Anthropic SDK получает свой
 * `fetch`, который переводит запрос в `generateContent` и ответ обратно.
 *
 * Поддержано то, чем пользуется платформа: system, текст, картинки и PDF
 * (base64), инструменты (tool_use / tool_result), tool_choice, temperature,
 * stop_sequences. Кеш Anthropic (`cache_control`), `thinking` и прочее
 * Claude-специфичное отбрасывается.
 *
 * Подпись мысли Gemini (thoughtSignature) обязана вернуться вместе с вызовом
 * инструмента на следующем шаге; Anthropic-формат её не хранит, поэтому она
 * зашита в id блока tool_use (`gm.<подпись>`).
 */

export const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta";

/** `google/gemini-3.5-flash` → `gemini-3.5-flash`. */
export function geminiModelId(model: string): string {
  return model.replace(/^google\//, "").trim();
}

type Json = Record<string, unknown>;
type Part = Json;
type Content = { role: "user" | "model"; parts: Part[] };

const isObj = (v: unknown): v is Json => Boolean(v) && typeof v === "object" && !Array.isArray(v);

const SIG_PREFIX = "gm.";

function toB64Url(s: string): string {
  return s.replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "~");
}
function fromB64Url(s: string): string {
  return s.replace(/-/g, "+").replace(/_/g, "/").replace(/~/g, "=");
}

/** id блока tool_use: подпись мысли (если есть) плюс порядковый хвост для уникальности. */
export function toolUseId(signature: string | undefined, n: number): string {
  const tail = `${Date.now().toString(36)}${n}`;
  return signature ? `${SIG_PREFIX}${toB64Url(signature)}.${tail}` : `gm_${tail}`;
}

/** Подпись мысли из id блока tool_use, если она там есть. */
export function signatureOf(id: unknown): string | undefined {
  if (typeof id !== "string" || !id.startsWith(SIG_PREFIX)) return undefined;
  const body = id.slice(SIG_PREFIX.length);
  const dot = body.lastIndexOf(".");
  const sig = dot > 0 ? body.slice(0, dot) : body;
  return sig ? fromB64Url(sig) : undefined;
}

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((b) => (isObj(b) && b.type === "text" && typeof b.text === "string" ? b.text : ""))
    .filter(Boolean)
    .join("\n");
}

function mediaPart(block: Json): Part | null {
  const src = block.source;
  if (!isObj(src)) return null;
  if (src.type === "base64" && typeof src.data === "string") {
    const mime =
      typeof src.media_type === "string"
        ? src.media_type
        : block.type === "document"
          ? "application/pdf"
          : "image/jpeg";
    return { inlineData: { mimeType: mime, data: src.data } };
  }
  if (src.type === "url" && typeof src.url === "string") {
    const mime = block.type === "document" ? "application/pdf" : "image/jpeg";
    return { fileData: { mimeType: mime, fileUri: src.url } };
  }
  if (src.type === "text" && typeof src.data === "string") return { text: src.data };
  return null;
}

/** Блоки одного сообщения Anthropic → части Gemini. `names` — id вызова → имя инструмента. */
function partsOf(content: unknown, names: Map<string, string>): Part[] {
  if (typeof content === "string") return content ? [{ text: content }] : [];
  if (!Array.isArray(content)) return [];
  const parts: Part[] = [];
  for (const b of content) {
    if (!isObj(b)) continue;
    if (b.type === "text" && typeof b.text === "string") {
      if (b.text) parts.push({ text: b.text });
    } else if (b.type === "image" || b.type === "document") {
      const p = mediaPart(b);
      if (p) parts.push(p);
    } else if (b.type === "tool_use" && typeof b.name === "string") {
      if (typeof b.id === "string") names.set(b.id, b.name);
      const sig = signatureOf(b.id);
      parts.push({
        functionCall: { name: b.name, args: isObj(b.input) ? b.input : {} },
        ...(sig ? { thoughtSignature: sig } : {}),
      });
    } else if (b.type === "tool_result") {
      const name = (typeof b.tool_use_id === "string" && names.get(b.tool_use_id)) || "tool";
      const text = textOf(b.content);
      parts.push({
        functionResponse: {
          name,
          response: b.is_error === true ? { error: text } : { result: text },
        },
      });
      if (Array.isArray(b.content)) {
        for (const c of b.content) {
          if (isObj(c) && (c.type === "image" || c.type === "document")) {
            const p = mediaPart(c);
            if (p) parts.push(p);
          }
        }
      }
    }
  }
  return parts;
}

function toolConfig(choice: unknown): Json | undefined {
  if (!isObj(choice)) return undefined;
  if (choice.type === "none") return { functionCallingConfig: { mode: "NONE" } };
  if (choice.type === "any") return { functionCallingConfig: { mode: "ANY" } };
  if (choice.type === "tool" && typeof choice.name === "string")
    return { functionCallingConfig: { mode: "ANY", allowedFunctionNames: [choice.name] } };
  return { functionCallingConfig: { mode: "AUTO" } };
}

/** Мысли Gemini считаются в лимит ответа: даём запас сверх max_tokens. */
export const GEMINI_THINKING_HEADROOM = 4096;

/** Тело Anthropic Messages → тело Gemini generateContent. */
export function toGeminiRequest(body: Json): Json {
  const names = new Map<string, string>();
  const contents: Content[] = [];
  const messages = Array.isArray(body.messages) ? body.messages : [];
  for (const m of messages) {
    if (!isObj(m)) continue;
    const role = m.role === "assistant" ? "model" : "user";
    const parts = partsOf(m.content, names);
    if (!parts.length) continue;
    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts.push(...parts);
    else contents.push({ role, parts });
  }

  const system = textOf(body.system);
  const tools = Array.isArray(body.tools)
    ? body.tools
        .filter((t): t is Json => isObj(t) && typeof t.name === "string")
        .filter((t) => !t.type || t.type === "custom")
        .map((t) => ({
          name: t.name,
          ...(typeof t.description === "string" ? { description: t.description } : {}),
          parametersJsonSchema: isObj(t.input_schema) ? t.input_schema : { type: "object" },
        }))
    : [];

  const maxTokens = typeof body.max_tokens === "number" ? body.max_tokens : 1024;
  const generationConfig: Json = {
    maxOutputTokens: maxTokens + GEMINI_THINKING_HEADROOM,
    thinkingConfig: { thinkingLevel: "low" },
  };
  if (typeof body.temperature === "number") generationConfig.temperature = body.temperature;
  if (typeof body.top_p === "number") generationConfig.topP = body.top_p;
  if (Array.isArray(body.stop_sequences) && body.stop_sequences.length)
    generationConfig.stopSequences = body.stop_sequences;

  const tc = tools.length ? toolConfig(body.tool_choice) : undefined;
  return {
    contents,
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    ...(tools.length ? { tools: [{ functionDeclarations: tools }] } : {}),
    ...(tc ? { toolConfig: tc } : {}),
    generationConfig,
  };
}

/** Ответ Gemini → объект Message Anthropic. */
export function fromGeminiResponse(res: Json, model: string): Json {
  const cand =
    Array.isArray(res.candidates) && isObj(res.candidates[0]) ? res.candidates[0] : undefined;
  const parts =
    cand && isObj(cand.content) && Array.isArray(cand.content.parts) ? cand.content.parts : [];
  const content: Json[] = [];
  let n = 0;
  for (const p of parts) {
    if (!isObj(p) || p.thought === true) continue;
    if (typeof p.text === "string" && p.text) {
      const prev = content[content.length - 1];
      if (prev && prev.type === "text") prev.text = `${String(prev.text)}${p.text}`;
      else content.push({ type: "text", text: p.text });
    } else if (isObj(p.functionCall) && typeof p.functionCall.name === "string") {
      const sig = typeof p.thoughtSignature === "string" ? p.thoughtSignature : undefined;
      content.push({
        type: "tool_use",
        id: toolUseId(sig, n++),
        name: p.functionCall.name,
        input: isObj(p.functionCall.args) ? p.functionCall.args : {},
      });
    }
  }
  const finish = cand && typeof cand.finishReason === "string" ? cand.finishReason : "STOP";
  const stop_reason = content.some((c) => c.type === "tool_use")
    ? "tool_use"
    : finish === "MAX_TOKENS"
      ? "max_tokens"
      : "end_turn";
  const u = isObj(res.usageMetadata) ? res.usageMetadata : {};
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  return {
    id: `msg_gm_${typeof res.responseId === "string" ? res.responseId : Date.now().toString(36)}`,
    type: "message",
    role: "assistant",
    model,
    content,
    stop_reason,
    stop_sequence: null,
    usage: {
      input_tokens: num(u.promptTokenCount),
      output_tokens: num(u.candidatesTokenCount) + num(u.thoughtsTokenCount),
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
    },
  };
}

/** Ошибка Gemini → ошибка в формате Anthropic с тем же HTTP-статусом. */
export function geminiError(status: number, text: string): Json {
  let message = text.slice(0, 500);
  try {
    const j = JSON.parse(text) as { error?: { message?: string } };
    if (j.error?.message) message = j.error.message;
  } catch {
    /* текст как есть */
  }
  const type =
    status === 429
      ? "rate_limit_error"
      : status === 401 || status === 403
        ? "authentication_error"
        : status >= 500
          ? "api_error"
          : "invalid_request_error";
  return { type: "error", error: { type, message: `Gemini: ${message}` } };
}

/**
 * `fetch` для клиента Anthropic SDK: POST …/v1/messages уходит в Gemini.
 * Прочие адреса (count_tokens и т. п.) — 404 в формате Anthropic.
 */
export function geminiFetch(opts: {
  model: string;
  apiKey: string;
  timeout?: number;
}): typeof fetch {
  const id = geminiModelId(opts.model);
  return async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const json = (status: number, body: Json, retryAfter?: string) =>
      new Response(JSON.stringify(body), {
        status,
        headers: {
          "content-type": "application/json",
          ...(retryAfter ? { "retry-after": retryAfter } : {}),
        },
      });
    if (!/\/v1\/messages(\?|$)/.test(url) || typeof init?.body !== "string")
      return json(404, {
        type: "error",
        error: { type: "not_found_error", message: "Gemini: не поддерживается" },
      });
    let body: Json;
    try {
      const parsed: unknown = JSON.parse(init.body);
      if (!isObj(parsed)) throw new Error("not an object");
      body = parsed;
    } catch {
      return json(400, {
        type: "error",
        error: { type: "invalid_request_error", message: "Gemini: тело не JSON" },
      });
    }
    const res = await fetch(`${GEMINI_API_BASE}/models/${encodeURIComponent(id)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": opts.apiKey },
      body: JSON.stringify(toGeminiRequest(body)),
      signal: AbortSignal.any([
        AbortSignal.timeout(opts.timeout ?? 30_000),
        ...(init.signal ? [init.signal] : []),
      ]),
    });
    const text = await res.text();
    if (!res.ok) {
      const error = geminiError(res.status, text);
      const message = isObj(error.error) ? String(error.error.message) : "";
      const retryAfter =
        res.status === 429
          ? (res.headers.get("retry-after") ??
            /Please retry in (\d+(?:\.\d+)?)s\./i.exec(message)?.[1])
          : undefined;
      return json(res.status, error, retryAfter);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return json(502, geminiError(502, text));
    }
    return json(200, fromGeminiResponse(isObj(parsed) ? parsed : {}, opts.model));
  };
}
