import { attempt, type V4Db, type V4Result } from "./db";

/**
 * Примеры ниши для пустого магазина v4 (137, этап 10.7). В v4 нет скрытого
 * товара: примеры ложатся архивными (покупатель их не видит), продавец
 * правит и включает «Показать покупателям». Набор — один вызов базы и только
 * в магазин без товаров.
 */
export type StarterItem = {
  title: string;
  description: string;
  priceMinor: number;
  physical: boolean;
};

export function addStarter(
  db: V4Db,
  botId: string,
  items: readonly StarterItem[],
): Promise<V4Result<number>> {
  return attempt(async () => {
    const rows = await db.call("add_starter", {
      p_bot_id: botId,
      p_items: items.map((i) => ({
        title: i.title,
        description: i.description,
        price_minor: i.priceMinor,
        physical: i.physical,
      })),
    });
    return Number(rows[0]?.add_starter ?? 0);
  });
}

/** Архивный товар снова в продаже. false — уже в продаже или не найден. */
export function publishProduct(
  db: V4Db,
  botId: string,
  productId: string,
): Promise<V4Result<boolean>> {
  return attempt(async () => {
    const rows = await db.call("publish_product", { p_bot_id: botId, p_product_id: productId });
    return rows[0]?.publish_product === true;
  });
}
