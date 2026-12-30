import { NoPhoto } from "@/app/storefront/no-photo";
import { Link, useLoaderData, useNavigate } from "@tanstack/react-router";
import { usePhotoFrame } from "@/app/storefront/photo-frame";
import { imageSrcSet } from "@/core/catalog/image-url";
import { cardBadge } from "@/core/catalog/lead-time";
import { useState, type MouseEvent, type ReactNode } from "react";
import { storeCatalogPageFn } from "@/app/storefront/catalog.functions";
import { ShowcaseBlocks } from "@/app/storefront/showcase";
import type { StoreProduct } from "@/core/storefront/catalog";
import { STORE_PAGE } from "@/core/storefront/paging";
import { useCart } from "@/app/storefront/cart";
import { FavoriteButton } from "@/app/storefront/favorites";
import { RecentlyViewed } from "@/app/storefront/recent";
import { RecommendedShops } from "@/app/storefront/recommended-shops";
import { PartnerPromos } from "@/app/storefront/partner-promo";
import { useStorefrontLocale } from "@/app/storefront/locale";
import { OfferNote, OfferPrice } from "@/app/storefront/offer";
import {
  SmartMeaningResults,
  useSmartCatalogSearch,
  catalogSearchView,
} from "@/app/storefront/smart-search";
import { useCatalogReturn } from "@/app/storefront/list-nav";
import type { ListQuery } from "@/core/storefront/list-context";
import { formatRatingSummary } from "@/core/reviews/pure";
import { formatMoneyUi } from "@/core/money/money";
import { localeFlags } from "@/core/i18n/locale";
import { categoryChips } from "@/core/storefront/categories";
import { CATALOG_SORTS, parseCatalogSort } from "@/core/storefront/sort";
import { Breadcrumbs } from "@/app/storefront/breadcrumbs";
import type { CatalogSearch, loadCatalog } from "@/app/storefront/catalog-route";

/** Ссылка внутри каталога: категория — в пути (`/c/<id>`), остальное — в строке адреса. */
function CatalogLink({
  slug,
  search,
  children,
  ...rest
}: {
  slug: string;
  search?: Partial<CatalogSearch>;
  children: ReactNode;
  className?: string;
  rel?: string;
  "aria-disabled"?: boolean;
  onClick?: (e: MouseEvent) => void;
}) {
  const { category, ...others } = search ?? {};
  return category ? (
    <Link to="/s/$slug/c/$category" params={{ slug, category }} search={others} {...rest}>
      {children}
    </Link>
  ) : (
    <Link to="/s/$slug" params={{ slug }} search={others} {...rest}>
      {children}
    </Link>
  );
}

export function CatalogView({
  first,
  slug,
  s,
}: {
  first: Awaited<ReturnType<typeof loadCatalog>>;
  slug: string;
  s: CatalogSearch;
}) {
  const shop = useLoaderData({ from: "/s/$slug" });
  const { t } = useStorefrontLocale();
  const frame = usePhotoFrame();
  // Товар из результатов поиска знает запрос: на нём ссылка «← Результаты» (Т2).
  const fromSearch = s.q ? (s.category ? { q: s.q, cat: s.category } : { q: s.q }) : {};
  const navigate = useNavigate();
  const go = (search: CatalogSearch) => {
    const { category, ...others } = search;
    return category
      ? navigate({ to: "/s/$slug/c/$category", params: { slug, category }, search: others })
      : navigate({ to: "/s/$slug", params: { slug }, search: others });
  };
  const [q, setQ] = useState(s.q ?? "");
  const cart = useCart();
  const [added, setAdded] = useState<string | null>(null);
  // На телефоне фильтры — выезжающая снизу панель; на компьютере — строка над каталогом.
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Догруженные «Показать ещё» страницы — для текущих поиска, категории и
  // сортировки; сменились они — начинаем с первой страницы из загрузчика.
  const pageKey = JSON.stringify([
    slug,
    s.q,
    s.category,
    s.sort,
    s.lang,
    s.page,
    s.stock,
    s.sale,
    s.sets,
    s.min,
    s.max,
  ]);
  const firstPage = s.page ?? 1;
  const [more, setMore] = useState<{
    key: string;
    items: StoreProduct[];
    hasMore: boolean;
  } | null>(null);
  const extra = more?.key === pageKey ? more : null;
  const catalog = extra ? [...first.items, ...extra.items] : first.items;
  const hasMore = extra ? extra.hasMore : first.hasMore;
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const query: ListQuery = {
    slug,
    q: s.q,
    category: s.category,
    sort: s.sort,
    lang: s.lang,
    stock: s.stock === 1 ? true : undefined,
    sale: s.sale === 1 ? true : undefined,
    bundles: s.sets === 1 ? true : undefined,
    min: s.min,
    max: s.max,
  };
  // «Назад» из товара: догруженное и место в списке восстанавливаются (list-nav).
  const back = useCatalogReturn({
    pageKey,
    query,
    firstOffset: (firstPage - 1) * STORE_PAGE,
    firstIds: first.items.map((p) => p.id),
    ids: catalog.map((p) => p.id),
    extra: extra?.items ?? [],
    hasMore,
    restore: (items, more) => setMore({ key: pageKey, items, hasMore: more }),
  });
  const loadMore = async () => {
    setLoadingMore(true);
    setMoreFailed(false);
    try {
      const next = await storeCatalogPageFn({
        data: { ...query, offset: (firstPage - 1) * STORE_PAGE + catalog.length },
      });
      const seen = new Set(catalog.map((p) => p.id));
      setMore({
        key: pageKey,
        items: [...(extra?.items ?? []), ...next.items.filter((p) => !seen.has(p.id))],
        hasMore: next.hasMore,
      });
    } catch {
      setMoreFailed(true);
    } finally {
      setLoadingMore(false);
    }
  };
  // Ссылка «Показать ещё» ведёт на следующую ещё не показанную страницу.
  const nextPage = firstPage + Math.ceil(catalog.length / STORE_PAGE);
  // Корень выбранной ветки подсвечивается в верхнем ряду; второй ряд —
  // подкатегории выбранной (у листа — его соседи), товары подкатегорий
  // сервер уже включил в родительскую.
  const {
    roots: categories,
    current,
    path,
    active,
    subParent,
    subs,
  } = categoryChips(shop.categories, s.category, shop.catalogLayout);
  const langs = shop.langFilter ? first.languages : [];
  const lang = s.lang && langs.includes(s.lang as never) ? s.lang : null;
  const filtered =
    s.stock === 1 || s.sale === 1 || s.sets === 1 || s.min !== undefined || s.max !== undefined;
  // Чистый текстовый запрос: тот же шаг, что раньше звал умный поиск только на пустой выдаче.
  const pureText =
    Boolean(s.q && s.q.trim().length >= 2) &&
    !filtered &&
    !s.category &&
    !s.lang &&
    firstPage === 1;
  const smart = useSmartCatalogSearch(slug, pureText && s.q ? s.q.trim() : "");
  const view = catalogSearchView(catalog, smart);
  const products = catalog;
  const sort = parseCatalogSort(s.sort);
  const digitalOnly = products.length > 0 && products.every((p) => p.kind === "digital");

  const home = !current && !s.q && !filtered && firstPage === 1;
  // Главный заголовок главной витрины — имя магазина (поиск и превью видят его, а не «Каталог»):
  // с обложкой это надпись на обложке, без неё — заголовок над товарами.
  const cover = home && shop.design.cover ? shop.share.cover : null;
  const coverShown = cover !== null && cover !== undefined && cover !== "";
  const ListHeading = coverShown ? "h2" : "h1";
  return (
    <>
      {coverShown && (
        <div className="relative mb-6 overflow-hidden rounded-xl" data-testid="shop-cover">
          <img
            src={cover}
            srcSet={imageSrcSet(cover)}
            sizes="(min-width: 1152px) 1152px, 100vw"
            width={1152}
            height={384}
            fetchPriority="high"
            decoding="async"
            alt=""
            className="aspect-[3/1] w-full object-cover"
          />
          <div className="absolute inset-0 flex items-end bg-gradient-to-t from-black/60 to-transparent p-4">
            <div className="text-white">
              <h1 className="text-xl font-semibold">{shop.name}</h1>
              {shop.tagline && <div className="text-sm opacity-90">{shop.tagline}</div>}
            </div>
          </div>
        </div>
      )}
      {home && <ShowcaseBlocks slug={slug} sections={first.sections} />}
      {current && (
        <div className="mb-3">
          <Breadcrumbs slug={slug} shop={shop} categoryIds={[current.id]} t={t} />
        </div>
      )}
      <div className="mb-5 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <ListHeading className="text-2xl font-semibold">
            {current ? current.name : home && !coverShown ? shop.name : t("catalog.title")}
          </ListHeading>
          <p className="mt-1 text-sm text-muted">
            {s.q
              ? t("catalog.searchFor", { q: s.q })
              : digitalOnly
                ? t("catalog.digitalIntro")
                : t("catalog.intro")}
          </p>
          {shop.quiz && !current && (
            <Link to="/s/$slug/quiz" params={{ slug }} className="btn-secondary mt-3 inline-flex">
              {t("quiz.link")}
            </Link>
          )}
        </div>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void go({ ...s, q: q || undefined, page: undefined });
          }}
        >
          <input
            className="input md:w-64"
            placeholder={t("catalog.searchPlaceholder")}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <button className="btn-secondary shrink-0">{t("catalog.search")}</button>
        </form>
      </div>

      {categories.length > 0 && (
        <div className="mb-6 flex gap-2 overflow-x-auto pb-1">
          <CatalogLink
            slug={slug}
            search={{
              q: s.q,
              lang: s.lang,
              sort: s.sort,
              stock: s.stock,
              sale: s.sale,
              sets: s.sets,
              min: s.min,
              max: s.max,
            }}
            className={`badge shrink-0 px-3 py-1.5 ${!s.category ? "border-accent bg-accent/10 font-semibold" : ""}`}
          >
            {t("catalog.all")}
          </CatalogLink>
          {categories.map((c) => (
            <CatalogLink
              key={c.id}
              slug={slug}
              search={{
                q: s.q,
                category: c.id,
                lang: s.lang,
                sort: s.sort,
                stock: s.stock,
                sale: s.sale,
                sets: s.sets,
                min: s.min,
                max: s.max,
              }}
              className={`badge shrink-0 px-3 py-1.5 ${active === c.id ? "border-accent bg-accent/10 font-semibold" : ""}`}
            >
              {c.name}
            </CatalogLink>
          ))}
        </div>
      )}

      {subs.length > 0 && subParent && (
        <div className="-mt-3 mb-6 flex gap-2 overflow-x-auto pb-1 text-sm">
          <CatalogLink
            slug={slug}
            search={{
              q: s.q,
              category: subParent,
              lang: s.lang,
              sort: s.sort,
              stock: s.stock,
              sale: s.sale,
              sets: s.sets,
              min: s.min,
              max: s.max,
            }}
            className={`badge shrink-0 px-3 py-1 ${s.category === subParent ? "border-accent bg-accent/10 font-semibold" : ""}`}
          >
            {t("catalog.all")}
          </CatalogLink>
          {subs.map((c) => (
            <CatalogLink
              key={c.id}
              slug={slug}
              search={{
                q: s.q,
                category: c.id,
                lang: s.lang,
                sort: s.sort,
                stock: s.stock,
                sale: s.sale,
                sets: s.sets,
                min: s.min,
                max: s.max,
              }}
              className={`badge shrink-0 px-3 py-1 ${path.includes(c.id) ? "border-accent bg-accent/10 font-semibold" : ""}`}
            >
              {c.name}
            </CatalogLink>
          ))}
        </div>
      )}

      {langs.length > 0 && (
        <div className="-mt-3 mb-6 flex gap-2 overflow-x-auto pb-1 text-sm">
          <CatalogLink
            slug={slug}
            search={{ ...s, lang: undefined, page: undefined }}
            className={`badge shrink-0 px-3 py-1 ${!lang ? "border-accent bg-accent/10 font-semibold" : ""}`}
          >
            {t("catalog.allLanguages")}
          </CatalogLink>
          {langs.map((l) => (
            <CatalogLink
              key={l}
              slug={slug}
              search={{ ...s, lang: l, page: undefined }}
              className={`badge shrink-0 px-3 py-1 ${lang === l ? "border-accent bg-accent/10 font-semibold" : ""}`}
            >
              {localeFlags[l]} {l === "kk" ? "KZ" : l.toUpperCase()}
            </CatalogLink>
          ))}
        </div>
      )}

      <div className="mb-4 flex items-center gap-3 md:hidden">
        <button
          type="button"
          className="btn-secondary"
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen(true)}
        >
          ⚙️ {t("catalog.filters")}
          {filtered ? " •" : ""}
        </button>
        {filtered && (
          <CatalogLink
            slug={slug}
            search={{
              ...s,
              stock: undefined,
              sale: undefined,
              sets: undefined,
              min: undefined,
              max: undefined,
              page: undefined,
            }}
            className="text-sm text-accent hover:underline"
          >
            {t("catalog.filter.reset")}
          </CatalogLink>
        )}
      </div>
      {filtersOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 md:hidden"
          aria-hidden
          onClick={() => setFiltersOpen(false)}
        />
      )}
      <form
        className={`${
          filtersOpen
            ? "fixed inset-x-0 bottom-0 z-40 flex flex-col gap-3 rounded-t-2xl border-t border-line bg-surface p-4 pb-8 shadow-xl"
            : "hidden"
        } text-sm md:static md:z-auto md:-mt-3 md:mb-6 md:flex md:flex-row md:flex-wrap md:items-center md:gap-2 md:rounded-none md:border-0 md:bg-transparent md:p-0 md:shadow-none`}
        onSubmit={(e) => {
          e.preventDefault();
          setFiltersOpen(false);
          const f = new FormData(e.currentTarget);
          const num = (name: string) => {
            const v = String(f.get(name) ?? "")
              .trim()
              .replace(",", ".");
            return v !== "" && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : undefined;
          };
          void go({
            ...s,
            stock: f.get("stock") === "on" ? 1 : undefined,
            sale: f.get("sale") === "on" ? 1 : undefined,
            sets: f.get("sets") === "on" ? 1 : undefined,
            min: num("min"),
            max: num("max"),
            page: undefined,
          });
        }}
      >
        {shop.stockFilter && (
          <label className="flex items-center gap-1.5">
            <input type="checkbox" name="stock" defaultChecked={s.stock === 1} />
            {t("catalog.filter.stock")}
          </label>
        )}
        {(shop.saleFilter || s.sale === 1) && (
          <label className="flex items-center gap-1.5">
            <input type="checkbox" name="sale" defaultChecked={s.sale === 1} />
            {t("catalog.filter.sale")}
          </label>
        )}
        {(shop.bundleFilter || s.sets === 1) && (
          <label className="flex items-center gap-1.5">
            <input type="checkbox" name="sets" defaultChecked={s.sets === 1} />
            {t("catalog.filter.bundles")}
          </label>
        )}
        <label className="flex items-center gap-1.5">
          {t("catalog.filter.priceFrom")}
          <input
            className="input w-24 py-1"
            name="min"
            inputMode="decimal"
            defaultValue={s.min ?? ""}
          />
        </label>
        <label className="flex items-center gap-1.5">
          {t("catalog.filter.priceTo")}
          <input
            className="input w-24 py-1"
            name="max"
            inputMode="decimal"
            defaultValue={s.max ?? ""}
          />
        </label>
        <button className="btn-secondary shrink-0 px-3 py-1">{t("catalog.filter.apply")}</button>
        <button
          type="button"
          className="btn-secondary shrink-0 px-3 py-1 md:hidden"
          onClick={() => setFiltersOpen(false)}
        >
          {t("catalog.filters.close")}
        </button>
        {filtered && (
          <CatalogLink
            slug={slug}
            search={{
              ...s,
              stock: undefined,
              sale: undefined,
              sets: undefined,
              min: undefined,
              max: undefined,
              page: undefined,
            }}
            className="text-accent hover:underline"
          >
            {t("catalog.filter.reset")}
          </CatalogLink>
        )}
      </form>

      {catalog.length > 1 && (
        <div className="-mt-3 mb-6 flex gap-2 overflow-x-auto pb-1 text-sm">
          {CATALOG_SORTS.map((k) => (
            <CatalogLink
              key={k}
              slug={slug}
              search={{ ...s, sort: k === "catalog" ? undefined : k, page: undefined }}
              aria-current={sort === k ? "page" : undefined}
              className={`badge shrink-0 px-3 py-1 ${sort === k ? "border-accent bg-accent/10 font-semibold" : ""}`}
            >
              {t(`catalog.sort.${k}`)}
            </CatalogLink>
          ))}
        </div>
      )}

      {view.fromModel && catalog.length > 0 && s.q ? (
        <SmartMeaningResults slug={slug} q={s.q} items={view.items} heading="picked" />
      ) : products.length === 0 ? (
        <>
          <div className="rounded-lg border border-dashed border-line px-4 py-16 text-center">
            <div className="text-3xl">🛍</div>
            <p className="mt-3 font-medium">
              {s.q || filtered ? t("catalog.nothingFound") : t("catalog.filling")}
            </p>
            <p className="mt-1 text-sm text-muted">
              {s.q || filtered ? t("catalog.tryAnother") : t("catalog.comeLater")}
            </p>
            {s.q && (
              <CatalogLink slug={slug} className="btn-secondary mt-4">
                {t("catalog.allProducts")}
              </CatalogLink>
            )}
          </div>
          {view.fromModel && s.q ? (
            <SmartMeaningResults slug={slug} q={s.q} items={view.items} heading="found" />
          ) : pureText && (smart.state === "loading" || smart.state === "busy") ? (
            <p className="mt-4 text-center text-sm text-muted">
              {smart.state === "loading" ? t("catalog.smartSearching") : t("catalog.smartBusy")}
            </p>
          ) : null}
        </>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {products.map((p, i) => (
            <article
              key={p.id}
              data-product-card={p.id}
              className={`card group relative flex flex-col overflow-hidden transition-shadow hover:shadow-md${back.flash === p.id ? " ring-2 ring-accent" : ""}`}
              // Открыли товар из сетки — запоминаем список, чтобы листать и вернуться на место.
              onClickCapture={(e) => {
                if ((e.target as HTMLElement).closest("a")) back.remember(p.id);
              }}
            >
              <Link
                to="/s/$slug/p/$id"
                params={{ slug, id: p.id }}
                search={fromSearch}
                className="relative block"
              >
                {p.images[0] ? (
                  <img
                    src={p.images[0]}
                    srcSet={imageSrcSet(p.images[0])}
                    sizes="(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw"
                    alt={p.name}
                    width={640}
                    height={frame.shape === "portrait" ? 800 : 640}
                    className={`${frame.img} transition-transform group-hover:scale-[1.02]`}
                    // Первый ряд грузится сразу (это первая отрисовка), остальное — по мере прокрутки.
                    loading={i < 4 ? "eager" : "lazy"}
                    fetchPriority={i === 0 ? "high" : undefined}
                    decoding="async"
                  />
                ) : (
                  <NoPhoto name={p.name} className={frame.box} />
                )}
                <span className="absolute top-2 left-2 rounded-md bg-surface/90 px-2 py-0.5 text-[11px] font-medium backdrop-blur">
                  {(() => {
                    const b = cardBadge(p);
                    return b.key === "catalog.madeToOrder" ? t(b.key, { n: b.n }) : t(b.key);
                  })()}
                </span>
                {p.bundle && (
                  <span className="absolute bottom-2 left-2 rounded-md bg-accent px-2 py-0.5 text-[11px] font-medium text-white">
                    {t("catalog.bundle")}
                  </span>
                )}
                {!p.inStock && (
                  <span className="absolute right-2 bottom-2 rounded-md bg-fg/80 px-2 py-0.5 text-[11px] font-medium text-bg">
                    {p.preorder ? t("catalog.preorder") : t("catalog.outOfStock")}
                  </span>
                )}
              </Link>
              <FavoriteButton
                id={p.id}
                addLabel={t("fav.add")}
                removeLabel={t("fav.remove")}
                className="absolute top-2 right-2"
              />
              <div className="flex flex-1 flex-col p-3">
                <Link
                  to="/s/$slug/p/$id"
                  params={{ slug, id: p.id }}
                  search={fromSearch}
                  className="line-clamp-2 text-sm font-medium hover:underline"
                >
                  {p.name}
                </Link>
                {p.bundle && (
                  <div className="mt-1 text-xs text-muted">
                    {p.bundle.available
                      ? p.bundle.saving !== null
                        ? t("bundle.saving", {
                            saving: formatMoneyUi(p.bundle.saving, p.currency),
                            separate: formatMoneyUi(p.bundle.separateTotal ?? 0, p.currency),
                          })
                        : t("bundle.partsCount", { n: p.bundle.parts.length })
                      : t("bundle.unavailable")}
                  </div>
                )}
                {p.rating && (
                  <div className="mt-1 text-xs text-muted">
                    {formatRatingSummary(p.rating.avg, p.rating.count)}
                  </div>
                )}
                <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3">
                  <span className="text-sm font-semibold whitespace-nowrap">
                    <OfferPrice
                      price={p.price}
                      oldPrice={p.offer?.oldPrice ?? null}
                      currency={p.currency}
                      offer={p.offer}
                      label={(price) => (p.priceFrom ? t("catalog.priceFrom", { price }) : price)}
                    />
                    {p.offer && (
                      <OfferNote
                        offer={p.offer}
                        className="block text-[11px] font-normal text-muted"
                      />
                    )}
                  </span>
                  {!p.inStock && !p.preorder ? null : p.variants.length > 0 ? (
                    <Link
                      to="/s/$slug/p/$id"
                      params={{ slug, id: p.id }}
                      className="btn-secondary px-2.5 py-1 text-xs"
                    >
                      {t("catalog.choose")}
                    </Link>
                  ) : (
                    <button
                      className="btn-primary px-2.5 py-1 text-xs whitespace-nowrap"
                      onClick={() => {
                        const r = cart.add({
                          productId: p.id,
                          variantId: null,
                          name: p.name,
                          price: p.price,
                          currency: p.currency,
                          image: p.images[0] ?? null,
                          kind: p.kind,
                        });
                        setAdded(r === "ok" ? p.id : "mixed");
                        setTimeout(() => setAdded(null), 1500);
                      }}
                    >
                      {added === p.id ? t("catalog.added") : t("catalog.addToCart")}
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
      {!view.fromModel && (hasMore || firstPage > 1) && (
        <div className="mt-6 flex flex-col items-center gap-3">
          {hasMore && (
            <CatalogLink
              slug={slug}
              search={{ ...s, page: nextPage }}
              className={`btn-secondary ${loadingMore ? "pointer-events-none opacity-60" : ""}`}
              aria-disabled={loadingMore}
              onClick={(e) => {
                // С JS — догружаем на месте; без JS ссылка откроет следующую страницу.
                e.preventDefault();
                if (!loadingMore) void loadMore();
              }}
            >
              {t("catalog.loadMore")}
            </CatalogLink>
          )}
          {moreFailed && (
            <p role="alert" className="text-sm text-danger">
              {t("catalog.loadMoreFailed")}
            </p>
          )}
          {firstPage > 1 && (
            <CatalogLink
              slug={slug}
              search={{ ...s, page: undefined }}
              className="text-sm text-muted hover:text-fg"
            >
              {t("catalog.firstPage")}
            </CatalogLink>
          )}
        </div>
      )}
      <PartnerPromos slug={slug} />
      {home && <RecommendedShops slug={slug} />}
      <RecentlyViewed slug={slug} />
      {added === "mixed" && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 rounded-md bg-fg px-4 py-2 text-sm text-bg shadow">
          {t("catalog.mixed")}
        </div>
      )}
    </>
  );
}
