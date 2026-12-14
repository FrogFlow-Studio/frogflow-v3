import { createFileRoute } from "@tanstack/react-router";
import { ShopAssistant } from "@/app/admin/shop-assistant";

/** Вход в магазин на v4: комната помощника, не список дел. */
export const Route = createFileRoute("/admin/_authed/v4-room")({
  component: RoomPage,
});

function RoomPage() {
  const { shop } = Route.useRouteContext();
  return <ShopAssistant name={shop.name} locale={shop.locale} />;
}
