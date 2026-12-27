// «Счёт на Kaspi выставляю сам» в Instagram/WhatsApp: те же шаги, что в
// боте (channels/telegram/update/kaspi-invoice) — номер для счёта, затем
// БИН и название, если продавец их спрашивает. Реквизитов и чека нет.
import { formatMoney } from "@/core/money/money";
import { displayNo, getOrder } from "@/core/orders/orders";
import {
  formatKaspiPhone,
  kaspiInvoiceSettings,
  normalizeKaspiPhone,
  parseBinAnswer,
  saveOrderInvoice,
} from "@/core/payments/kaspi-invoice";
import { adminTelegramApi } from "@/channels/telegram/notify";
import { plain } from "../shop-flow";
import { reply, setMode, type Shop, type ShopOutcome } from "./context.server";

/** Номер, который у покупателя уже есть: из профиля или номер WhatsApp. */
function knownPhone(s: Shop): string | null {
  return (
    normalizeKaspiPhone(s.customer.contactPhone) ??
    (s.platform === "whatsapp" ? normalizeKaspiPhone(s.customer.userKey.replace(/^wa_/, "")) : null)
  );
}

export async function askKaspiPhone(
  s: Shop,
  order: { id: number; no: number; due: number; currency: string },
): Promise<boolean> {
  await setMode(s, {
    mode: "awaiting_kaspi_phone",
    pending_order_id: order.id,
    pending_display_no: order.no,
    kaspi_phone: undefined,
  });
  const own = knownPhone(s);
  return reply(s, s.m.kaspiInvoicePhonePrompt(order.no, formatMoney(order.due, order.currency)), {
    force: true,
    queueOnLimit: { orderId: order.id },
    ...(own
      ? {
          buttons: [
            {
              type: "postback" as const,
              // Кнопка Direct — до 20 знаков: номер без пробелов, чтобы не обрезался.
              title: `📱 ${own}`,
              payload: "KINV:phone",
            },
          ],
        }
      : {}),
  });
}

/** Текст на шаге счёта; ответ не по шагу сюда не доходит (stepAnswerFits). */
export async function kaspiInvoiceText(s: Shop, text: string): Promise<ShopOutcome> {
  if (s.customer.state.mode === "awaiting_kaspi_phone") {
    const phone = normalizeKaspiPhone(text);
    if (!phone) await reply(s, s.m.kaspiInvoicePhoneInvalid, { force: true });
    else await afterPhone(s, phone);
    return "handled";
  }
  const parsed = parseBinAnswer(text);
  if (!parsed) await reply(s, s.m.kaspiInvoiceBinInvalid, { force: true, buttons: skipButtons(s) });
  else await finish(s, parsed.bin, parsed.company);
  return "handled";
}

/** Кнопки: `KINV:phone` — номер, что уже есть; `KINV:skip` — без БИН (шаг — по режиму). */
export async function kaspiInvoiceButton(s: Shop, what: string): Promise<ShopOutcome> {
  if (what === "phone" && s.customer.state.mode === "awaiting_kaspi_phone") {
    const phone = knownPhone(s);
    if (!phone) await reply(s, s.m.kaspiInvoicePhoneInvalid, { force: true });
    else await afterPhone(s, phone);
  }
  if (what === "skip" && s.customer.state.mode === "awaiting_kaspi_bin")
    await finish(s, null, null);
  return "handled";
}

function skipButtons(s: Shop) {
  return [
    {
      type: "postback" as const,
      title: plain(s.m.kaspiInvoiceBinSkipBtn),
      payload: "KINV:skip",
    },
  ];
}

async function afterPhone(s: Shop, phone: string): Promise<void> {
  const settings = await kaspiInvoiceSettings(s.ctx);
  await setMode(s, {
    kaspi_phone: phone,
    mode: settings.bin ? "awaiting_kaspi_bin" : "awaiting_kaspi_phone",
  });
  if (!settings.bin) return finish(s, null, null);
  await reply(s, s.m.kaspiInvoiceBinPrompt, { force: true, buttons: skipButtons(s) });
}

async function finish(s: Shop, bin: string | null, company: string | null): Promise<void> {
  const orderId = Number(s.customer.state.pending_order_id);
  const phone = normalizeKaspiPhone(s.customer.state.kaspi_phone);
  const order = orderId ? await getOrder(s.ctx, orderId) : null;
  await setMode(s, {
    mode: "idle",
    kaspi_phone: undefined,
    pending_order_id: undefined,
    pending_display_no: undefined,
  });
  if (
    !phone ||
    !order ||
    Number(order.telegram_id) !== s.customer.telegramId ||
    order.status !== "awaiting_payment"
  )
    return;
  await saveOrderInvoice(s.ctx, order.id, { phone, bin, company });
  const { amountDueNow } = await import("@/core/fulfillment/fulfillment");
  const due = await amountDueNow(s.ctx, {
    total: Number(order.total),
    fulfillment_kind: order.fulfillment_kind,
  });
  await reply(
    s,
    s.m.kaspiInvoiceAccepted(
      displayNo(order),
      formatMoney(due, order.currency),
      formatKaspiPhone(phone),
    ),
    { force: true },
  );
  const api = adminTelegramApi(s.ctx);
  if (!api) return;
  const { notifyAdminNewOrder } = await import("@/channels/telegram/admin-notify");
  await notifyAdminNewOrder(s.ctx, api, order, null);
}
