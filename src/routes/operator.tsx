import { createFileRoute, Outlet } from "@tanstack/react-router";
import opCss from "@/app/operator/operator-workspace.css?url";
import { panelHeaders } from "@/app/auth/panel-headers";

export const Route = createFileRoute("/operator")({
  head: () => ({
    meta: [{ title: "FrogFlow · Оператор" }],
    links: [{ rel: "stylesheet", href: opCss }],
  }),
  headers: panelHeaders,
  component: () => <Outlet />,
});
