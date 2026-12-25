import { sendOperatorAlert } from "@/app/operator/health-alerts.server";
import { env } from "@/config/env";
import { signupGoodsLabel, signupOriginLabel, type SignupOrigin } from "@/core/signup/origin";
import { verticalDef, type VerticalKey } from "@/core/verticals/registry";

/** Сколько продавец ждёт отправку: дальше форма отвечает, что бы ни делал Telegram. */
export const SIGNUP_NOTICE_WAIT_MS = 4_000;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export type SignupNotice = {
  botId: string;
  name: string;
  vertical: VerticalKey;
  contact?: string;
  origin: SignupOrigin | null;
  /** false — пробный период должен был включиться и не включился. */
  trial: boolean;
};

export function signupNoticeHtml(n: SignupNotice, appUrl: string): string {
  const lines = [
    `🆕 <b>Новая регистрация</b>: «${esc(n.name)}»`,
    `Ниша: ${esc(verticalDef(n.vertical).title)}`,
    `Контакт: ${esc(n.contact?.trim() || "не указан")}`,
    // Товар не из списка — отдельной строкой ниже, не в «Откуда».
    `Откуда: ${esc(signupOriginLabel(n.origin && { source: n.origin.source, page: n.origin.page }) ?? "неизвестно")}`,
  ];
  const goods = signupGoodsLabel(n.origin);
  if (goods)
    lines.push(
      `⚠️ Товар не из списка ниш (${esc(goods)}): напишите продавцу и помогите настроить магазин.`,
    );
  if (!n.trial) lines.push("⚠️ Пробный период не включился, включите его в карточке.");
  return `${lines.join("\n")}\n\n${esc(`${appUrl.replace(/\/$/, "")}/operator/clients/${n.botId}`)}`;
}

/**
 * Оператору о новом магазине, в канал оповещений из «Настроек» оператора.
 * Одна попытка: вызывается один раз на созданный магазин (задача со страницы
 * уже занята claimChallenge). Сбой и зависание регистрацию не ломают.
 */
export async function notifySignup(
  n: SignupNotice,
  waitMs: number = SIGNUP_NOTICE_WAIT_MS,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((r) => {
    timer = setTimeout(() => r("late"), waitMs);
  });
  // Обёртка в async: синхронный сбой (текст, окружение) тоже попадает в catch, а отказ после предела не остаётся без обработчика.
  const send = (async () => sendOperatorAlert(signupNoticeHtml(n, env().APP_URL)))().catch(
    (e: unknown) => ({
      ok: false as const,
      reason: "failed" as const,
      error: e instanceof Error ? e.message : String(e),
    }),
  );
  const r = await Promise.race([send, late]);
  clearTimeout(timer);
  if (r === "late") console.error(`[signup] notice for ${n.botId}: не дождались Telegram`);
  else if (!r.ok && r.reason === "failed")
    console.error(`[signup] notice for ${n.botId}: ${r.error}`);
}
