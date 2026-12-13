import { createFileRoute } from "@tanstack/react-router";
import { v4MoneyFn } from "@/app/operator/v4-attention.functions";
import { Card, Empty, PageTitle } from "@/app/ui";

/**
 * Деньги платформы: книга billing отдельно от выручки магазина, по валютам.
 * Новую книгу не заводим. Оплату не пишем.
 */
export const Route = createFileRoute("/operator/_authed/v4-money")({
  loader: () => v4MoneyFn(),
  component: V4MoneyPage,
});

function V4MoneyPage() {
  const view = Route.useLoaderData();
  if (view.state === "not_connected")
    return (
      <>
        <PageTitle title="Деньги платформы" />
        <Empty>Схема v4 не открыта.</Empty>
      </>
    );
  return (
    <>
      <PageTitle
        title="Деньги платформы"
        subtitle="Книга платформы — подтверждённые счета v4 и выручка billing. Выручка магазина — книга sales. Это не продления и не MRR в тенге. Валюты не складываются."
      />
      <Card title="Книга платформы">
        <p className="whitespace-pre-line text-sm">{view.billing}</p>
      </Card>
      <div className="mt-4">
        <Card title="Выручка магазина">
          <p className="whitespace-pre-line text-sm">{view.sales}</p>
        </Card>
      </div>
    </>
  );
}
