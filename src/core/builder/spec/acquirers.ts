/**
 * Кассы, через которые бот из конструктора принимает деньги картой: те же, что у магазинов
 * («Настройки», раздел «Оплата»). Ключ пишется в pay.invoice.provider и в журнал оплат.
 */
export const ACQUIRER_KEYS = ["kaspi_pay", "robokassa", "prodamus", "stripe", "crypto"] as const;
export type AcquirerKey = (typeof ACQUIRER_KEYS)[number];

/** Звёзд в месяц за подписку: больше Telegram не разрешает. */
export const STARS_MONTHLY_MAX = 10_000;

/**
 * Номер счёта конструктора для касс. Кассы возвращают один номер, а заказы магазина живут в том
 * же кабинете: у счетов свой отрезок между заказами и остатками (RK_BALANCE_BASE = 1e15).
 */
const BASE = 500_000_000_000_000;
const END = 1_000_000_000_000_000;

export const acquirerInvoiceNo = (invoiceId: string): number => {
  const n = Number(invoiceId);
  if (!Number.isInteger(n) || n <= 0 || BASE + n >= END) throw new RangeError(`счёт ${invoiceId}`);
  return BASE + n;
};

/** Номер счёта конструктора из номера у кассы; null — это заказ магазина. */
export const invoiceOfAcquirer = (no: number): string | null =>
  Number.isSafeInteger(no) && no > BASE && no < END ? String(no - BASE) : null;
