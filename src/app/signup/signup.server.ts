import { REFRESH } from "./challenge";
import { SIGNUP_UNAVAILABLE } from "./refusals";
import { serviceDb } from "@/core/db/client.server";
import { SIGNUP_CHALLENGE_PREFIX, pruneSignupChallenges } from "@/core/retention/retention";
import { sha256Hex } from "@/lib/hash";

/**
 * Лимит самостоятельной регистрации. Схему не трогаем: регистрации и так
 * пишутся в bot_events (kind=onboard, actor=signup), отпечаток адреса кладём
 * в payload. Вместе с задачей для браузера (challenge.ts) и полем-приманкой
 * это защита открытой формы от ботов.
 */
export const SIGNUP_LIMITS = { perIpPerDay: 8, totalPerDay: 150 } as const;

/** Адрес в журнал — не как есть, а 16 байт sha256. */
export function ipHash(ip: string | null): string {
  return sha256Hex(`ff-signup\0${ip ?? "unknown"}`, 32);
}

export function signupVerdict(counts: { ip: number; total: number }): string | null {
  if (counts.ip >= SIGNUP_LIMITS.perIpPerDay)
    return "С этого адреса уже зарегистрированы магазины. Попробуйте завтра или напишите нам.";
  if (counts.total >= SIGNUP_LIMITS.totalPerDay)
    return "Регистрация на сегодня временно закрыта. Попробуйте завтра или напишите нам.";
  return null;
}

/** null — можно регистрировать; иначе текст отказа. Ошибка базы — отказ. */
export async function signupRefusal(hash: string, nonce?: string): Promise<string | null> {
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const base = () =>
    serviceDb()
      .from("bot_events")
      .select("id", { count: "exact", head: true })
      .eq("kind", "onboard")
      .eq("actor", "signup")
      .gte("at", since);
  const [byIp, total, reused] = await Promise.all([
    base().eq("payload->>ip_hash", hash),
    base(),
    nonce ? base().eq("payload->>challenge", nonce) : Promise.resolve({ error: null, count: 0 }),
  ]);
  if (byIp.error || total.error || reused.error) return SIGNUP_UNAVAILABLE;
  if ((reused.count ?? 0) > 0) return REFRESH;
  return signupVerdict({ ip: byIp.count ?? 0, total: total.count ?? 0 });
}

export const CHALLENGE_PREFIX = SIGNUP_CHALLENGE_PREFIX;

/**
 * Бронь решённой задачи до создания магазина: вставка строки
 * `operator_settings` с ключом `signup_challenge:<nonce>`. Ключ уникален,
 * поэтому из двух одновременных отправок с одним решением проходит одна —
 * проверка по журналу регистраций этого не ловила: обе успевали её пройти,
 * пока ни одна не записала событие. Просроченные брони подчищаются.
 */
export async function claimChallenge(nonce: string, now = Date.now()): Promise<string | null> {
  const db = serviceDb();
  const { error } = await db.from("operator_settings").insert({
    key: `${CHALLENGE_PREFIX}${nonce}`,
    value: new Date(now + 24 * 3600_000).toISOString(),
  });
  if (error?.code === "23505") return REFRESH;
  if (error) return SIGNUP_UNAVAILABLE;
  await pruneSignupChallenges(now).catch(() => undefined);
  return null;
}

/** Вернуть задачу, если создание не дошло до вставки (например, занятый логин). */
export async function releaseChallenge(nonce: string): Promise<void> {
  await serviceDb()
    .from("operator_settings")
    .delete()
    .eq("key", `${CHALLENGE_PREFIX}${nonce}`)
    .then(
      () => undefined,
      () => undefined,
    );
}

/**
 * Атомарная бронь дневного слота по IP (закрывает TOCTOU-гонку при параллельных
 * запросах с одного адреса). Возвращает ключ брони для отката при ошибке валидации
 * или `{ error }` при исчерпании дневного лимита.
 */
export async function claimIpSlot(
  hash: string,
  now = Date.now(),
): Promise<{ slotKey: string } | { error: string }> {
  const db = serviceDb();
  const day = new Date(now).toISOString().slice(0, 10);
  const exp = new Date(now + 24 * 3600_000).toISOString();
  for (let i = 0; i < SIGNUP_LIMITS.perIpPerDay; i++) {
    const slotKey = `${CHALLENGE_PREFIX}ip:${day}:${hash.slice(0, 16)}:${i}`;
    const { error } = await db.from("operator_settings").insert({ key: slotKey, value: exp });
    if (!error) return { slotKey };
    if (error.code !== "23505") return { error: SIGNUP_UNAVAILABLE };
  }
  return {
    error: "С этого адреса уже зарегистрированы магазины. Попробуйте завтра или напишите нам.",
  };
}

/** Освободить слот IP, если регистрация не прошла проверку (например, логин занят). */
export async function releaseIpSlot(slotKey: string): Promise<void> {
  await serviceDb()
    .from("operator_settings")
    .delete()
    .eq("key", slotKey)
    .then(
      () => undefined,
      () => undefined,
    );
}
