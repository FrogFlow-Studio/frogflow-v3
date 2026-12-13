import type { V4Db } from "./db";

/**
 * Возвратные продажи (125, модуль winback), как в v3 (core/winback): покупателю,
 * который давно не заказывал, — до двух сообщений с текстом продавца ({name},
 * {promo}). Ставит крон (queue_winback в tick), шлёт крон уведомлений.
 */
export type WinbackConfig = {
  enabled: boolean;
  days1: number;
  text1: string;
  days2: number | null;
  text2: string;
  promo: string;
};

/** Как в v3 (defaultWinback): серия выключена, 30 и 60 дней. */
export function defaultWinback(): WinbackConfig {
  return {
    enabled: false,
    days1: 30,
    text1: "{name}, давно не виделись! Загляните в каталог — там новинки.",
    days2: 60,
    text2: "{name}, напоминаем о себе: для вас действует промокод {promo}.",
    promo: "",
  };
}

export function validWinback(c: WinbackConfig): boolean {
  const t = (s: string) => s.trim().length >= 1 && s.trim().length <= 1000;
  return (
    Number.isInteger(c.days1) &&
    c.days1 >= 3 &&
    c.days1 <= 365 &&
    (c.days2 === null || (Number.isInteger(c.days2) && c.days2 > c.days1 && c.days2 <= 365)) &&
    t(c.text1) &&
    t(c.text2) &&
    c.promo.trim().length <= 40
  );
}

function fromJson(v: unknown): WinbackConfig | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  return {
    enabled: o.enabled === true,
    days1: Number(o.days1),
    text1: String(o.text1 ?? ""),
    days2: o.days2 == null ? null : Number(o.days2),
    text2: String(o.text2 ?? ""),
    promo: String(o.promo ?? ""),
  };
}

export async function winbackSettings(db: V4Db, botId: string): Promise<WinbackConfig> {
  const v = (await db.call("winback_settings", { p_bot_id: botId }))[0]?.winback_settings;
  return fromJson(v) ?? defaultWinback();
}

export async function setWinback(
  db: V4Db,
  botId: string,
  c: WinbackConfig,
): Promise<{ ok: true; value: WinbackConfig } | { ok: false; code: "bad_winback" }> {
  if (!validWinback(c)) return { ok: false, code: "bad_winback" };
  const v = (
    await db.call("set_winback", {
      p_bot_id: botId,
      p_enabled: c.enabled,
      p_days1: c.days1,
      p_text1: c.text1,
      p_days2: c.days2,
      p_text2: c.text2,
      p_promo: c.promo,
    })
  )[0]?.set_winback;
  return { ok: true, value: fromJson(v) ?? c };
}
