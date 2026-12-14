import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * «Все языки» ×N (165), как v3 «Все языки» до оформления: на карточке заказа
 * цифрового товара с файлами на нескольких языках — кнопка «Все языки ×N».
 * Одно на магазин. Смотрит вся команда, меняет менеджер и выше.
 */
export const v4AllLangsOfferFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
  const { allLangsOffer } = await import("@/v4/core/all-langs");
  const { v4DbOf } = await import("@/v4/core/db");
  return { on: await allLangsOffer(v4DbOf(ctx), ctx.tenant.id) };
});

export const v4SetAllLangsOfferFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ on: z.boolean() }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminRole("manager", { v4: true });
    const { setAllLangsOffer } = await import("@/v4/core/all-langs");
    const { v4DbOf } = await import("@/v4/core/db");
    return { ok: await setAllLangsOffer(v4DbOf(ctx), { botId: ctx.tenant.id, on: data.on }) };
  });
