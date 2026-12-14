import type { V4Db } from "../../core/db";
import { openTicketNo } from "../../core/tickets";
import { contactLink } from "../../core/contact-link";
import { WORD_TEXTS } from "../buyer-texts";
import { HUMAN_REPLY } from "../words";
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

/**
 * «Позвать человека» без модуля «Поддержка» (167): строка «Позвал продавца» и, если
 * продавец задал, его ссылка для связи — как v3 «Связаться» с admin_contact_link.
 */
export async function withHandoffNote(
  db: V4Db,
  botId: string,
  memory: ShopMemory,
  shown: ShopTurnResult,
  /** Ответ уже говорит, что продавца позвали (слово «человек»): только ссылка. */
  opts: { said?: boolean } = {},
): Promise<ShopTurnResult> {
  if (!shown.delivery) return shown;
  const l = langKey(memory);
  const link = await contactLink(db, botId);
  if (opts.said && !link) return shown;
  const lines = [
    ...(opts.said ? [] : [HUMAN_REPLY[l]]),
    ...(link ? [WORD_TEXTS.CONTACT_LINE[l].replace("{link}", link)] : []),
  ];
  const card = {
    ...shown.delivery.card,
    text: `${shown.delivery.card.text}\n\n${lines.join("\n")}`,
  };
  return { ...shown, delivery: { ...shown.delivery, card } };
}
