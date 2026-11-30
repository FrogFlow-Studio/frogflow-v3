import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** Помощник оператора v4 (пульт). Начинается с requireOperator(). Оплату не пишет. */
export const v4OperatorAssistantFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ text: z.string().trim().min(1).max(4000) }).parse(d))
  .handler(async ({ data }) => {
    await (await import("@/app/auth/guards.server")).requireOperator();
    const who =
      (await (await import("./credentials.server")).operatorCredentialsSource()).username ??
      "operator";
    const { askV4OperatorAssistant } = await import("./v4-assistant.server");
    return askV4OperatorAssistant({ text: data.text, actor: `operator:${who}` });
  });
