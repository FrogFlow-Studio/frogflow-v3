import type { Block } from "../types";
import { aiAnswer } from "./answer";
import { accessInvite, accessRevoke } from "./access";
import { accessApprove, channelMember } from "./channel";
import { bookingMine, bookingSlots } from "./booking";
import { giftIssue } from "./gift";
import { payInvoice, payTransfer } from "./pay";
import { quizRun } from "./quiz";
import { shopCart } from "./shop";
import { seatsConfirm, seatsPick, seatsRelease } from "./seats";
import { inviteCredit, inviteLink } from "./invite";
import { tableChange, tableDrop, tableFind } from "./rows";
import { tableShow } from "./table";
import { payTerms } from "./terms";
import { ticketIssue } from "./ticket";
import { webSend } from "./web";

/** Блоки, которые есть у каждого бота. */
export const builtinBlocks: Record<string, Block> = {
  "booking.slots": bookingSlots,
  "booking.mine": bookingMine,
  "shop.cart": shopCart,
  "quiz.run": quizRun,
  "access.invite": accessInvite,
  "access.revoke": accessRevoke,
  "access.approve": accessApprove,
  "channel.member": channelMember,
  "pay.invoice": payInvoice,
  "pay.transfer": payTransfer,
  "pay.terms": payTerms,
  "ticket.issue": ticketIssue,
  "gift.issue": giftIssue,
  "table.show": tableShow,
  "table.find": tableFind,
  "table.change": tableChange,
  "table.drop": tableDrop,
  "web.send": webSend,
  "ai.answer": aiAnswer,
  "invite.link": inviteLink,
  "invite.credit": inviteCredit,
  "seats.pick": seatsPick,
  "seats.confirm": seatsConfirm,
  "seats.release": seatsRelease,
};
