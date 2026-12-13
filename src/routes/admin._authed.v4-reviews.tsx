import { createFileRoute, Link, redirect, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { v4ReviewsFn, v4SaveReviewAskDaysFn } from "@/app/admin/v4-reviews.functions";
import { intlLocale } from "@/app/i18n/admin";
import { Card, Empty, PageTitle, useAction } from "@/app/ui";
import { canEdit } from "@/core/auth/roles";
import { panelT } from "@/v4/screens/panel-texts";

/** «Оценки (v4)» (124): срок просьбы оценить и оценки покупателей страницей. */
const searchSchema = z.object({
  page: z.number().int().min(0).max(10_000).optional().catch(undefined),
});

export const Route = createFileRoute("/admin/_authed/v4-reviews")({
  validateSearch: searchSchema,
  beforeLoad: ({ context }) => {
    if (!context.shop.modules.review_request)
      throw redirect({ to: "/admin/locked/$module", params: { module: "review_request" } });
  },
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => v4ReviewsFn({ data: { page: deps.page ?? 0 } }),
  component: V4ReviewsPage,
});

function V4ReviewsPage() {
  const view = Route.useLoaderData();
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  return (
    <>
      <PageTitle title={t("rvTitle")} subtitle={t("rvSubtitle")} />
      {view.state === "no_shop" ? (
        <Empty>{t("noShop")}</Empty>
      ) : (
        <>
          <AskDays days={view.days} />
          {view.rows.length === 0 ? (
            <Empty>{t("rvNone")}</Empty>
          ) : (
            <Card title={t("rvTitle")}>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-gray-500">
                    <th className="py-1">{t("rvProduct")}</th>
                    <th className="py-1">{t("rvBuyer")}</th>
                    <th className="py-1">{t("rvRating")}</th>
                    <th className="py-1">{t("rvDate")}</th>
                  </tr>
                </thead>
                <tbody>
                  {view.rows.map((r) => (
                    <tr key={r.id} className="border-t align-top">
                      <td className="py-1">
                        {r.productTitle}
                        {r.comment ? <div className="text-gray-600">«{r.comment}»</div> : null}
                      </td>
                      <td className="py-1">{r.buyerName ?? "—"}</td>
                      <td className="py-1" aria-label={`${r.rating}/5`}>
                        {"★".repeat(r.rating)}
                        {"☆".repeat(5 - r.rating)}
                      </td>
                      <td className="py-1">
                        {new Date(r.updatedAt).toLocaleDateString(intlLocale(shop.locale))}
                        {r.source === "migration" ? (
                          <div className="text-gray-500">{t("rvMigrated")}</div>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-2 flex gap-3 text-sm">
                {view.page > 0 ? (
                  <Link to="/admin/v4-reviews" search={{ page: view.page - 1 }}>
                    {t("rvBack")}
                  </Link>
                ) : null}
                {view.more ? (
                  <Link to="/admin/v4-reviews" search={{ page: view.page + 1 }}>
                    {t("rvMore")}
                  </Link>
                ) : null}
              </div>
            </Card>
          )}
        </>
      )}
    </>
  );
}

function AskDays({ days }: { days: number }) {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const router = useRouter();
  const editable = canEdit(shop.role);
  const [value, setValue] = useState(String(days));
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1 || n > 30) {
      setNote(t("rvBad"));
      return;
    }
    await v4SaveReviewAskDaysFn({ data: { days: n } });
    setNote(t("rvSaved"));
    await router.invalidate();
  });
  return (
    <div className="mb-4">
      <Card title={t("rvDays")}>
        <form
          className="flex flex-wrap items-end gap-2 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            void act.run().catch(() => setNote(t("rvBad")));
          }}
        >
          <input
            className="input w-24"
            inputMode="numeric"
            aria-label={t("rvDays")}
            disabled={!editable}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          {editable ? (
            <button type="submit" className="btn-primary" disabled={act.busy}>
              {t("rvSave")}
            </button>
          ) : null}
          {note ? <span>{note}</span> : null}
        </form>
      </Card>
    </div>
  );
}
