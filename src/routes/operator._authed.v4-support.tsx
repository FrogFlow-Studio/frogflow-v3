import { createFileRoute, Link } from "@tanstack/react-router";
import { v4QueueFn } from "@/app/operator/v4-attention.functions";
import { Empty } from "@/app/ui";

/**
 * Очередь v4 таблицей дел: магазин, дело, вид, ссылка. Не список имён видов.
 */
export const Route = createFileRoute("/operator/_authed/v4-support")({
  loader: () => v4QueueFn(),
  component: V4SupportPage,
});

function CaseTable({
  rows,
}: {
  rows: { id: string; botId: string; shop: string; kind: string; title: string }[];
}) {
  if (rows.length === 0) return <Empty>Пусто.</Empty>;
  return (
    <div className="card overflow-x-auto">
      <table className="table operator-case-table">
        <thead>
          <tr>
            <th>Магазин</th>
            <th>Дело</th>
            <th>Вид</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.id}>
              <td>{c.shop}</td>
              <td>{c.title}</td>
              <td className="text-muted">{c.kind}</td>
              <td>
                <Link to="/operator/clients/$botId" params={{ botId: c.botId }}>
                  Открыть магазин
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function V4SupportPage() {
  const view = Route.useLoaderData();
  if (view.state === "not_connected")
    return (
      <>
        <header className="operator-desk-head">
          <div>
            <p className="operator-kicker">Поддержка</p>
            <h1>Очередь v4</h1>
          </div>
        </header>
        <Empty>Схема v4 не открыта.</Empty>
      </>
    );
  return (
    <>
      <header className="operator-desk-head">
        <div>
          <p className="operator-kicker">Поддержка и продажи</p>
          <h1>Очередь дел</h1>
          <p>Строка — дело магазина, не имя вида. Лиды и заявки отдельно от застрявших.</p>
        </div>
      </header>
      <section className="operator-stack">
        <div>
          <div className="operator-section-heading">
            <h2>Лиды и заявки</h2>
            <span className="text-sm">
              <Link to="/operator/leads">Лиды</Link>
              {" · "}
              <Link to="/operator/requests">Заявки на модули</Link>
            </span>
          </div>
          <p className="mb-2 text-xs text-muted">
            Ссылки ведут в прежние очереди этой платформы, не в дела v4.
          </p>
          <CaseTable rows={view.leads} />
        </div>
        <div>
          <div className="operator-section-heading">
            <h2>Застрявшие</h2>
          </div>
          <CaseTable rows={view.stuck} />
        </div>
      </section>
    </>
  );
}
