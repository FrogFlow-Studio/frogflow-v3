const SIGN: Record<string, string> = {
  KZT: "₸",
  KGS: "сом",
  UZS: "сўм",
  RUB: "₽",
  USD: "$",
  XTR: "⭐",
};

/** Сумма с валютой: «12 500 ₸», «99.50 $». */
export function money(n: number, currency: string): string {
  const [whole, cents] = (Number.isInteger(n) ? String(n) : n.toFixed(2)).split(".");
  const grouped = whole!.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${grouped}${cents ? `.${cents}` : ""} ${SIGN[currency] ?? currency}`;
}
