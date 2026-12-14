import { createFileRoute, Link } from "@tanstack/react-router";
import { listClientsFn } from "@/app/operator/clients.functions";
import { isPaymentSoon, isProblem, lastError } from "@/app/operator/client-health";
import { TodayTasks } from "@/app/operator/client/notes";
import { supportInboxFn } from "@/app/operator/support.functions";
import { Empty } from "@/app/ui";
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
  const supportUnread = inbox ? inbox.rows.filter((r) => r.unread > 0).length : null;
  return (
    <div>
      <header className="operator-sheet-head">
        <div>
          <h1>Сводка</h1>
          <p>
            Проблем {problems.length}. Оплата скоро {paymentSoon.length}. Непрочитанных в поддержке{" "}
            {supportUnread ?? "—"}.
          </p>
        </div>
        <Link to="/operator/clients/new" className="btn-primary">
          Подключить клиента
        </Link>
      </header>
      {actionClients.length === 0 ? (
        <Empty>Сейчас нет клиентов с известными проблемами или приближающейся оплатой.</Empty>
      ) : (
        <table className="table operator-blotter">
          <thead>
            <tr>
              <th>Магазин</th>
              <th>Платформа</th>
              <th>Почему здесь</th>
            </tr>
          </thead>
          <tbody>
            {actionClients.map((c) => {
              const reason =
                lastError(c) ??
                (c.subscription.state === "overdue" || c.subscription.state === "grace_over"
                  ? "Подписка просрочена"
                  : null);
              return (
                <tr key={c.id}>
                  <td>
                    <Link to="/operator/clients/$botId" params={{ botId: c.id }}>
                      {c.name}
                    </Link>
                  </td>
                  <td>{operatorPlatformLabel(c.servedBy)}</td>
                  <td>
                    {reason ??
                      (c.pulse?.quiet
                        ? "Заказы или активность продавца снизились"
                        : `Подписка заканчивается через ${c.subscription.daysLeft ?? 0} дн.`)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {unread.length > 0 ? (
        <p className="mt-4 text-sm text-muted">
          Данные {unread.length} клиентов прочитаны не полностью.{" "}
          <Link to="/operator/health">Здоровье платформы</Link>
        </p>
      ) : null}
      <div className="mt-8">
        <TodayTasks />
      </div>
    </div>
  );
}
