import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { SHOP_SLUG_RE } from "@/core/tenant/slug";
import { shownError } from "@/lib/shown-error";
import type { Locale } from "@/core/i18n/locale";

/**
 * Страница заказа сайта магазина v4 (v4-order.server). Только магазин на v4 и
 * только по подписанной ссылке (payPageToken, 116); запросы считаются, как у
 * страницы заказа v3.
 */
const ref = {
  slug: z.string().regex(SHOP_SLUG_RE),
  orderId: z.string().uuid(),
  t: z.string().max(64),
};
export const V4_PROOF_MAX_BYTES = 3 * 1024 * 1024;

async function shopT(ctx: { tenant: { settings: { default_locale?: Locale } } }) {
  const { storefrontT } = await import("@/app/i18n/storefront");
  return storefrontT(ctx.tenant.settings.default_locale ?? "ru");
}

async function secret() {
  const { env } = await import("@/config/env");
  return env().SESSION_SECRET;
}

async function v4OrderCtx(
  data: { slug: string; orderId: string; t: string },
  kind: "order" | "proof",
) {
  const { resolveTenant, tenantContext } = await import("@/core/tenant/resolve.server");
  const { storefrontOpen } = await import("@/core/storefront/access");
  const { servedByV4 } = await import("@/core/tenant/directory");
  const t = await resolveTenant({ by: "slug", value: data.slug });
  if (!t || !servedByV4(t) || !storefrontOpen(t, "order")) throw notFound();
  const { verifyPayPage } = await import("@/v4/channels/pay-page");
  if (!verifyPayPage(await secret(), t.id, data.orderId, data.t)) throw notFound();
  const ctx = tenantContext(t);
  const { takeWeb } = await import("@/core/storefront/checkout-guard");
  if (!(await takeWeb(ctx, kind, data.orderId)))
    throw shownError((await shopT(ctx))("error.tooManyRequests"));
  return ctx;
}

export const v4WebOrderFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object(ref).parse(d))
  .handler(async ({ data }) => {
    const ctx = await v4OrderCtx(data, "order");
    const { v4OrderView } = await import("./v4-order.server");
    const view = await v4OrderView(ctx, data.orderId, await secret());
    if (!view) throw notFound();
    return view;
  });

export const v4WebProofFn = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        ...ref,
        data: z.string().max(Math.ceil((V4_PROOF_MAX_BYTES * 4) / 3) + 8),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await v4OrderCtx(data, "proof");
    const t = await shopT(ctx);
    const bytes = new Uint8Array(Buffer.from(data.data, "base64"));
    if (bytes.length === 0) throw shownError(t("checkout.proof.badFile"));
    if (bytes.length > V4_PROOF_MAX_BYTES) throw shownError(t("checkout.proof.tooLarge"));
    const { v4OrderProof } = await import("./v4-order.server");
    const r = await v4OrderProof(ctx, data.orderId, bytes);
    if (r.ok) return { ok: true as const };
    if (r.reason === "duplicate") throw shownError(t("checkout.proof.duplicate"));
    if (r.reason === "closed") throw shownError(t("checkout.proof.closed"));
    throw shownError(t("checkout.error.failed"));
  });
