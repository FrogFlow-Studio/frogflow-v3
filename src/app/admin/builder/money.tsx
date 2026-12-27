import { useEffect, useState } from "react";
import { builderMoneyFn } from "@/app/admin/builder-clients.functions";
import { Card, Empty, ErrorBox, Stat } from "@/app/ui";
import { formatMoneyUi } from "@/core/money/money";
import { wayTitle } from "./labels";
import type { Screen } from "./shared";

type Report = Awaited<ReturnType<typeof builderMoneyFn>>;
type Part = Report["currencies"][number]["days"][number];

const month = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

/** Соседний месяц или год. */
function shift(period: string, by: number): string {
  if (period.length === 4) return String(Number(period) + by);
  const [y, m] = period.split("-").map(Number) as [number, number];
  return month(new Date(y, m - 1 + by, 1));
}

/** Деньги: сколько пришло и вернули, по дням месяца или месяцам года, за что и чем платили. */
export function MoneyCard({ s }: { s: Screen }) {
  const [period, setPeriod] = useState(() => month(new Date()));
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    let on = true;
    setError(null);
    builderMoneyFn({ data: { period } })
      .then((r) => on && setReport(r))
      .catch((e: unknown) => on && setError(e));
    return () => {
      on = false;
    };
  }, [period]);
  const year = period.length === 4;
  const now = month(new Date()).slice(0, period.length);
  // Дата без часов: иначе в поясах западнее Гринвича день уедет назад.
  const name = (key: string, opts: Intl.DateTimeFormatOptions) =>
    new Date(`${key}${key.length === 7 ? "-01" : ""}T12:00:00Z`).toLocaleDateString(s.locale, {
      timeZone: "UTC",
      ...opts,
    });
  const title = year ? period : name(period, { month: "long", year: "numeric" });
  return (
    <Card title={s.t("builder.money.title")}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {[false, true].map((y) => (
          <button
            key={String(y)}
            type="button"
            aria-pressed={y === year}
            className={`rounded-full border px-3 py-1 text-xs ${y === year ? "border-accent bg-accent/10" : "border-line"}`}
            onClick={() => y !== year && setPeriod(y ? period.slice(0, 4) : month(new Date()))}
          >
            {s.t(y ? "builder.money.year" : "builder.money.month")}
          </button>
        ))}
        <span className="ml-auto flex items-center gap-1 text-sm">
          <button
            type="button"
            className="btn-ghost text-xs"
            onClick={() => setPeriod(shift(period, -1))}
          >
            {s.t("builder.money.prev")}
          </button>
          <span className="min-w-28 text-center font-medium">{title}</span>
          <button
            type="button"
            className="btn-ghost text-xs"
            disabled={period >= now}
            onClick={() => setPeriod(shift(period, 1))}
          >
            {s.t("builder.money.next")}
          </button>
        </span>
      </div>
      <ErrorBox error={error} />
      {report && !report.currencies.length ? <Empty>{s.t("builder.money.empty")}</Empty> : null}
      <div className="space-y-6">
        {report?.currencies.map((c) => {
          const sum = (n: number) => formatMoneyUi(n, c.currency);
          const table = (head: string, rows: Part[], label: (key: string) => string) => (
            <Parts s={s} head={head} rows={rows} label={label} sum={sum} />
          );
          return (
            <section key={c.currency} aria-label={c.currency} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <Stat
                  label={s.t("builder.money.came")}
                  value={sum(c.came)}
                  hint={`${s.t("builder.money.count")}: ${c.count}`}
                />
                <Stat label={s.t("builder.money.back")} value={sum(c.back)} />
                <Stat label={s.t("builder.money.net")} value={sum(c.came - c.back)} />
              </div>
              {table(
                s.t(report.period.length === 4 ? "builder.money.month" : "builder.col.date"),
                c.days,
                (k) =>
                  name(k, k.length === 7 ? { month: "long" } : { day: "numeric", month: "long" }),
              )}
              <div className="grid gap-4 lg:grid-cols-2">
                {table(s.t("builder.money.product"), c.products, (k) => k || "?")}
                {table(s.t("builder.money.way"), c.ways, (k) => wayTitle(s.t, k))}
              </div>
            </section>
          );
        })}
      </div>
      <p className="mt-3 text-xs text-muted">{s.t("builder.money.hint")}</p>
    </Card>
  );
}

function Parts({
  s,
  head,
  rows,
  label,
  sum,
}: {
  s: Screen;
  head: string;
  rows: Part[];
  label: (key: string) => string;
  sum: (n: number) => string;
}) {
  return (
    <div className="max-w-full overflow-x-auto">
      <table className="table">
        <thead>
          <tr>
            <th>{head}</th>
            <th className="text-right">{s.t("builder.money.count")}</th>
            <th className="text-right">{s.t("builder.money.came")}</th>
            <th className="text-right">{s.t("builder.money.back")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td>{label(r.key)}</td>
              <td className="text-right tabular-nums">{r.count}</td>
              <td className="text-right tabular-nums">{sum(r.came)}</td>
              <td className="text-right tabular-nums">{r.back ? sum(r.back) : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
