// «Счёт на Kaspi выставляю сам» в боте: после заказа — номер для счёта и,
// если продавец включил, БИН и название покупателя; реквизитов и чека нет.
import { setState } from "@/core/customers/customers";
import { formatMoney } from "@/core/money/money";
import { displayNo, getOrder } from "@/core/orders/orders";
import {
  formatKaspiPhone,
  kaspiInvoiceSettings,
  normalizeKaspiPhone,
  parseBinAnswer,
  saveOrderInvoice,
} from "@/core/payments/kaspi-invoice";
import { notifyAdminNewOrder } from "../admin-notify";
import { type Bot, mainMenu, send } from "./bot";

/** Режимы шагов счёта: следующий текст покупателя — номер или БИН. */
export const KASPI_INVOICE_MODES: ReadonlySet<unknown> = new Set([
  "awaiting_kaspi_phone",
  "awaiting_kaspi_bin",
]);

/** Первый шаг после заказа: на какой номер выставить счёт. */
export async function askKaspiPhone(
  b: Bot,
  order: { id: number; no: number; due: number; currency: string },
): Promise<void> {
  const { kaspi_phone: _kp, ...rest } = b.customer.state;
  b.customer = await setState(b.ctx, b.customer, {
    ...rest,
    mode: "awaiting_kaspi_phone",
    pending_order_id: order.id,
    pending_display_no: order.no,
  });
  const own = normalizeKaspiPhone(b.customer.contactPhone);
  await send(b, b.m.kaspiInvoicePhonePrompt(order.no, formatMoney(order.due, order.currency)), {
    reply_markup: own
      ? {
          inline_keyboard: [
            [
              {
                text: b.m.kaspiInvoiceUsePhoneBtn(formatKaspiPhone(own)),
                callback_data: "kinv:phone",
              },
            ],
          ],
        }
      : { remove_keyboard: true },
  });
}

/** Текст на шаге счёта (режим из KASPI_INVOICE_MODES). */
export async function kaspiInvoiceText(b: Bot, text: string): Promise<void> {
  if (b.customer.state.mode === "awaiting_kaspi_phone") {
    const phone = normalizeKaspiPhone(text);
    if (!phone) return void (await send(b, b.m.kaspiInvoicePhoneInvalid));
    return afterPhone(b, phone);
  }
  if (b.customer.state.mode === "awaiting_kaspi_bin") {
    const parsed = parseBinAnswer(text);
    if (!parsed)
      return void (await send(b, b.m.kaspiInvoiceBinInvalid, { reply_markup: skipKeyboard(b) }));
    return finish(b, parsed.bin, parsed.company);
  }
}

/**
 * Кнопки шагов: `kinv:phone` — номер из профиля, `kinv:skip` — без БИН. Шаг
 * проверяется по режиму: кнопка старого сообщения, когда шаг уже пройден,
 * ничего не делает, а на шаге нового заказа даёт тот же ответ, что и там.
 */
export async function kaspiInvoiceButton(b: Bot, data: string): Promise<void> {
  const [, what] = data.split(":");
  if (what === "phone" && b.customer.state.mode === "awaiting_kaspi_phone") {
    const phone = normalizeKaspiPhone(b.customer.contactPhone);
    if (!phone) return void (await send(b, b.m.kaspiInvoicePhoneInvalid));
    return afterPhone(b, phone);
  }
  if (what === "skip" && b.customer.state.mode === "awaiting_kaspi_bin")
    return finish(b, null, null);
}

function skipKeyboard(b: Bot) {
  return {
    inline_keyboard: [
      [
        {
          text: b.m.kaspiInvoiceBinSkipBtn,
          callback_data: "kinv:skip",
        },
      ],
    ],
  };
}

async function afterPhone(b: Bot, phone: string): Promise<void> {
  const settings = await kaspiInvoiceSettings(b.ctx);
  b.customer = await setState(b.ctx, b.customer, {
    ...b.customer.state,
    kaspi_phone: phone,
    mode: settings.bin ? "awaiting_kaspi_bin" : "awaiting_kaspi_phone",
  });
  if (!settings.bin) return finish(b, null, null);
  await send(b, b.m.kaspiInvoiceBinPrompt, { reply_markup: skipKeyboard(b) });
}

/**
 * Данные записаны — заказ ждёт счёта. Покупателю: счёт придёт в Kaspi;
 * продавцу: уведомление с номером, БИН и списком для счёта (admin-notify).
 */
async function finish(b: Bot, bin: string | null, company: string | null): Promise<void> {
  const orderId = Number(b.customer.state.pending_order_id);
  const phone = normalizeKaspiPhone(b.customer.state.kaspi_phone);
  const {
    kaspi_phone: _kp,
    pending_order_id: _po,
    pending_display_no: _pd,
    ...rest
  } = b.customer.state;
  const order = orderId ? await getOrder(b.ctx, orderId) : null;
  // Чужой или уже закрытый заказ (отменили, пока покупатель отвечал) — шаг молча закрываем.
  if (
    !phone ||
    !order ||
    Number(order.telegram_id) !== b.customer.telegramId ||
    order.status !== "awaiting_payment"
  ) {
    b.customer = await setState(b.ctx, b.customer, { ...rest, mode: "idle" });
    return;
  }
  await saveOrderInvoice(b.ctx, order.id, { phone, bin, company });
  b.customer = await setState(b.ctx, b.customer, { ...rest, mode: "idle" });
  const { amountDueNow } = await import("@/core/fulfillment/fulfillment");
  const due = await amountDueNow(b.ctx, {
    total: Number(order.total),
    fulfillment_kind: order.fulfillment_kind,
  });
  await send(
    b,
    b.m.kaspiInvoiceAccepted(
      displayNo(order),
      formatMoney(due, order.currency),
      formatKaspiPhone(phone),
    ),
    { reply_markup: mainMenu(b) },
  );
  await notifyAdminNewOrder(b.ctx, b.api, order, null);
}
