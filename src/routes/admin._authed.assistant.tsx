import { createFileRoute, redirect } from "@tanstack/react-router";
import { ShopAssistantWindow } from "@/app/admin/assistant-window";
import { adminT } from "@/app/i18n/admin";

/** ИИ-помощник магазина (Яков 19.12): первый пункт меню и страница входа. */
export const Route = createFileRoute("/admin/_authed/assistant")({
  beforeLoad: ({ context }) => {
    if (context.shop.role === "accountant") throw redirect({ to: "/admin" });
  },
  component: AssistantPage,
});

function AssistantPage() {
  const { shop } = Route.useRouteContext();
  return (
    <ShopAssistantWindow t={adminT(shop.locale)} botId={shop.botId} locale={shop.locale} enabled />
  );
}
