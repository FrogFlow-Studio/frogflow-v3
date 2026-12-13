import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "../core/db";

/**
 * Эфиры курса (157, как эфиры потока v3): живые занятия по расписанию. У эфира —
 * название, начало, длительность (нет — 3 часа), ссылка (https, можно позже) и
 * запись. Поток задан — эфир видят только его ученики, нет — все ученики курса.
 */
export type CourseLive = {
  id: string;
  streamId: string | null;
  title: string;
  startsAt: string;
  durationMin: number | null;
  link: string | null;
  recording: string | null;
};

export type SaveLiveCode = "no_product" | "no_stream" | "bad_live" | "too_many";

const iso = (v: unknown) => new Date(String(v)).toISOString();
const isHttps = (v: string) => {
  try {
    return new URL(v).protocol === "https:" && v.length <= 500;
  } catch {
    return false;
  }
};

export async function listLives(db: V4Db, botId: string, productId: string): Promise<CourseLive[]> {
  const rows = await db.call("list_lives", { p_bot_id: botId, p_product_id: productId });
  return rows.map((r) => ({
    id: String(r.id),
    streamId: typeof r.stream_id === "string" ? r.stream_id : null,
    title: String(r.title),
    startsAt: iso(r.starts_at),
    durationMin: r.duration_min == null ? null : Number(r.duration_min),
    link: typeof r.link === "string" ? r.link : null,
    recording: typeof r.recording === "string" ? r.recording : null,
  }));
}

/** Записать эфир: тот же id — правка (повтор запроса безопасен), новый — добавление. */
export async function saveLive(
  db: V4Db,
  input: {
    botId: string;
    productId: string;
    streamId: string | null;
    id: string;
    title: string;
    startsAt: string;
    durationMin: number | null;
    link: string | null;
    recording: string | null;
    by: string;
  },
): Promise<{ ok: true } | { ok: false; code: SaveLiveCode }> {
  const link = input.link?.trim() || null;
  const recording = input.recording?.trim() || null;
  // Ссылку проверяем и здесь: «https://» в начале пропустит база, а битый адрес — нет.
  if ((link && !isHttps(link)) || (recording && !isHttps(recording)))
    return { ok: false, code: "bad_live" };
  const r = (
    await db.call("save_live", {
      p_bot_id: input.botId,
      p_product_id: input.productId,
      p_stream_id: input.streamId,
      p_id: input.id,
      p_title: input.title,
      p_starts_at: input.startsAt,
      p_duration_min: input.durationMin,
      p_link: link,
      p_recording: recording,
      p_by: input.by,
    })
  )[0]?.save_live;
  if (typeof r !== "string") throw serverFailure("v4.save_live: пустой ответ");
  if (r === "ok") return { ok: true };
  if (r === "no_product" || r === "no_stream" || r === "bad_live" || r === "too_many")
    return { ok: false, code: r };
  throw serverFailure(`v4.save_live: неизвестный ответ ${r}`);
}

export async function deleteLive(db: V4Db, botId: string, id: string): Promise<boolean> {
  const r = (await db.call("delete_live", { p_bot_id: botId, p_id: id }))[0]?.delete_live;
  if (typeof r !== "boolean") throw serverFailure("v4.delete_live: пустой ответ");
  return r;
}
