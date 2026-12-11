import { createServerFn } from "@tanstack/react-start";
import { notFound } from "@tanstack/react-router";
import { z } from "zod";
import { SHOP_SLUG_RE } from "@/core/tenant/slug";

/**
 * Страница итогов розыгрыша на витрине (модуль giveaways). Только клиенты v2
 * и v4 с включённым модулем, иначе 404. У магазина на v4 — розыгрыш из схемы v4 (092). Имена победителей скрыты (core/giveaways/public).
 */
export const storeGiveawayFn = createServerFn({ method: "GET" })
  .validator((d: unknown) =>
    z.object({ slug: z.string().regex(SHOP_SLUG_RE), id: z.string().max(36) }).parse(d),
  )
  .handler(async ({ data }) => {
    const { resolveTenant, tenantContext } = await import("@/core/tenant/resolve.server");
    const { storefrontOpen } = await import("@/core/storefront/access");
    const t = await resolveTenant({ by: "slug", value: data.slug });
    if (!t || !storefrontOpen(t, "giveaway")) throw notFound();
    const { servedByV4 } = await import("@/core/tenant/directory");
    let g;
    if (servedByV4(t)) {
      const { v4DbOf } = await import("@/v4/core/db");
      const { v4StoreGiveaway } = await import("./giveaway-v4.server");
      g = await v4StoreGiveaway(v4DbOf(tenantContext(t)), t.id, data.id);
    } else {
      const { publicGiveaway } = await import("@/core/giveaways/public");
      g = await publicGiveaway(tenantContext(t), data.id);
    }
    if (!g) throw notFound();
    return g;
  });
