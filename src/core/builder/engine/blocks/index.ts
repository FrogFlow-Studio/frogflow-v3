import type { Block } from "../types";
import { accessInvite, accessRevoke } from "./access";
import { bookingSlots } from "./booking";
import { payInvoice, payTransfer } from "./pay";
import { quizRun } from "./quiz";
import { shopCart } from "./shop";
import { seatsConfirm, seatsPick, seatsRelease } from "./seats";
import { tableShow } from "./table";
import { ticketIssue } from "./ticket";

/** Блоки, которые есть у каждого бота. */
export const builtinBlocks: Record<string, Block> = {
  "booking.slots": bookingSlots,
  "shop.cart": shopCart,
  "quiz.run": quizRun,
  "access.invite": accessInvite,
  "access.revoke": accessRevoke,
  "pay.invoice": payInvoice,
  "pay.transfer": payTransfer,
  "ticket.issue": ticketIssue,
  "table.show": tableShow,
  "seats.pick": seatsPick,
  "seats.confirm": seatsConfirm,
  "seats.release": seatsRelease,
};
