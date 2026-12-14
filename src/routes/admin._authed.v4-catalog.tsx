import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { v4StockForecastFn } from "@/app/admin/v4-forecast.functions";
import { v4ExtendFn, v4StudentFn } from "@/app/admin/v4-school.functions";
import { v4ApplyStarterFn, v4PublishProductFn } from "@/app/admin/v4-starter.functions";
import { v4TodayFn } from "@/app/admin/v4-today.functions";
import { V4ProductDesk } from "@/app/admin/v4-product-desk";
import { ImportCard } from "@/app/admin/product-list/import-card";
import { SheetCard } from "@/app/admin/product-list/sheet-card";
import {
  v4CatalogSheetFn,
  v4DisconnectCatalogSheetFn,
  v4ImportCatalogFn,
  v4PreviewCatalogSheetFn,
  v4SaveCatalogSheetFn,
} from "@/app/admin/v4-import.functions";
import { adminT } from "@/app/i18n/admin";
import { V4CategoriesCard } from "@/app/admin/v4-categories-card";
import { QuizCard } from "@/app/admin/v4-quiz-card";
import { v4ProductQuizFn } from "@/app/admin/v4-quiz.functions";
import { Card, Empty, ErrorBox, PageTitle, useAction } from "@/app/ui";
import { canEdit } from "@/core/auth/roles";
import { panelT } from "@/v4/screens/panel-texts";
import { catalogShelf } from "@/v4/screens/seller-day";
import { stockLine, warehouseLine } from "@/v4/screens/school-stock";
import type { SellerLang } from "@/v4/screens/screens";
import { FORECAST_WARN_DAYS, forecastLine, type StockForecast } from "@/v4/seller/stock-forecast";

type CatalogTab = "goods" | "courses" | "stock" | "quiz";

/**
 * «Каталог (v4)»: вкладки «Товары», «Курсы», «Склад». Курсы — только при
 * включённом модуле. Потоки, уроки, склад и прогноз — те же функции, что уже
 * пишут 066, 067, 069 и 072. Второй движок не заводим.
 */
export const Route = createFileRoute("/admin/_authed/v4-catalog")({
  validateSearch: (s: Record<string, unknown>): { tab?: CatalogTab } =>
    s.tab === "goods" || s.tab === "courses" || s.tab === "stock" || s.tab === "quiz"
      ? { tab: s.tab }
      : {},
  loader: async ({ context }) => {
    const [view, forecast, quiz] = await Promise.all([
      v4TodayFn({ data: { lang: context.shop.locale } }),
      v4StockForecastFn(),
      context.shop.modules.quiz ? v4ProductQuizFn() : Promise.resolve(null),
    ]);
    return { ...view, forecast, quiz };
  },
  component: V4CatalogPage,
});

function V4CatalogPage() {
  const view = Route.useLoaderData();
  const tab = Route.useSearch().tab ?? "goods";
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const lang: SellerLang =
    shop.locale === "kk" || shop.locale === "en" || shop.locale === "uz" ? shop.locale : "ru";
  const coursesOn = shop.modules.courses === true;
  const quizOn = shop.modules.quiz === true;
  const shown: CatalogTab =
    (tab === "courses" && !coursesOn) || (tab === "quiz" && !quizOn) ? "goods" : tab;
  const currency =
    view.state === "ready" ? (view.orders[0]?.currency ?? view.sales[0]?.currency ?? "KZT") : "KZT";
  return (
    <>
      <PageTitle title={t("catalogTitle")} subtitle={t("catalogSubtitle")} />
      <div className="mb-4 flex flex-wrap gap-2">
        <Tab to="goods" current={shown} label={t("tabGoods")} />
        {coursesOn ? <Tab to="courses" current={shown} label={t("tabCourses")} /> : null}
        <Tab to="stock" current={shown} label={t("tabStock")} />
        {quizOn ? <Tab to="quiz" current={shown} label={t("tabQuiz")} /> : null}
      </div>
      {view.state === "not_connected" ? (
        <Empty>{t("notConnected")}</Empty>
      ) : view.state === "no_shop" ? (
        <Empty>{t("noShop")}</Empty>
      ) : shown === "quiz" && view.quiz ? (
        <QuizCard initial={view.quiz} lang={lang} editable={canEdit(shop.role)} />
      ) : shown === "courses" ? (
        <>
          <Card title={t("tabCourses")}>
            {view.lessons.length === 0 ? (
              <Empty>{t("coursesEmpty")}</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {view.lessons.map((l) => (
                  <li key={l.id}>
                    {l.position}. {l.title}
                    {l.openDay != null ? ` · ${l.openDay}` : ""}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <StudentCard lang={lang} />
          {canEdit(shop.role) ? (
            <V4ProductDesk
              products={view.products}
              lessons={view.lessons}
              lang={lang}
              part="courses"
            />
          ) : null}
        </>
      ) : shown === "stock" ? (
        <>
          {view.forecast ? <ForecastCard forecast={view.forecast} lang={lang} /> : null}
          <Card title={t("tabStock")}>
            <p className="mb-2 text-sm text-muted">
              {warehouseLine(
                [{ reason: "receipt" }, { reason: "writeoff" }, { reason: "stocktake" }],
                lang,
              )}
            </p>
            {view.products.length === 0 ? (
              <Empty>{t("stockEmpty")}</Empty>
            ) : (
              <ul className="space-y-1 text-sm">
                {view.products.map((p) => (
                  <li key={p.id}>
                    {p.title}
                    {p.trackStock ? ` · ${stockLine(p.onHand, shop.locale)}` : ""}
                  </li>
                ))}
              </ul>
            )}
            {canEdit(shop.role) ? (
              <V4ProductDesk
                products={view.products}
                lessons={view.lessons}
                lang={lang}
                part="stock"
              />
            ) : null}
          </Card>
        </>
      ) : (
        <Card title={t("deskCatalog")}>
          {view.products.length === 0 ? (
            <>
              <Empty>{t("catalogEmpty")}</Empty>
              {canEdit(shop.role) ? <StarterCard /> : null}
            </>
          ) : (
            <ul className="space-y-1 text-sm">
              {view.products.map((p) => (
                <li key={p.id} className="whitespace-pre-line">
                  {catalogShelf({
                    title: p.title,
                    priceMinor: p.priceMinor,
                    currency,
                    lang: shop.locale,
                    photo: view.photos[p.id] === true,
                    productId: p.id,
                    ...(view.shopUrl ? { shopBase: view.shopUrl } : {}),
                  })}
                  {p.status === "archived" ? (
                    <HiddenMark productId={p.id} editable={canEdit(shop.role)} />
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {canEdit(shop.role) ? (
            <V4ProductDesk
              products={view.products}
              lessons={view.lessons}
              lang={lang}
              part="goods"
              upsell={shop.modules.upsell === true}
              bundles={shop.modules.bundles === true}
              renewals={shop.modules.subscriptions === true}
              gifts={shop.modules.gift_certificates === true}
            />
          ) : null}
        </Card>
      )}
      {shown === "goods" && view.state === "ready" ? (
        <V4CategoriesCard lang={lang} editable={canEdit(shop.role)} />
      ) : null}
      {shown === "goods" && view.state === "ready" && canEdit(shop.role) ? (
        <CatalogFiles locale={shop.locale} />
      ) : null}
    </>
  );
}

const V4_SHEET_API = {
  load: v4CatalogSheetFn,
  preview: v4PreviewCatalogSheetFn,
  save: v4SaveCatalogSheetFn,
  disconnect: v4DisconnectCatalogSheetFn,
};

/** Каталог файлом и из Google Таблицы (152): те же карточки, что у v3, запись в v4. */
function CatalogFiles({ locale }: { locale: Parameters<typeof adminT>[0] }) {
  const router = useRouter();
  const t = adminT(locale);
  return (
    <div className="mt-4 space-y-4">
      <SheetCard t={t} locale={locale} onDone={() => router.invalidate()} api={V4_SHEET_API} />
      <ImportCard
        t={t}
        onDone={() => router.invalidate()}
        run={v4ImportCatalogFn}
        downloadHref="/api/admin/v4-export/products"
        intro={t("products.import.introV4")}
      />
    </div>
  );
}

function Tab({ to, current, label }: { to: CatalogTab; current: CatalogTab; label: string }) {
  return (
    <Link
      to="/admin/v4-catalog"
      search={{ tab: to }}
      className={current === to ? "btn-primary" : "btn-secondary"}
    >
      {label}
    </Link>
  );
}

function StudentCard({ lang }: { lang: SellerLang }) {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const [buyerId, setBuyerId] = useState("");
  const [accessId, setAccessId] = useState("");
  const [until, setUntil] = useState("");
  const [text, setText] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const show = useAction(async () => {
    const r = await v4StudentFn({ data: { buyerId, lang } });
    setText(r.state === "ready" ? r.text : t("noShop"));
  });
  const extend = useAction(async () => {
    if (!until) return;
    const r = await v4ExtendFn({
      data: { accessId, endsAt: new Date(`${until}T12:00:00`).toISOString() },
    });
    setNote(r.ok ? t("saved") : r.code);
  });
  return (
    <div className="my-4">
      <Card title={t("studentLookup")}>
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void show.run().catch(() => {});
          }}
        >
          <input
            className="input"
            value={buyerId}
            placeholder={t("studentId")}
            aria-label={t("studentId")}
            onChange={(e) => setBuyerId(e.target.value)}
          />
          <button type="submit" className="btn-secondary" disabled={show.busy}>
            {t("studentShow")}
          </button>
        </form>
        {text ? <p className="mt-2 whitespace-pre-line text-sm">{text}</p> : null}
        <ErrorBox error={show.error} />
        {canEdit(shop.role) ? (
          <form
            className="mt-3 flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void extend.run().catch(() => {});
            }}
          >
            <input
              className="input"
              value={accessId}
              placeholder={t("accessId")}
              aria-label={t("accessId")}
              onChange={(e) => setAccessId(e.target.value)}
            />
            <input
              className="input"
              type="date"
              value={until}
              aria-label={t("extendUntil")}
              onChange={(e) => setUntil(e.target.value)}
            />
            <button type="submit" className="btn-secondary" disabled={extend.busy}>
              {t("extendAccess")}
            </button>
            {note ? <span className="text-sm text-muted">{note}</span> : null}
          </form>
        ) : null}
        <ErrorBox error={extend.error} />
      </Card>
    </div>
  );
}

/** Прогноз «кончается» (072): товары, которых хватит меньше чем на две недели. */
function ForecastCard({ forecast, lang }: { forecast: StockForecast; lang: SellerLang }) {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const soon = forecast.rows.filter((r) => r.daysLeft < FORECAST_WARN_DAYS);
  if (!soon.length) return null;
  return (
    <div className="mb-4">
      <Card title={t("forecastTitle")}>
        <ul className="space-y-1 text-sm">
          {soon.map((r) => (
            <li key={r.productId}>{forecastLine(r, forecast.days, lang)}</li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-muted">{t("forecastHint")}</p>
      </Card>
    </div>
  );
}

/** Пустой каталог: примеры ниши (137). Покупатель их не видит до «Показать покупателям». */
function StarterCard() {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const router = useRouter();
  const [note, setNote] = useState<string | null>(null);
  const apply = useAction(async () => {
    const r = await v4ApplyStarterFn();
    if (!r.ok) {
      setNote(r.code === "catalog_not_empty" ? t("stNotEmpty") : r.code);
      return;
    }
    if (r.value === 0) {
      setNote(t("stNone"));
      return;
    }
    await router.invalidate();
  });
  return (
    <div className="mt-3 rounded border border-line p-3">
      <p className="text-sm font-medium">{t("stTitle")}</p>
      <p className="mb-2 text-xs text-muted">{t("stHint")}</p>
      <button
        type="button"
        className="btn-primary"
        disabled={apply.busy}
        onClick={() => void apply.run().catch(() => undefined)}
      >
        {t("stApply")}
      </button>
      {note ? <p className="mt-2 text-xs text-muted">{note}</p> : null}
      <ErrorBox error={apply.error} />
    </div>
  );
}

/** Архивный товар или пример: пометка и «Показать покупателям». */
function HiddenMark({ productId, editable }: { productId: string; editable: boolean }) {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const router = useRouter();
  const publish = useAction(async () => {
    await v4PublishProductFn({ data: { productId } });
    await router.invalidate();
  });
  return (
    <span className="ml-2 text-xs text-muted">
      · {t("stHidden")}
      {editable ? (
        <button
          type="button"
          className="btn-secondary ml-2"
          disabled={publish.busy}
          onClick={() => void publish.run().catch(() => undefined)}
        >
          {t("stPublish")}
        </button>
      ) : null}
      <ErrorBox error={publish.error} />
    </span>
  );
}
