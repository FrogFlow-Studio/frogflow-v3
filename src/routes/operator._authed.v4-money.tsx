import { createFileRoute } from "@tanstack/react-router";
import { v4MoneyFn } from "@/app/operator/v4-attention.functions";
import { Empty } from "@/app/ui";

/**
 * Две кассы рядом. Книга billing и книга sales. Оплату страница не пишет.
 */
export const Route = createFileRoute("/operator/_authed/v4-money")({
  loader: () => v4MoneyFn(),
  component: V4MoneyPage,
});

function rows(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function V4MoneyPage() {
  const view = Route.useLoaderData();
  if (view.state === "not_connected")
    return (
      <>
        <header className="operator-desk-head">
          <div>
            <p className="operator-kicker">Деньги</p>
            <h1>Две кассы</h1>
          </div>
        </header>
        <Empty>Схема v4 не открыта.</Empty>
      </>
    );
  const billing = rows(view.billing).slice(1);
  const sales = rows(view.sales);
  return (
    <>
      <header className="operator-desk-head">
        <div>
          <p className="operator-kicker">Деньги схемы v4</p>
          <h1>Две кассы</h1>
          <p>
            Слева книга платформы: подтверждённые счета и выручка billing. Справа книга магазинов:
            sales. Это не продления и не MRR в тенге. Валюты внутри кассы не складываются, кассы
            друг с другом тоже.
          </p>
        </div>
      </header>
      <div className="operator-tills">
        <section className="operator-till">
          <p className="operator-kicker">Книга billing</p>
          <h2>Платформа</h2>
          <ul>
            {billing.map((line) => (
              <li key={line}>
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </section>
        <section className="operator-till operator-till-sales">
          <p className="operator-kicker">Книга sales</p>
          <h2>Магазины</h2>
          <ul>
            {sales.map((line) => (
              <li key={line}>
                <span>{line}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted">С книгой платформы не складывается.</p>
        </section>
      </div>
    </>
  );
}
