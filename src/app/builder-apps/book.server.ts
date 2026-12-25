import { bookingFreeDays } from "@/core/builder/engine/blocks/booking";
import { loadSpec } from "@/core/builder/live.server";
import { builderStore } from "@/core/builder/store.server";
import { validateInitData } from "@/core/storefront/init-data";
import { servedByV2 } from "@/core/tenant/directory";
import type { TenantContext } from "@/core/tenant/resolve.server";

/**
 * Календарь записи «Своего бота» в приложении внутри чата. Свободные дни и время считаются по
 * шагу, на котором сейчас стоит разговор этого гостя: шаг должен быть booking.slots с calendar.
 * Ни графика других шагов, ни кто записан, гость не видит: только свободное время.
 */
export type BookLayout =
  | { ok: false; reason: "off" | "auth" | "expired" | "unknown" }
  | { ok: true; days: Array<{ date: string; times: string[] }> };

export async function bookLayout(
  ctx: TenantContext,
  initData: string,
  now: Date = new Date(),
): Promise<BookLayout> {
  const version = ctx.tenant.settings.builder?.live_version;
  if (!servedByV2(ctx.tenant) || !ctx.tenant.settings.builder_on || !version)
    return { ok: false, reason: "off" };
  const v = validateInitData(initData, ctx.secrets.telegramToken());
  if (!v.ok) return { ok: false, reason: v.reason === "expired" ? "expired" : "auth" };
  const store = builderStore(ctx);
  const conv = await store.getConversation(String(v.user.id));
  if (!conv?.waiting) return { ok: false, reason: "unknown" };
  const spec = await loadSpec(ctx, version);
  const step = spec.steps[conv.waiting];
  if (step?.type !== "block" || step.block !== "booking.slots" || step.params?.calendar !== true)
    return { ok: false, reason: "unknown" };
  const days = await bookingFreeDays({
    params: step.params,
    conv,
    store,
    now,
    appBase: "app",
  });
  return { ok: true, days };
}
