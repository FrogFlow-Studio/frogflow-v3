import { botFor } from "@/core/builder/test-chat.server";
import { leftOf, soldUnits, stockOf } from "@/core/builder/engine/blocks/stock";
import { validateInitData } from "@/core/storefront/init-data";
import { servedByV2 } from "@/core/tenant/directory";
import type { TenantContext } from "@/core/tenant/resolve.server";

/**
 * Витрина «Своего бота» в приложении внутри чата. Гость видит товары таблицы, которую называет
 * шаг shop.cart (storefront), на котором сейчас стоит его разговор, и только поля товара:
 * название, цену, описание, фото. Корзину оформляет бот в чате по ценам из таблицы.
 */
export interface StoreProduct {
  id: string;
  name: string;
  price: number;
  description: string;
  photo: string | null;
}

export type StoreLayout =
  | { ok: false; reason: "off" | "auth" | "expired" | "unknown" }
  | { ok: true; currency: string; products: StoreProduct[] };

const CURRENCIES = new Set(["KZT", "KGS", "UZS", "RUB", "USD"]);

export async function storeLayout(ctx: TenantContext, initData: string): Promise<StoreLayout> {
  if (!servedByV2(ctx.tenant) || !ctx.tenant.settings.builder_on)
    return { ok: false, reason: "off" };
  const v = validateInitData(initData, ctx.secrets.telegramToken());
  if (!v.ok) return { ok: false, reason: v.reason === "expired" ? "expired" : "auth" };
  const bot = await botFor(ctx, String(v.user.id));
  if (!bot) return { ok: false, reason: "off" };
  const { spec, store } = bot;
  const conv = await store.getConversation(String(v.user.id));
  if (!conv?.waiting) return { ok: false, reason: "unknown" };
  const step = spec.steps[conv.waiting];
  if (step?.type !== "block" || step.block !== "shop.cart" || step.params?.storefront !== true)
    return { ok: false, reason: "unknown" };
  const table = typeof step.params.table === "string" ? step.params.table : "products";
  const currency =
    typeof step.params.currency === "string" && CURRENCIES.has(step.params.currency)
      ? step.params.currency
      : "KZT";
  const stock = typeof step.params.stock === "string" ? step.params.stock : null;
  const sold = stock ? await soldUnits(store, table) : null;
  const products: StoreProduct[] = [];
  // Постранично до конца таблицы: витрина без молчаливой обрезки.
  for (let offset = 0; ; offset += 200) {
    const page = await store.listRecords(table, { offset, limit: 200 });
    for (const { id, row } of page) {
      const price = row.price;
      if (typeof price !== "number" || !Number.isFinite(price) || price < 0 || !row.name) continue;
      const total = stockOf(row, stock);
      if (total !== null && !leftOf(total, sold?.get(id))) continue;
      products.push({
        id,
        name: String(row.name),
        price,
        description: typeof row.description === "string" ? row.description : "",
        photo: typeof row.photo === "string" && /^https:\/\//.test(row.photo) ? row.photo : null,
      });
    }
    if (page.length < 200) break;
  }
  return { ok: true, currency, products };
}
