import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { CONTACT_LINK_MAX } from "@/v4/core/contact-link";

/**
 * Ссылка «связаться с продавцом» (167), как v3 admin_contact_link: покупатель
 * видит её после «Позвать человека», если модуль «Поддержка» выключен. Смотрит вся
 * команда, меняет менеджер и выше.
 */
export const v4ContactLinkFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await (await import("@/app/auth/guards.server")).requireAdmin({ v4: true });
  const { contactLink } = await import("@/v4/core/contact-link");
  const { v4DbOf } = await import("@/v4/core/db");
  return { link: await contactLink(v4DbOf(ctx), ctx.tenant.id) };
});

export const v4SetContactLinkFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        link: z
          .string()
          .max(CONTACT_LINK_MAX + 50)
          .nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await (
      await import("@/app/auth/guards.server")
    ).requireAdminRole("manager", { v4: true });
    const { setContactLink } = await import("@/v4/core/contact-link");
    const { v4DbOf } = await import("@/v4/core/db");
    return { ok: await setContactLink(v4DbOf(ctx), { botId: ctx.tenant.id, link: data.link }) };
  });
