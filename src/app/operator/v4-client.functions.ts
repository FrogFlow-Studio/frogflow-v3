import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { clientCard } from "@/v4/screens/operator-desk";

/**
 * Карточка клиента v4 на странице клиента. Читает served_by, не записывает.
 * Оплату не ставит. Начинается с requireOperator().
 */
export const v4ClientCardFn = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ botId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    await (await import("@/app/auth/guards.server")).requireOperator();
    const client = await (await import("./operator.server")).getClient(data.botId);
    const modules = Object.entries(client.modules)
      .filter(([, on]) => on)
      .map(([key]) => key);
    const channels = [
      ...(client.telegram.connected ? ["Telegram"] : []),
      ...client.zernio.accounts.map((a) => a.platform),
    ];
    return {
      text: clientCard({
        botId: client.id,
        name: client.name,
        niche: client.verticalTitle,
        modules,
        tokenSet: client.telegram.connected,
        channels,
        team: client.ownerName ? [client.ownerName] : [],
        note: client.notes ?? "",
        paused: client.status !== "active",
        servedBy: client.servedBy ?? "",
      }),
    };
  });
