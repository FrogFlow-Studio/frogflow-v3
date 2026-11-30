import type { TenantContext } from "@/core/tenant/resolve.server";
import { parkedAgentModel, type AgentModel } from "@/v4/agent/model";
import { shopMarkupBp } from "@/v4/channels/adapt";
import type { V4Db } from "@/v4/core/db";
import {
  productTexts,
  setProductText,
  translateProduct,
  type ProductText,
  type TextLang,
  type TranslateResult,
} from "@/v4/seller/product-texts";
import { v4DbOf } from "./v4-today.server";

/** Перевод карточки (065). Функции в базе ещё нет — «не подключено», не сбой. */
const NOT_THERE = /schema must be one of|PGRST106|PGRST202|Could not find the function/i;

export async function loadV4ProductTexts(
  ctx: Pick<TenantContext, "db" | "tenant">,
  productId: string,
  db: V4Db = v4DbOf(ctx),
): Promise<{ texts: ProductText[]; connected: boolean }> {
  try {
    return { texts: await productTexts(db, ctx.tenant.id, productId), connected: true };
  } catch (e) {
    if (e instanceof Error && NOT_THERE.test(e.message)) return { texts: [], connected: false };
    throw e;
  }
}

export function saveV4ProductText(
  ctx: Pick<TenantContext, "db" | "tenant">,
  input: {
    productId: string;
    lang: TextLang;
    title: string;
    description: string | null;
    by: string;
  },
  db: V4Db = v4DbOf(ctx),
) {
  return setProductText(db, { botId: ctx.tenant.id, ...input });
}

/**
 * Черновик перевода моделью с баланса ИИ магазина. Модель на стоянке, пока нет
 * бюджета (решение 29.11): ответ parked, панель пишет, что перевод ИИ выключен.
 */
export async function translateV4Product(
  ctx: Pick<TenantContext, "db" | "tenant">,
  productId: string,
  deps: { db?: V4Db; walletDb?: V4Db; model?: AgentModel } = {},
): Promise<TranslateResult> {
  const db = deps.db ?? v4DbOf(ctx);
  const model = deps.model ?? parkedAgentModel;
  if (model === parkedAgentModel) return { ok: false, code: "parked" };
  const walletDb = deps.walletDb ?? (await serviceWalletDb());
  return translateProduct({
    db,
    walletDb,
    model,
    markupBp: () => shopMarkupBp(db, ctx.tenant.id),
    botId: ctx.tenant.id,
    productId,
  });
}

async function serviceWalletDb(): Promise<V4Db> {
  const { serviceDb } = await import("@/core/db/client.server");
  const { postgrestV4Db } = await import("@/v4/core/db");
  return postgrestV4Db(serviceDb() as unknown as Parameters<typeof postgrestV4Db>[0]);
}
