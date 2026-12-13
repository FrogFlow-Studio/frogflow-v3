import { createFileRoute, Link } from "@tanstack/react-router";
import { v4QueueFn } from "@/app/operator/v4-attention.functions";
import { Card, Empty, PageTitle } from "@/app/ui";

/**
 * Открытые дела v4: магазин, вид и ссылка на карточку. Не список имён видов.
 */
export const Route = createFileRoute("/operator/_authed/v4-support")({
  loader: () => v4QueueFn(),
  component: V4SupportPage,
});

function CaseList({
  rows,
}: {
  rows: { id: string; botId: string; shop: string; kind: string; title: string }[];
}) {
  if (rows.length === 0) return null;
  return (
    <ul className="space-y-2 text-sm">
      {rows.map((c) => (
        <li key={c.id} className="flex flex-wrap items-center gap-2">
          <b>{c.shop}</b>
          <span>{c.title}</span>
          <span className="text-muted">{c.kind}</span>
          <Link to="/operator/clients/$botId" params={{ botId: c.botId }}>
            Открыть магазин
          </Link>
        </li>
      ))}
    </ul>
  );
}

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
      <PageTitle
        title="Поддержка и продажи"
        subtitle="Открытые дела v4: магазин, вид и карточка. Это не очередь видов."
      />
      <Card title="Лиды и заявки">
        {view.leads.length === 0 ? <Empty>Лидов нет.</Empty> : <CaseList rows={view.leads} />}
        <p className="mt-2 text-sm">
          <Link to="/operator/leads">Лиды</Link>
          {" · "}
          <Link to="/operator/requests">Заявки на модули</Link>
          <span className="text-muted"> — прежние очереди этой платформы, не дела v4.</span>
        </p>
      </Card>
      <div className="mt-4">
        <Card title="Застрявшие магазины">
          {view.stuck.length === 0 ? (
            <Empty>Застрявших нет.</Empty>
          ) : (
            <CaseList rows={view.stuck} />
          )}
        </Card>
      </div>
    </>
  );
}
