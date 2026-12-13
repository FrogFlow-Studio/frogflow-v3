import { createFileRoute, Link } from "@tanstack/react-router";
import { preflightAllFn } from "@/app/operator/platform.functions";
import { Badge, Empty, PageTitle } from "@/app/ui";

export const Route = createFileRoute("/operator/_authed/migration")({
  loader: () => preflightAllFn(),
  component: MigrationPage,
});

/**
 * Список магазинов на v1. Флаг отсюда не пишется: массовый адрес больше не
 * переводит served_by. Один магазин не на v4 переключается в карточке.
 */
function MigrationPage() {
  const candidates = Route.useLoaderData();
  const ready = candidates.filter((c) => c.ready);
  return (
    <>
      <PageTitle
        title="Переезд на v2"
        subtitle="Этот адрес флаг не пишет. Один магазин не на v4 переключается во вкладке «Переезд» карточки. Магазин на v4 в этот список не входит."
      />
      <div className="operator-directory-views" aria-label="Готовность к переезду">
        <span className="operator-summary-chip">
          <strong>{candidates.length}</strong> на v1
        </span>
        <span className="operator-summary-chip">
          <strong>{ready.length}</strong> без блокирующих пунктов
        </span>
      </div>
      {candidates.length === 0 ? (
        <Empty>Магазинов на v1 в этом списке нет.</Empty>
      ) : (
        <div className="card overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Клиент</th>
                <th>Готовность</th>
                <th>Что мешает</th>
                <th>Предупреждения</th>
              </tr>
            </thead>
            <tbody>
              {candidates.map((c) => (
                <tr key={c.id}>
                  <td>
                    <Link
                      to="/operator/clients/$botId"
                      params={{ botId: c.id }}
                      className="font-medium hover:underline"
                    >
                      {c.name}
                    </Link>
                  </td>
                  <td>
                    {c.ready ? (
                      <Badge tone="ok">без блокирующих пунктов</Badge>
                    ) : (
                      <Badge tone="danger">есть блокеры</Badge>
                    )}
                  </td>
                  <td className="text-sm text-danger">{c.blockers.join("; ") || "—"}</td>
                  <td className="text-sm text-muted">{c.warnings.join("; ") || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
