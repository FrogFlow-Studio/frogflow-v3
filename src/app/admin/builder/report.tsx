import { useEffect, useState } from "react";
import { builderReportFn } from "@/app/admin/builder-clients.functions";
import { Card, Empty, ErrorBox, Stat } from "@/app/ui";
import { ReportAdvice } from "./ai";
import { MoneyCard } from "./money";
import { sumUi, type Screen } from "./shared";

type Report = Awaited<ReturnType<typeof builderReportFn>>;
const PERIODS = [7, 30, 90, null] as const;

export const sumsText = (sums: Array<{ currency: string; amount: number }>) =>
  sums.map((x) => sumUi(x.amount, x.currency)).join(", ");

/** Путь клиентов: сколько дошло до каждого шага, где уходят, откуда пришли и что принесли. */
export function ReportTab({ s, onStep }: { s: Screen; onStep: (id: string) => void }) {
  const [days, setDays] = useState<(typeof PERIODS)[number]>(30);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    let on = true;
    setError(null);
    builderReportFn({ data: { days, locale: s.locale } })
      .then((r) => on && setReport(r))
      .catch((e: unknown) => on && setError(e));
    return () => {
      on = false;
    };
  }, [days, s.locale]);
  const worst = report?.steps.reduce(
    (a, b) => (!b.final && b.stopped > (a?.stopped ?? 0) ? b : a),
    undefined as Report["steps"][number] | undefined,
  );
  const share = (n: number) => (report?.people ? Math.round((n / report.people) * 100) : 0);
  return (
    <div className="space-y-4">
      <MoneyCard s={s} />
      <div
        className="flex flex-wrap items-center gap-2"
        role="group"
        aria-label={s.t("builder.report.period")}
      >
        {PERIODS.map((d) => (
          <button
            key={d ?? "all"}
            type="button"
            aria-pressed={d === days}
            className={`rounded-full border px-3 py-1 text-xs ${d === days ? "border-accent bg-accent/10" : "border-line"}`}
            onClick={() => setDays(d)}
          >
            {d ? s.t("builder.report.days", { n: d }) : s.t("builder.report.all")}
          </button>
        ))}
      </div>
      <ErrorBox error={error} />
      {!report ? null : !report.people ? (
        <Empty>{s.t("builder.report.empty")}</Empty>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat label={s.t("builder.report.people")} value={report.people} />
            <Stat
              label={s.t("builder.report.buyers")}
              value={report.buyers}
              hint={s.t("builder.report.share", { n: share(report.buyers) })}
            />
            {worst ? (
              <Stat
                label={s.t("builder.report.worst")}
                value={worst.stopped}
                hint={
                  <button
                    type="button"
                    className="text-left underline"
                    onClick={() => onStep(worst.id)}
                  >
                    {worst.title}
                  </button>
                }
              />
            ) : null}
          </div>
          <Card title={s.t("builder.report.path")}>
            <p className="mb-3 text-xs text-muted">{s.t("builder.report.pathHint")}</p>
            <ul className="space-y-2.5">
              {report.steps.map((x) => (
                <li key={x.id} className="text-sm">
                  <div className="mb-1 flex items-baseline justify-between gap-3">
                    <button
                      type="button"
                      className="min-w-0 truncate text-left hover:underline"
                      title={x.title}
                      onClick={() => onStep(x.id)}
                    >
                      {x.title}
                    </button>
                    <span className="shrink-0 tabular-nums">
                      {x.reached} <span className="text-xs text-muted">({share(x.reached)}%)</span>
                    </span>
                  </div>
                  <div className="h-2 rounded-r bg-surface-2">
                    <div
                      className="h-full rounded-r bg-accent"
                      style={{ width: `${Math.min(100, share(x.reached))}%` }}
                    />
                  </div>
                  {x.stopped ? (
                    <div className="mt-1 text-xs text-muted">
                      {s.t(x.final ? "builder.report.finished" : "builder.report.stopped", {
                        n: x.stopped,
                      })}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </Card>
          <ReportAdvice
            key={String(days)}
            s={s}
            days={days}
            people={report.people}
            steps={report.steps}
            onStep={onStep}
          />
          <Card title={s.t("builder.report.sources")}>
            <div className="max-w-full overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>{s.t("builder.report.source")}</th>
                    <th className="text-right">{s.t("builder.report.people")}</th>
                    <th className="text-right">{s.t("builder.report.buyers")}</th>
                    <th className="text-right">{s.t("builder.report.money")}</th>
                  </tr>
                </thead>
                <tbody>
                  {report.sources.map((x) => (
                    <tr key={x.source ?? "\0"}>
                      <td>{x.source ?? s.t("builder.filter.self")}</td>
                      <td className="text-right tabular-nums">{x.people}</td>
                      <td className="text-right tabular-nums">{x.buyers}</td>
                      <td className="text-right tabular-nums">{sumsText(x.sums) || "0"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
