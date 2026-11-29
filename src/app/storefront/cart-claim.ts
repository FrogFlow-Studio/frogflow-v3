/** Новый ключ на каждую попытку корзины. Магазин помнит ключ навсегда. */
export function cartClaimId(): string {
  const tail = Math.random().toString(36).slice(2, 12);
  return `cart-${tail}`;
}
