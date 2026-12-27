import { subscriptionExpiresAt } from "@/app/operator/billing-payments.server";
import { platformAiKey } from "@/core/ai/client.server";
import { readPolicy } from "@/core/billing/subscription";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { previewReadonly } from "@/lib/preview";
import { aiAccess, type AiAccess } from "../build/access";

/** Открыт ли ИИ конструктора этому магазину: одно правило и для сборки, и для ответов клиентам. */
export async function builderAiAccess(ctx: TenantContext, now = new Date()): Promise<AiAccess> {
  return aiAccess({
    aiOn: Boolean(platformAiKey()) && !previewReadonly(),
    suspended: ctx.tenant.status === "suspended",
    trialUntil: ctx.tenant.settings.billing?.trial_until,
    expiresAt: await subscriptionExpiresAt(ctx.tenant.id),
    policy: readPolicy(ctx.tenant.settings),
    now,
  });
}
