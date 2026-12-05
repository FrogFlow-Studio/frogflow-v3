import { createFileRoute, Link } from "@tanstack/react-router";
import { v4QueueFn } from "@/app/operator/v4-attention.functions";
import { Card, Empty, PageTitle } from "@/app/ui";

/**
 * Лиды и заявки «включите модуль» отдельно от застрявшего магазина.
 */
export const Route = createFileRoute("/operator/_authed/v4-support")({
  loader: () => v4QueueFn(),
  component: V4SupportPage,
});

function V4SupportPage() {
  const view = Route.useLoaderData();
  if (view.state === "not_connected")
    return (
      <>
        <PageTitle title="Поддержка и продажи" />
        <Empty>Схема v4 не открыта.</Empty>
      </>
    );
  return (
    <>
      <PageTitle title="Поддержка и продажи" />
      <Card title="Лиды и заявки">
        {view.leads.length === 0 ? (
          <Empty>Лидов нет.</Empty>
        ) : (
          <ul className="text-sm">
            {view.leads.map((k) => (
              <li key={k}>{k}</li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-sm">
          <Link to="/operator/leads">Лиды</Link>
          {" · "}
          <Link to="/operator/requests">Заявки на модули</Link>
        </p>
      </Card>
      <div className="mt-4">
        <Card title="Застрявшие магазины">
          {view.stuck.length === 0 ? (
            <Empty>Застрявших нет.</Empty>
          ) : (
            <ul className="text-sm">
              {view.stuck.map((k) => (
                <li key={k}>{k}</li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
