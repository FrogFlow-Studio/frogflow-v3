import { createServerFn } from "@tanstack/react-start";
import { notFound } from "@tanstack/react-router";
import { z } from "zod";
import { SHOP_SLUG_RE } from "@/core/tenant/slug";

/**
 * Умный поиск на витрине (core/search/smart.server): текстовый запрос сначала
 * идёт в модель. Тот же переключатель продавца, тариф, дневной предел запросов и
 * расходов в долларах, что и у бота; личный кулдаун — по сессии браузера, сверху
 * потолок на адрес. Выключено, квота, пустой баланс или сбой — «нет»/«занято»,
 * и страница оставляет поиск по словам. Клиент прежней платформы, архив и
 * витрина без каталога — «не найден».
 */
export const SMART_SEARCH_WEB_MAX = 12;

export const storeSmartSearchFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        slug: z.string().regex(SHOP_SLUG_RE),
        q: z.string().trim().min(2).max(80),
        session: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { resolveTenant, tenantContext } = await import("@/core/tenant/resolve.server");
    const { storefrontOpen } = await import("@/core/storefront/access");
    const { servedByV2 } = await import("@/core/tenant/directory");
    const t = await resolveTenant({ by: "slug", value: data.slug });
    if (!t || !servedByV2(t) || !storefrontOpen(t, "catalog")) throw notFound();
    const ctx = tenantContext(t);
    const none = { state: "none" as const, items: [] };
    const { consumeWebQuota } = await import("@/core/search/smart.server");
    const { smartSearchFirst } = await import("@/core/search/smart-first");
    const { clientIp } = await import("@/app/auth/login-guard.server");
    const found = await smartSearchFirst(ctx, data.q, () =>
      consumeWebQuota(ctx, data.session, clientIp()),
    );
    if (!found.ok) {
      if (found.reason === "off") return { state: "off" as const, items: [] };
      if (found.reason === "busy") return { state: "busy" as const, items: [] };
      return none;
    }
    const { storeProductsByIds } = await import("@/core/storefront/catalog");
    const items = await storeProductsByIds(ctx, found.ids.slice(0, SMART_SEARCH_WEB_MAX));
    if (!items.length) return none;
    return { state: "ok" as const, items };
  });
