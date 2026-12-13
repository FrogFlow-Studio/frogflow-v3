import { NICHE_TEMPLATES, EXAMPLE_PREFIX, templateLang } from "@/core/templates/niches";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { v4DbOf, type V4Db, type V4Result } from "@/v4/core/db";
import { addStarter, publishProduct, type StarterItem } from "@/v4/core/starter";

/**
 * Примеры ниши в пустой магазин v4 (137, этап 10.7): те же тексты, что у v3
 * (core/templates/niches), на языке магазина. Категорий в v4 нет, пример
 * курса с уроками не кладётся. Цена шаблона — целые деньги валюты магазина.
 */
export function starterItems(
  tenant: Pick<TenantContext["tenant"], "vertical" | "settings">,
): StarterItem[] {
  const tpl = NICHE_TEMPLATES[tenant.vertical];
  const lang = templateLang(tenant.settings.default_locale);
  return tpl.products.map((p) => ({
    title: `${EXAMPLE_PREFIX[lang]}${p.name[lang]}`,
    description: p.description[lang],
    priceMinor: Math.round(p.price * 100),
    physical: p.kind === "physical",
  }));
}

export function applyV4Starter(
  ctx: Pick<TenantContext, "db" | "tenant">,
  db: V4Db = v4DbOf(ctx),
): Promise<V4Result<number>> {
  return addStarter(db, ctx.tenant.id, starterItems(ctx.tenant));
}

export function publishV4Product(
  ctx: Pick<TenantContext, "db" | "tenant">,
  productId: string,
  db: V4Db = v4DbOf(ctx),
): Promise<V4Result<boolean>> {
  return publishProduct(db, ctx.tenant.id, productId);
}
