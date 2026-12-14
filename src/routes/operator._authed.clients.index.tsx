import { createFileRoute, Link } from "@tanstack/react-router";
import { listClientsFn } from "@/app/operator/clients.functions";
import {
  channelStates,
  isPaymentSoon,
  isProblem,
  lastError,
  planLabel,
} from "@/app/operator/client-health";
import { StatusBadge, SubscriptionBadge } from "@/app/operator/client-badges";
import { Badge, Empty, PageTitle } from "@/app/ui";
import { operatorPlatformLabel } from "@/core/tenant/directory";

const VIEWS = ["all", "problem", "quiet", "payment"] as const;
type View = (typeof VIEWS)[number];
export const Route = createFileRoute("/operator/_authed/clients/")({
  validateSearch: (
    s: Record<string, unknown>,
  ): { q?: string; view?: View; status?: string; served?: string } => ({
    q: typeof s.q === "string" ? s.q : undefined,
    view: VIEWS.find((v) => v === s.view),
    status: ["active", "paused", "suspended"].includes(String(s.status))
      ? String(s.status)
      : undefined,
    served: ["v1", "v2", "v4"].includes(String(s.served)) ? String(s.served) : undefined,
  }),
  loader: () => listClientsFn(),
  component: ClientDirectory,
});

function ClientDirectory() {
  const clients = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const view = search.view ?? "all";
  const q = (search.q ?? "").trim().toLocaleLowerCase("ru");
  const matchView = (c: (typeof clients)[number], selected: View) =>
    selected === "all" ||
    (selected === "problem" && isProblem(c)) ||
    (selected === "quiet" && Boolean(c.pulse?.quiet)) ||
    (selected === "payment" && isPaymentSoon(c));
  const shown = clients.filter(
    (c) =>
      matchView(c, view) &&
      (!q || [c.name, c.slug, c.appUrl].some((v) => v?.toLocaleLowerCase("ru").includes(q))) &&
      (!search.status || c.status === search.status) &&
      (!search.served ||
        (search.served === "v4"
          ? c.servedBy === "v4"
          : search.served === "v2"
            ? c.servedBy === "v2"
            : c.servedBy !== "v2" && c.servedBy !== "v4")),
  );
  return (
    <div className="operator-directory">
      <PageTitle
        title="Магазины"
        actions={
          <Link to="/operator/clients/new" className="btn-primary">
            Подключить клиента
          </Link>
        }
      />
      <nav className="operator-directory-views" aria-label="Состояние клиентов">
        {VIEWS.map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={view === v}
            onClick={() =>
              void navigate({ search: (prev) => ({ ...prev, view: v }), replace: true })
            }
          >
            {
              {
                all: "Все клиенты",
                problem: "Нужна помощь",
                quiet: "Активность снизилась",
                payment: "Оплата скоро",
              }[v]
            }
            <span>{clients.filter((c) => matchView(c, v)).length}</span>
          </button>
        ))}
      </nav>
      <div className="operator-directory-tools">
        <input
          className="input"
          type="search"
          aria-label="Найти по названию или адресу"
          placeholder="Название или адрес"
          value={search.q ?? ""}
          onChange={(e) =>
            void navigate({
              search: (prev) => ({ ...prev, q: e.target.value || undefined }),
              replace: true,
            })
          }
        />
        <select
          className="input"
          aria-label="Статус клиента"
          value={search.status ?? ""}
          onChange={(e) =>
            void navigate({
              search: (prev) => ({ ...prev, status: e.target.value || undefined }),
              replace: true,
            })
          }
        >
          <option value="">Любой статус</option>
          <option value="active">Активные</option>
          <option value="paused">На паузе</option>
          <option value="suspended">Приостановленные</option>
        </select>
        <select
          className="input"
          aria-label="Платформа клиента"
          value={search.served ?? ""}
          onChange={(e) =>
            void navigate({
              search: (prev) => ({ ...prev, served: e.target.value || undefined }),
              replace: true,
            })
          }
        >
          <option value="">Все платформы</option>
          <option value="v2">v2 — этот деплой</option>
          <option value="v4">v4</option>
          <option value="v1">v1 — прежняя</option>
        </select>
        <span>
          {shown.length} из {clients.length}
        </span>
      </div>
      {clients.length === 0 ? (
        <Empty>Магазинов ещё нет. Подключите первого кнопкой сверху.</Empty>
      ) : shown.length === 0 ? (
        <Empty>
          Ни один магазин не подошёл.{" "}
          <button type="button" className="btn-ghost" onClick={() => void navigate({ search: {} })}>
            Сбросить фильтры
          </button>
        </Empty>
      ) : (
        // Таблица: строка на магазин, чтобы сравнить оплату, каналы и заказы глазами.
        // На телефоне строки складываются в карточки (`.table-cards`).
        <div className="card overflow-x-auto">
          <table className="table table-cards operator-client-table">
            <thead>
              <tr>
                <th>Магазин</th>
                <th>Тариф</th>
                <th>Оплачено</th>
                <th className="text-right">Заказов за 7 дней</th>
                <th className="text-right">Заказов за 30 дней</th>
                <th className="text-right">Долг</th>
                <th>Каналы</th>
                <th>Сигнал</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => {
                const error = lastError(c);
                const incomplete =
                  c.statsUnread || c.debtUnread || (c.servedBy === "v2" && !c.pulse);
                const reason =
                  error ??
                  (c.subscription.state === "overdue" || c.subscription.state === "grace_over"
                    ? "Подписка просрочена"
                    : c.pulse?.quiet
                      ? "Заказы или активность снизились"
                      : incomplete
                        ? "Данные прочитаны не полностью"
                        : "Нет известных проблем");
                const tone = error
                  ? "danger"
                  : isProblem(c) || c.pulse?.quiet || incomplete
                    ? "warn"
                    : "neutral";
                return (
                  <tr
                    key={c.id}
                    className={`operator-client-record ${tone === "danger" ? "is-alert" : tone === "warn" ? "is-warn" : ""}`}
                  >
                    <td className="cell-main">
                      <Link
                        to="/operator/clients/$botId"
                        params={{ botId: c.id }}
                        className="operator-client-name"
                      >
                        {c.name}
                      </Link>
                      <div className="text-xs text-muted">{c.verticalTitle}</div>
                      <StatusBadge status={c.status} />{" "}
                      <Badge>{operatorPlatformLabel(c.servedBy)}</Badge>
                    </td>
                    <td className="whitespace-nowrap">{planLabel(c.plan)}</td>
                    <td>
                      <SubscriptionBadge s={c.subscription} expiresAt={c.subscriptionExpiresAt} />
                    </td>
                    <td className="text-right tabular-nums" data-label="Заказов за 7 дней">
                      {c.pulse ? c.pulse.last7 : "—"}
                    </td>
                    <td className="text-right tabular-nums" data-label="Заказов за 30 дней">
                      {c.statsUnread ? "нет данных" : (c.stats?.orders_30d ?? "—")}
                    </td>
                    <td className="text-right whitespace-nowrap tabular-nums" data-label="Долг">
                      {c.debtUnread
                        ? "нет данных"
                        : c.debt
                          ? `${c.debt.amount.toLocaleString("ru")} ₸`
                          : "нет"}
                    </td>
                    <td className="cell-break">
                      <div className="flex flex-wrap gap-1">
                        {channelStates(c).map((ch) => (
                          <Badge key={ch.key} tone={ch.tone}>
                            {ch.hint ? `${ch.label} · ${ch.hint}` : ch.label}
                          </Badge>
                        ))}
                      </div>
                    </td>
                    <td className="cell-break">
                      <Badge tone={tone}>{reason}</Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
