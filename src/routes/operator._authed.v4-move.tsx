import { createFileRoute } from "@tanstack/react-router";
import { v4MoveFn } from "@/app/operator/v4-desk.functions";
import { Card, PageTitle } from "@/app/ui";

/**
 * Переезд на v4 выключен. Кнопки, которая пишет флаг обслуживания, нет.
 */
export const Route = createFileRoute("/operator/_authed/v4-move")({
  loader: () => v4MoveFn(),
  component: V4MovePage,
});

function V4MovePage() {
  const view = Route.useLoaderData();
  return (
    <>
      <PageTitle title="Переезд" subtitle="Предполёт читается, перевод не включается" />
      <Card title="Предполёт">
        <p>{view.text}</p>
      </Card>
    </>
  );
}
