import { displayNo } from "@/core/orders/pure";
import { PROOF_LOCK_DAYS } from "@/core/instagram/direct-bot-settings";
import { shopLinks } from "@/core/storefront/share-links";
import { reply, type Shop, type ShopOutcome } from "./context.server";
import { isLockedAction, linkButtons, linksText, type ProofLock } from "./proof-lock";
import { PROOF_LOCK_COPY } from "./proof-lock-copy";

/**
 * Чтение и ответ настройки proof_lock (чистая часть — shop/proof-lock).
 * Заказ на проверке ищется на каждое сообщение покупателя, только когда
 * настройка включена: после «Подтвердить» или «Отклонить» у продавца заказ
 * уходит из «чек на проверке», и каталог открывается сам, без отметок в
 * состоянии покупателя.
 */
export async function loadProofLock(s: Shop): Promise<ProofLock | null> {
  if (!s.bot.features.proof_lock) return null;
  const since = new Date(Date.now() - PROOF_LOCK_DAYS * 86_400_000).toISOString();
  const { data, error } = await s.ctx.db
    .from("orders")
    .select("id, order_no, display_no")
    .eq("telegram_id", s.customer.telegramId)
    .eq("platform", s.platform)
    .eq("status", "awaiting_confirmation")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    // Не прочитали — магазин работает как без настройки: закрыть покупателю
    // каталог по сбою базы хуже, чем пропустить одно нажатие.
    console.warn(
      `[proof-lock:${s.ctx.tenant.id}] заказ на проверке не прочитан для ${s.customer.userKey}: ${error.message}`,
    );
    return null;
  }
  return data ? lockOf(s, data) : null;
}

/** Чек по заказу только что принят (shop/receipt): закрываем каталог с этого же ответа. */
export function lockAfterProof(
  s: Shop,
  order: { id: number; order_no: number; display_no: number | null; status: string },
): void {
  if (!s.bot.features.proof_lock || order.status !== "awaiting_confirmation") return;
  s.lock = lockOf(s, order);
}

function lockOf(
  s: Shop,
  o: { id: number; order_no: number; display_no: number | null },
): ProofLock {
  return { orderId: o.id, no: displayNo(o), links: shopLinks(s.ctx.tenant, s.ctx.appUrl) };
}

/**
 * Дописка к «чек получен»: каталог здесь закрыт до проверки, и где он есть.
 * Без включённой настройки — пусто.
 */
export function proofLockNote(s: Shop): string {
  if (!s.lock) return "";
  const c = PROOF_LOCK_COPY[s.locale];
  const links = linksText(s.lock, s.locale, s.platform !== "instagram");
  return `\n\n${c.note}${links ? `\n${links}` : ""}`;
}

/** Ответ на закрытое действие: чек на проверке, ссылки на бота и сайт. */
export async function replyLocked(s: Shop, lock: ProofLock): Promise<ShopOutcome> {
  const c = PROOF_LOCK_COPY[s.locale];
  const instagram = s.platform === "instagram";
  const head = c.locked(lock.no);
  const links = linksText(lock, s.locale, !instagram);
  const buttons = linkButtons(lock, s.locale, s.platform);
  s.why = "чек на проверке: каталог и корзина закрыты до подтверждения (настройка)";
  // Повтор того же нажатия в течение полутора минут — без второго такого же ответа (reply).
  await reply(s, links ? `${head}\n\n${links}` : head, {
    buttons,
    ...(buttons.length
      ? { textWithoutButtons: `${head}\n\n${linksText(lock, s.locale, true)}` }
      : {}),
  });
  return "handled";
}

/**
 * Закрытое действие при чеке на проверке: ответили и дальше не идём (true).
 * Настройка выключена, чека на проверке нет или действие открыто — false.
 */
export async function blockedByProofLock(s: Shop, command: string | null): Promise<boolean> {
  if (!s.lock || !isLockedAction(command)) return false;
  await replyLocked(s, s.lock);
  return true;
}
