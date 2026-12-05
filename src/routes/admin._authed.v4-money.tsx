import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { z } from "zod";
import { v4DayCheckFn } from "@/app/admin/v4-money.functions";
import { Card, Empty, PageTitle } from "@/app/ui";
import { panelT, type PanelKey } from "@/v4/screens/panel-texts";
import type { DayCheckLineKind } from "@/v4/seller/day-check";

/**
 * «Сверка дня (v4)» (061): пришло / по заказам / разница по валютам за день по поясу
 * магазина и строки расхождений с номерами платежей. День — в адресе; без него —
 * сегодня магазина. Открыто бухгалтеру: имён покупателей здесь нет.
 */
const searchSchema = z.object({
  day: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .catch(undefined),
});

export const Route = createFileRoute("/admin/_authed/v4-money")({
  validateSearch: searchSchema,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => v4DayCheckFn({ data: { day: deps.day ?? null } }),
  component: V4MoneyPage,
});

const LINE_KEY: Record<DayCheckLineKind, PanelKey> = {
  short: "lineShort",
  over: "lineOver",
  other_currency: "lineOtherCurrency",
  cancelled: "lineCancelled",
  no_order: "lineNoOrder",
};

const money = (minor: number, currency: string) => `${(minor / 100).toFixed(2)} ${currency}`;
const signed = (minor: number, currency: string) =>
  `${minor > 0 ? "+" : ""}${money(minor, currency)}`;

function V4MoneyPage() {
  const view = Route.useLoaderData();
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const navigate = useNavigate({ from: Route.fullPath });
  if (view.state !== "ready")
    return (
      <>
        <PageTitle title={t("moneyTitle")} subtitle={t("moneySubtitle")} />
        <Empty>{t(view.state === "not_connected" ? "notConnected" : "noShop")}</Empty>
      </>
    );
  const { check } = view;
  return (
    <>
      <PageTitle title={t("moneyTitle")} subtitle={t("moneySubtitle")} />
      <div className="mb-4 flex items-end gap-2 text-sm">
        <label className="flex flex-col gap-1">
          {t("moneyDay")}
          <input
            className="input"
            type="date"
            value={check.day}
            onChange={(e) => {
              if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value))
                void navigate({ search: { day: e.target.value } });
            }}
          />
        </label>
      </div>
      {check.currencies.length === 0 ? (
        <Empty>{t("moneyNothing")}</Empty>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {check.currencies.map((c) => (
            <Card key={c.currency} title={c.currency}>
              <dl className="grid grid-cols-2 gap-1 text-sm">
                <dt className="text-muted">{t("moneyCame")}</dt>
                <dd>{money(c.came, c.currency)}</dd>
                <dt className="text-muted">{t("moneyExpected")}</dt>
                <dd>{money(c.expected, c.currency)}</dd>
                <dt className="text-muted">{t("moneyDiff")}</dt>
                <dd>
                  <b>{signed(c.diff, c.currency)}</b>
                </dd>
                {c.refunds !== 0 ? (
                  <>
                    <dt className="text-muted">{t("moneyRefunds")}</dt>
                    <dd>{money(c.refunds, c.currency)}</dd>
                  </>
                ) : null}
                {view.profit
                  ?.filter((p) => p.currency === c.currency)
                  .map((p) => (
                    <span key={p.currency} className="contents">
                      <dt className="text-muted">{t("moneyRevenue")}</dt>
                      <dd>{money(p.revenue, p.currency)}</dd>
                      <dt className="text-muted">{t("moneyCost")}</dt>
                      <dd>{money(p.cost, p.currency)}</dd>
                      <dt className="text-muted">{t("moneyProfit")}</dt>
                      <dd>
                        <b>{money(p.profit, p.currency)}</b>
                      </dd>
                    </span>
                  ))}
              </dl>
            </Card>
          ))}
        </div>
      )}
      {check.linesTotal > 0 ? (
        <div className="mt-4">
          <Card title={t("moneyLines").replace("{n}", String(check.linesTotal))}>
            <ul className="space-y-2 text-sm">
              {check.lines.map((l, i) => (
                <li
                  key={`${l.orderId ?? "x"}-${l.currency}-${i}`}
                  className="flex flex-wrap justify-between gap-2 border-b border-line pb-2 last:border-b-0"
                >
                  <span>
                    <b>{t(LINE_KEY[l.kind])}</b>
                    {l.no !== null ? (
                      <>
                        {" · "}
                        <Link to="/admin/v4-orders" search={{ filter: "all", no: l.no }}>
                          №{l.no}
                        </Link>
                      </>
                    ) : null}
                    <br />
                    <span className="text-muted">
                      {t("moneyCame")}: {money(l.came, l.currency)} · {t("moneyExpected")}:{" "}
                      {money(l.expected, l.currency)} · {t("linePayRef")}: {l.refs.join(", ")}
                    </span>
                  </span>
                  <b>{signed(l.diff, l.currency)}</b>
                </li>
              ))}
            </ul>
            {check.lines.length < check.linesTotal ? (
              <p className="mt-2 text-sm text-muted">
                {t("moneyLinesMore")
                  .replace("{shown}", String(check.lines.length))
                  .replace("{n}", String(check.linesTotal))}
              </p>
            ) : null}
          </Card>
        </div>
      ) : null}
    </>
  );
}
