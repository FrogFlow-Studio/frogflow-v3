import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { type FormEvent } from "react";
import { listClientsFn } from "@/app/operator/clients.functions";
import { isPaymentSoon, isProblem, lastError } from "@/app/operator/client-health";
import { TodayTasks } from "@/app/operator/client/notes";
import { supportInboxFn } from "@/app/operator/support.functions";
import { Badge, Empty } from "@/app/ui";
import { operatorPlatformLabel } from "@/core/tenant/directory";

export const Route = createFileRoute("/operator/_authed/")({
  loader: async () => {
    const [clients, inbox] = await Promise.all([
      listClientsFn(),
      supportInboxFn({ data: {} }).catch(() => null),
    ]);
    return { clients, inbox };
  },
  component: OperatorOverview,
});

function OperatorOverview() {
  const { clients, inbox } = Route.useLoaderData();
  const { pendingRequests } = Route.useRouteContext();
  const navigate = useNavigate();
  const find = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const q = String(new FormData(e.currentTarget).get("q") ?? "").trim();
    void navigate({ to: "/operator/clients", search: { q: q || undefined } });
  };
  const problems = clients.filter(isProblem);
  const paymentSoon = clients.filter(isPaymentSoon);
  const quiet = clients.filter((c) => c.pulse?.quiet && !isProblem(c));
  const actionClients = [
    ...problems,
    ...quiet,
    ...paymentSoon.filter((c) => !problems.includes(c) && !quiet.includes(c)),
  ];
  const unread = clients.filter(
    (c) => c.statsUnread || c.debtUnread || (c.servedBy === "v2" && !c.pulse),
  );
  return (
    <div className="operator-overview">
      <div className="operator-hero">
        <div>
          <h1>К работе</h1>
        </div>
        <Link to="/operator/clients/new" className="btn-primary">
          Подключить клиента
        </Link>
      </div>
      <form className="operator-home-search" onSubmit={find}>
        <input className="input" name="q" aria-label="Найти магазин" placeholder="Найти магазин" />
      </form>
      <div className="operator-work-links">
        <Link to="/operator/v4-attention">Стол</Link>
        <Link to="/operator/clients" search={{ view: "problem" }}>
          Проблемы <b>{problems.length}</b>
        </Link>
        <Link to="/operator/requests">
          Заявки <b>{pendingRequests ?? "—"}</b>
        </Link>
        <Link to="/operator/support">
          Поддержка <b>{inbox ? inbox.rows.filter((r) => r.unread > 0).length : "—"}</b>
        </Link>
        <Link to="/operator/renewals">
          Оплата <b>{paymentSoon.length}</b>
        </Link>
      </div>
      <div className="operator-overview-columns">
        <section>
          <div className="operator-section-heading">
            <h2>Клиенты, которым нужна помощь</h2>
            <Link to="/operator/clients">Все клиенты</Link>
          </div>
          {actionClients.length === 0 ? (
            <Empty>Сейчас нет клиентов с известными проблемами или приближающейся оплатой.</Empty>
          ) : (
            <div className="operator-queue">
              {actionClients.slice(0, 8).map((c) => {
                const reason =
                  lastError(c) ??
                  (c.subscription.state === "overdue" || c.subscription.state === "grace_over"
                    ? "Подписка просрочена"
                    : null);
                const kind = reason ? "danger" : c.pulse?.quiet ? "warn" : "neutral";
                return (
                  <Link
                    key={c.id}
                    to="/operator/clients/$botId"
                    params={{ botId: c.id }}
                    className="operator-queue-row"
                  >
                    <div className="operator-queue-main">
                      <strong>{c.name}</strong>
                      <span>
                        {reason ??
                          (c.pulse?.quiet
                            ? "Заказы или активность продавца снизились"
                            : `Подписка заканчивается через ${c.subscription.daysLeft ?? 0} дн.`)}
                      </span>
                    </div>
                    <Badge>{operatorPlatformLabel(c.servedBy)}</Badge>
                    <Badge tone={kind}>
                      {reason ? "Сбой" : c.pulse?.quiet ? "Пульс" : "Оплата"}
                    </Badge>
                  </Link>
                );
              })}
            </div>
          )}
        </section>
        <div className="operator-overview-aside">
          <TodayTasks />
          <section className="operator-health-summary">
            <h2>Состояние данных</h2>
            <p>
              {unread.length === 0
                ? "Данные клиентов доступны."
                : `Данные ${unread.length} клиентов прочитаны не полностью.`}
            </p>
            <Link to="/operator/health">Проверить платформу</Link>
          </section>
        </div>
      </div>
    </div>
  );
}
