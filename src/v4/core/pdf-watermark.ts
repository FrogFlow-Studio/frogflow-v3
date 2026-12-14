import { serverFailure } from "@/lib/server-failure";
import type { V4Db } from "./db";

/**
 * Водяной знак на PDF (169), как v3 delivery.pdf_watermark: кабинет отдаёт
 * копию, где на каждой странице — имя покупателя и номер заказа.
 */
export async function pdfWatermark(db: V4Db, botId: string): Promise<boolean> {
  return (await db.call("pdf_watermark", { p_bot_id: botId }))[0]?.pdf_watermark === true;
}

export async function setPdfWatermark(
  db: V4Db,
  input: { botId: string; on: boolean },
): Promise<boolean> {
  const r = (await db.call("set_pdf_watermark", { p_bot_id: input.botId, p_on: input.on }))[0]
    ?.set_pdf_watermark;
  if (typeof r !== "boolean") throw serverFailure("v4.set_pdf_watermark: пустой ответ");
  return r;
}
