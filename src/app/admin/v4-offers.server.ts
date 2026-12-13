import type { TenantContext } from "@/core/tenant/resolve.server";
import { v4DbOf, type V4Db } from "@/v4/core/db";
import { listLimitedOffers, type LimitedOffer } from "@/v4/core/limited-offers";
import { listProducts } from "@/v4/core/platform";
import { shopReady } from "@/v4/screens/actions";

/** Карточка «Акции» (132): акции магазина и товары, на которые их можно завести. */
export type V4OffersView =
  | { state: "no_shop" }
  | {
      state: "ready";
      offers: LimitedOffer[];
      products: { id: string; title: string; priceMinor: number | null }[];
    };

export async function loadV4LimitedOffers(
  ctx: Pick<TenantContext, "db" | "tenant">,
  db: V4Db = v4DbOf(ctx),
): Promise<V4OffersView> {
  if (!(await shopReady(db, ctx.tenant.id))) return { state: "no_shop" };
  const [offers, products] = await Promise.all([
    listLimitedOffers(db, ctx.tenant.id),
    listProducts(db, ctx.tenant.id),
  ]);
  return {
    state: "ready",
    offers,
    products: products
      .filter((p) => p.status === "active")
      .map((p) => ({ id: p.id, title: p.title, priceMinor: p.priceMinor })),
  };
}
