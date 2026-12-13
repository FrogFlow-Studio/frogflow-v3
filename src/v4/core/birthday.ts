import { attempt, type V4Db, type V4Refusal } from "./db";

export { parseBirthdayDay, showBirthdayDay } from "./birthday-day";

/**
 * Поздравление с днём рождения (143, модуль funnel), как в v3 (core/funnel/birthday):
 * покупателю в его день — текст продавца с {name} и {promo}, раз в год. Ставит крон
 * (queue_birthdays в tick), шлёт крон уведомлений. День — «MM-DD» без года.
 */
export type BirthdayGreeting = { enabled: boolean; text: string; promo: string };

/** Как в v3 по умолчанию: выключено, тёплый текст с именем и промокодом. */
export function defaultBirthdayGreeting(): BirthdayGreeting {
  return {
    enabled: false,
    text: "{name}, с днём рождения! Дарим промокод {promo} — загляните в каталог.",
    promo: "",
  };
}

export function validBirthdayGreeting(c: BirthdayGreeting): boolean {
  const t = c.text.trim().length;
  return t >= 1 && t <= 2000 && c.promo.trim().length <= 40;
}

function fromJson(v: unknown): BirthdayGreeting | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  return { enabled: o.enabled === true, text: String(o.text ?? ""), promo: String(o.promo ?? "") };
}

export async function birthdayGreeting(db: V4Db, botId: string): Promise<BirthdayGreeting> {
  const v = (await db.call("birthday_greeting_settings", { p_bot_id: botId }))[0]
    ?.birthday_greeting_settings;
  return fromJson(v) ?? defaultBirthdayGreeting();
}

export async function setBirthdayGreeting(
  db: V4Db,
  botId: string,
  c: BirthdayGreeting,
): Promise<{ ok: true; value: BirthdayGreeting } | { ok: false; code: "birthday_bad" }> {
  if (!validBirthdayGreeting(c)) return { ok: false, code: "birthday_bad" };
  const v = (
    await db.call("set_birthday_greeting", {
      p_bot_id: botId,
      p_enabled: c.enabled,
      p_text: c.text,
      p_promo: c.promo,
    })
  )[0]?.set_birthday_greeting;
  return { ok: true, value: fromJson(v) ?? c };
}

/** День рождения покупателя («MM-DD» или null — стереть). Чужой покупатель — false. */
export function setBuyerBirthday(
  db: V4Db,
  botId: string,
  buyerId: string,
  day: string | null,
): Promise<{ ok: true; value: boolean } | { ok: false; code: V4Refusal }> {
  return attempt(async () => {
    const r = await db.call("set_buyer_birthday", {
      p_bot_id: botId,
      p_buyer_id: buyerId,
      p_day: day,
    });
    return r[0]?.set_buyer_birthday === true;
  });
}

/** Дни рождения покупателей страницы: id → «MM-DD». */
export async function buyerBirthdays(
  db: V4Db,
  botId: string,
  buyerIds: string[],
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < buyerIds.length; i += 200) {
    const rows = await db.call("buyer_birthdays", {
      p_bot_id: botId,
      p_buyer_ids: buyerIds.slice(i, i + 200),
    });
    for (const r of rows) out.set(String(r.buyer_id), String(r.birthday));
  }
  return out;
}
