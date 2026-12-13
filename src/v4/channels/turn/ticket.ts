import type { V4Db } from "../../core/db";
import { openTicketNo } from "../../core/tickets";
import { WORD_TEXTS } from "../buyer-texts";
import { langKey } from "./common";
import type { ShopMemory, ShopTurnResult } from "./memory";

/**
 * Номер обращения (127, модуль helpdesk) в ответе на «Позвать человека»: строка
 * «Номер вашего обращения: №N» под карточкой. Обращения нет — ответ как был.
 */
export async function withTicketNo(
  db: V4Db,
  botId: string,
  buyerId: string,
  memory: ShopMemory,
  shown: ShopTurnResult,
): Promise<ShopTurnResult> {
  const no = await openTicketNo(db, botId, buyerId);
  if (no == null || !shown.delivery) return shown;
  const line = WORD_TEXTS.TICKET_NO[langKey(memory)].replace("{no}", String(no));
  const card = { ...shown.delivery.card, text: `${shown.delivery.card.text}\n\n${line}` };
  return { ...shown, delivery: { ...shown.delivery, card } };
}
