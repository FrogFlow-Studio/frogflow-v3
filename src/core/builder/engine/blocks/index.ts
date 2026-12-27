import type { Block } from "../types";
import { accessInvite, accessRevoke } from "./access";
import { bookingMine, bookingSlots } from "./booking";
import { payInvoice, payTransfer } from "./pay";
import { quizRun } from "./quiz";
import { shopCart } from "./shop";
import { seatsConfirm, seatsPick, seatsRelease } from "./seats";
import { inviteCredit, inviteLink } from "./invite";
import { tableChange, tableDrop, tableFind } from "./rows";
import { tableShow } from "./table";
import { ticketIssue } from "./ticket";

/** Блоки, которые есть у каждого бота. */
export const builtinBlocks: Record<string, Block> = {
  "booking.slots": bookingSlots,
  "booking.mine": bookingMine,
  "shop.cart": shopCart,
  "quiz.run": quizRun,
  "access.invite": accessInvite,
  "access.revoke": accessRevoke,
  "pay.invoice": payInvoice,
  "pay.transfer": payTransfer,
  "ticket.issue": ticketIssue,
  "table.show": tableShow,
  "table.find": tableFind,
  "table.change": tableChange,
  "table.drop": tableDrop,
  "invite.link": inviteLink,
  "invite.credit": inviteCredit,
  "seats.pick": seatsPick,
  "seats.confirm": seatsConfirm,
  "seats.release": seatsRelease,
};
