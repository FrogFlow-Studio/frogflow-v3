import { createFileRoute } from "@tanstack/react-router";
import { OperatorAssistantWindow } from "@/app/operator/assistant-window";

/** ИИ-помощник оператора (Яков 19.12): первый пункт меню пульта и страница входа. */
export const Route = createFileRoute("/operator/_authed/assistant")({
  component: OperatorAssistantWindow,
});
