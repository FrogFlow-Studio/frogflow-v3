import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** Книги v4 на экране выручки. Оплату не пишет. served_by не пишет. */
export const v4MoneyFn = createServerFn({ method: "GET" }).handler(async () => {
  await (await import("@/app/auth/guards.server")).requireOperator();
  return (await import("./v4-attention.server")).loadV4Money();
});

/** Открытые дела v4 двумя списками. served_by не пишет. */
export const v4QueueFn = createServerFn({ method: "GET" }).handler(async () => {
  await (await import("@/app/auth/guards.server")).requireOperator();
  return (await import("./v4-attention.server")).loadV4Queue();
});

/** «Внимание (v4)»: чтение. Начинается с requireOperator(): маршрутный гейт — только UX. */
export const v4AttentionFn = createServerFn({ method: "GET" }).handler(async () => {
  await (await import("@/app/auth/guards.server")).requireOperator();
  return (await import("./v4-attention.server")).loadV4Attention();
});

/** Закрыть дело со стола. Оплату не пишет. Начинается с requireOperator(). */
export const v4AttentionCloseFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z.object({ botId: z.string().uuid(), caseId: z.string().uuid() }).parse(d),
  )
  .handler(async ({ data }) => {
    await (await import("@/app/auth/guards.server")).requireOperator();
    const by =
      (await (await import("./credentials.server")).operatorCredentialsSource()).username ??
      "operator";
    return (await import("./v4-attention.server")).closeV4Attention({ ...data, by });
  });
