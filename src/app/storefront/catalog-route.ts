import { z } from "zod";
import { storeCatalogPageFn } from "@/app/storefront/catalog.functions";
import { storeShowcaseFn } from "@/app/storefront/showcase.functions";
import { STORE_PAGE } from "@/core/storefront/paging";
import { CATALOG_SORTS } from "@/core/storefront/sort";
import { storefrontT } from "@/app/i18n/storefront";
import { shareText } from "@/core/storefront/share";
import {
  breadcrumbJsonLd,
  canonicalLink,
  categoryCanonical,
  categoryIndexable,
  jsonLdScript,
  pagedCanonical,
  shopCanonical,
  storeJsonLd,
  storefrontCrumbs,
} from "@/core/storefront/seo";
import type { Locale } from "@/core/i18n/locale";

/**
 * Параметры, загрузчик и `<head>` каталога витрины — общий слой для
 * `/s/<магазин>` и `/s/<магазин>/c/<категория>`, отделённый от React-UI
 * (`catalog-view.tsx`), чтобы сборщик не тянул компоненты витрины в общий
 * манифест маршрутов лендинга.
 */
export const catalogSearch = z.object({
  q: z.string().optional(),
  category: z.string().optional(),
  lang: z.string().max(5).optional(),
  // Сортировка как в Mini App v1; «catalog» (порядок продавца) в адрес не пишется.
  sort: z.enum(CATALOG_SORTS).optional().catch(undefined),
  // Страница каталога: «Показать ещё» — настоящая ссылка, без JS открывает следующую.
  page: z.number().int().min(2).max(200).optional().catch(undefined),
  // Фильтры: «в наличии» и цена от–до (core/storefront/filters), в запросе к базе.
  stock: z.literal(1).optional().catch(undefined),
  // «Со скидкой»: только товары с идущей акцией.
  sale: z.literal(1).optional().catch(undefined),
  // «Наборы»: только наборы товаров (модуль bundles).
  sets: z.literal(1).optional().catch(undefined),
  min: z.number().min(0).max(1_000_000_000).optional().catch(undefined),
  max: z.number().min(0).max(1_000_000_000).optional().catch(undefined),
});
export type CatalogSearch = z.infer<typeof catalogSearch>;

// Язык тоже на сервере: фильтр до деления на страницы, чипы — по всему каталогу.
export const catalogDeps = (search: CatalogSearch) => ({
  q: search.q,
  category: search.category,
  sort: search.sort,
  lang: search.lang,
  page: search.page,
  stock: search.stock,
  sale: search.sale,
  sets: search.sets,
  min: search.min,
  max: search.max,
});

export const loadCatalog = async (slug: string, deps: ReturnType<typeof catalogDeps>) => {
  // Блоки главной (core/storefront/design) — только на «чистой» первой странице каталога.
  const plain =
    !deps.q &&
    !deps.category &&
    !deps.lang &&
    !deps.page &&
    !deps.stock &&
    !deps.sale &&
    !deps.sets &&
    deps.min === undefined &&
    deps.max === undefined;
  const [page, sections] = await Promise.all([
    storeCatalogPageFn({
      data: {
        slug,
        q: deps.q,
        category: deps.category,
        sort: deps.sort,
        lang: deps.lang,
        stock: deps.stock === 1 ? true : undefined,
        sale: deps.sale === 1 ? true : undefined,
        bundles: deps.sets === 1 ? true : undefined,
        min: deps.min,
        max: deps.max,
        offset: ((deps.page ?? 1) - 1) * STORE_PAGE,
      },
    }),
    plain ? storeShowcaseFn({ data: { slug } }) : Promise.resolve([]),
  ]);
  return { ...page, sections };
};

type ShopHead = {
  slug: string;
  name: string;
  tagline: string | null;
  locale: Locale;
  categories: Array<{ id: string; name: string; parent_id: string | null }>;
  share: { origin: string; canonical: string; cover: string | null };
};

/** Заголовки, canonical, разметка Store/крошек; пустая категория не попадает в поиск. */
export function catalogHead(
  matches: ReadonlyArray<{ routeId: string; loaderData?: unknown }>,
  search: CatalogSearch,
  itemCount: number | null,
) {
  const shop = matches.find((m) => (m.routeId as string) === "/s/$slug")?.loaderData as
    ShopHead | undefined;
  if (!shop) return {};
  // Поиск, сортировка и язык — та же страница: canonical без них; номер страницы — свой адрес.
  const page = search.page;
  const cat = search.category ? shop.categories.find((c) => c.id === search.category) : undefined;
  if (!cat)
    return {
      links: [canonicalLink(pagedCanonical(shopCanonical(shop.share.canonical, shop.slug), page))],
      scripts:
        !page || page <= 1
          ? [
              jsonLdScript(
                storeJsonLd({
                  name: shop.name,
                  slug: shop.slug,
                  origin: shop.share.canonical,
                  description: shop.tagline,
                  image: shop.share.cover,
                }),
              ),
            ]
          : undefined,
    };
  const title = `${cat.name} — ${shop.name}`;
  const description = shareText(
    [
      storefrontT(shop.locale)("meta.category", { category: cat.name, shop: shop.name }),
      shop.tagline,
    ]
      .filter(Boolean)
      .join(". "),
  );
  const url = pagedCanonical(categoryCanonical(shop.share.canonical, shop.slug, cat.id), page);
  return {
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:url", content: url },
      ...(categoryIndexable(itemCount) ? [] : [{ name: "robots", content: "noindex,follow" }]),
    ],
    links: [canonicalLink(url)],
    scripts: [
      jsonLdScript(
        breadcrumbJsonLd(
          storefrontCrumbs(
            { name: shop.name, slug: shop.slug, origin: shop.share.canonical },
            shop.categories,
            [cat.id],
          ),
        ),
      ),
    ],
  };
}
