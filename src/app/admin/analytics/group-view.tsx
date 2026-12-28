import type { AdminT } from "@/app/i18n/admin";
import type { GroupAnalytics } from "@/app/admin/group-analytics.server";
import { formatMoneyUi } from "@/core/money/money";
import { Tile } from "./parts";

/**
 * «Все магазины» на странице аналитики (Яков 28.12): общие цифры магазинов одной
 * группы и, если среди них магазин подписок по классам, — блок подписок.
 */
export function GroupView({
  g,
  t,
  loc,
}: {
  g: GroupAnalytics | null | "failed";
  t: AdminT;
  loc: string;
}) {
  if (g === "failed" || g === null)
    return <p className="card p-4 text-sm text-danger">{t("analytics.group.failed")}</p>;
  const num = (v: number) => v.toLocaleString(loc);
  return (
    <div className="space-y-4">
      <h2 className="text-base font-semibold">{t("analytics.group.title", { n: g.days })}</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile
          label={t("analytics.group.revenue")}
          value={g.total ? formatMoneyUi(g.total.revenue, g.total.currency) : "—"}
          delta={null}
        />
        <Tile
          label={t("analytics.group.orders")}
          value={num(g.shops.reduce((n, s) => n + s.current.orders, 0))}
          delta={null}
        />
        <Tile label={t("analytics.group.buyers")} value={num(g.buyers)} delta={null} />
        <Tile label={t("analytics.group.several")} value={num(g.inSeveral)} delta={null} />
      </div>
      {!g.total && <p className="text-sm text-muted">{t("analytics.group.mixed")}</p>}

      <section className="card overflow-x-auto">
        <h3 className="border-b border-line px-4 py-3 text-sm font-semibold">
          {t("analytics.group.byShop")}
        </h3>
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted">
            <tr>
              <th className="px-4 py-2 font-medium">{t("analytics.group.shop")}</th>
              <th className="px-4 py-2 text-right font-medium">
                {t("analytics.group.revenueCol")}
              </th>
              <th className="px-4 py-2 text-right font-medium">{t("analytics.group.ordersCol")}</th>
              <th className="px-4 py-2 text-right font-medium">{t("analytics.group.buyersCol")}</th>
              <th className="px-4 py-2 text-right font-medium">{t("analytics.group.avgCol")}</th>
            </tr>
          </thead>
          <tbody>
            {g.shops.map((s) => (
              <tr key={s.id} className="border-t border-line">
                <td className="px-4 py-2">{s.name}</td>
                <td className="px-4 py-2 text-right tabular-nums">
                  {formatMoneyUi(s.current.revenue, s.currency)}
                </td>
                <td className="px-4 py-2 text-right tabular-nums">{num(s.current.orders)}</td>
                <td className="px-4 py-2 text-right tabular-nums">{num(s.current.buyers)}</td>
                <td className="px-4 py-2 text-right tabular-nums">
                  {formatMoneyUi(s.current.avgCheck, s.currency)}
                </td>
              </tr>
            ))}
            {g.total && (
              <tr className="border-t border-line font-semibold">
                <td className="px-4 py-2">{t("analytics.group.total")}</td>
                <td className="px-4 py-2 text-right tabular-nums">
                  {formatMoneyUi(g.total.revenue, g.total.currency)}
                </td>
                <td className="px-4 py-2 text-right tabular-nums">{num(g.total.orders)}</td>
                <td className="px-4 py-2 text-right tabular-nums">{num(g.buyers)}</td>
                <td className="px-4 py-2 text-right tabular-nums">
                  {formatMoneyUi(g.total.avgCheck, g.total.currency)}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      {g.subs && (
        <section className="space-y-3">
          <h3 className="text-sm font-semibold">{t("analytics.group.subs")}</h3>
          <div className="grid grid-cols-3 gap-3">
            <Tile label={t("analytics.group.subsActive")} value={num(g.subs.active)} delta={null} />
            <Tile label={t("analytics.group.subsEnding")} value={num(g.subs.ending)} delta={null} />
            <Tile label={t("analytics.group.subsEnded")} value={num(g.subs.ended)} delta={null} />
          </div>
          <p className="text-sm">
            {t("analytics.group.subsFrom", { n: num(g.subs.buyers), k: num(g.subs.fromOtherBots) })}
          </p>
        </section>
      )}
      <p className="text-xs text-muted">{t("analytics.group.note")}</p>
    </div>
  );
}
