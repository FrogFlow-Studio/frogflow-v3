import type { V4Db } from "./db";

/**
 * «Похожие материалы» (145, модуль winback), как в v3 (core/similar): через N дней
 * после выдачи заказа — текст продавца ({name}) и до трёх товаров кнопками: сначала
 * из связей «С этим берут» товаров заказа, потом товары тех же категорий (153), только
 * живые, в наличии и ещё не купленные. Ставит крон (queue_similar в tick).
 */
export type SimilarMaterials = { enabled: boolean; days: number; text: string };

export const SIMILAR_MAX_DAYS = 60;

/** Как в v3 по умолчанию: выключено, через 7 дней. */
export function defaultSimilarMaterials(): SimilarMaterials {
  return {
    enabled: false,
    days: 7,
    text: "{name}, к вашей покупке могут пригодиться похожие материалы:",
  };
}

export function validSimilarMaterials(c: SimilarMaterials): boolean {
  const t = c.text.trim().length;
  return (
    t >= 1 && t <= 1000 && Number.isInteger(c.days) && c.days >= 1 && c.days <= SIMILAR_MAX_DAYS
  );
}

function fromJson(v: unknown): SimilarMaterials | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  return { enabled: o.enabled === true, days: Number(o.days ?? 7), text: String(o.text ?? "") };
}

export async function similarMaterials(db: V4Db, botId: string): Promise<SimilarMaterials> {
  const v = (await db.call("similar_materials_settings", { p_bot_id: botId }))[0]
    ?.similar_materials_settings;
  return fromJson(v) ?? defaultSimilarMaterials();
}

export async function setSimilarMaterials(
  db: V4Db,
  botId: string,
  c: SimilarMaterials,
): Promise<{ ok: true; value: SimilarMaterials } | { ok: false; code: "similar_bad" }> {
  if (!validSimilarMaterials(c)) return { ok: false, code: "similar_bad" };
  const v = (
    await db.call("set_similar_materials", {
      p_bot_id: botId,
      p_enabled: c.enabled,
      p_days: c.days,
      p_text: c.text,
    })
  )[0]?.set_similar_materials;
  return { ok: true, value: fromJson(v) ?? c };
}
