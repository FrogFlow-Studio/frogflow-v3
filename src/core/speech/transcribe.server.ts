import { env } from "@/config/env";
import { previewReadonly } from "@/lib/preview";

export const MAX_AUDIO_BYTES = 25 * 1024 * 1024; // 25 MB limit for Whisper API
export const AUDIO_FETCH_TIMEOUT_MS = 15_000;
export const WHISPER_API_TIMEOUT_MS = 25_000;

export type TranscribeOptions = {
  apiKey?: string;
  fetchFn?: typeof fetch;
};

/**
 * Быстрая транскрибация голосовых сообщений (WhatsApp / Direct) через Whisper API.
 * Если ключ не задан или расшифровка не удалась — возвращает null,
 * позволяя вызывающему коду штатно ответить «напишите текстом».
 */
export async function transcribeVoice(
  url: string,
  opts: TranscribeOptions = {},
): Promise<string | null> {
  if (previewReadonly()) return null;
  const apiKey = (opts.apiKey ?? env().OPENAI_API_KEY)?.trim();
  if (!apiKey || !/^https?:\/\//i.test(url)) return null;

  const fetchFn = opts.fetchFn ?? fetch;

  try {
    const audioRes = await fetchFn(url, { signal: AbortSignal.timeout(AUDIO_FETCH_TIMEOUT_MS) });
    if (!audioRes.ok) {
      console.warn(`[transcribeVoice] не удалось скачать аудио (${audioRes.status}): ${url}`);
      return null;
    }

    const arrayBuffer = await audioRes.arrayBuffer();
    if (!arrayBuffer || arrayBuffer.byteLength === 0 || arrayBuffer.byteLength > MAX_AUDIO_BYTES) {
      console.warn(
        `[transcribeVoice] некорректный размер аудио: ${arrayBuffer?.byteLength ?? 0} байт`,
      );
      return null;
    }

    const contentType = audioRes.headers.get("content-type")?.toLowerCase() || "audio/ogg";
    let filename = "audio.ogg";
    if (contentType.includes("mp4") || contentType.includes("m4a") || url.includes(".m4a")) {
      filename = "audio.m4a";
    } else if (contentType.includes("mp3") || url.includes(".mp3")) {
      filename = "audio.mp3";
    } else if (contentType.includes("wav") || url.includes(".wav")) {
      filename = "audio.wav";
    }

    const blob = new Blob([arrayBuffer], { type: contentType });
    return (await whisper(blob, filename, apiKey, fetchFn))?.text || null;
  } catch (err) {
    console.warn(
      "[transcribeVoice] исключение при транскрибации:",
      err instanceof Error ? err.message : err,
    );
    return null;
  }
}

async function whisper(
  file: Blob,
  name: string,
  apiKey: string,
  fetchFn: typeof fetch,
  /** Нужна ли длина записи: по ней считается цена. */
  length = false,
): Promise<{ text: string; duration: number | null } | null> {
  const form = new FormData();
  form.append("file", file, name);
  form.append("model", "whisper-1");
  if (length) form.append("response_format", "verbose_json");
  const res = await fetchFn("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
    signal: AbortSignal.timeout(WHISPER_API_TIMEOUT_MS),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    console.warn(`[transcribeVoice] ошибка Whisper API (${res.status}): ${errText}`);
    return null;
  }
  const data = (await res.json()) as { text?: string; duration?: number | string };
  const duration = Number(data.duration);
  return { text: (data.text ?? "").trim(), duration: duration > 0 ? duration : null };
}

/** Цена whisper-1 у OpenAI, $ за минуту. */
export const WHISPER_USD_PER_MINUTE = 0.006;

/**
 * Расшифровка уже скачанного голосового. Файл Telegram скачивает сам канал: в его адресе токен
 * бота, наружу и в журнал он попасть не должен.
 */
export async function transcribeAudio(
  audio: { bytes: Uint8Array<ArrayBuffer>; ext: string },
  opts: TranscribeOptions = {},
): Promise<{ text: string; seconds: number } | null> {
  if (previewReadonly()) return null;
  const apiKey = (opts.apiKey ?? env().OPENAI_API_KEY)?.trim();
  if (!apiKey) return null;
  // Telegram зовёт голосовые .oga, Whisper такого расширения не знает.
  const ext = /^(mp3|mp4|m4a|wav|webm|mpga|mpeg|flac)$/.test(audio.ext) ? audio.ext : "ogg";
  const r = await whisper(
    new Blob([audio.bytes]),
    `audio.${ext}`,
    apiKey,
    opts.fetchFn ?? fetch,
    true,
  );
  // Длину не назвали — считаем по самой плотной записи, чтобы не списать меньше цены.
  return r && { text: r.text, seconds: r.duration ?? audio.bytes.length / 2000 };
}
