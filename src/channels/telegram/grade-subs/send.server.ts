import type { TelegramApi, TgResult } from "../api";
import { rejectedForSure } from "../api";
import { DELIVERY_BUDGET_MS, telegramMaterialSender } from "../deliver";
import { escapeHtml, type Msg } from "../copy";
import type { OrderItemRow } from "@/core/orders/order-model";
import {
  cachedFile,
  forgetFile,
  rememberFile,
  type CachedFile,
  type WeekMaterials,
} from "@/core/grade-subs/store.server";
import { isIssuedUploadKey } from "@/core/storage/upload";
import { isPdfMaterial, type WatermarkBuyer } from "@/core/delivery/watermark";
import { stampGradePdf } from "@/core/delivery/watermark.server";
import type { TenantContext } from "@/core/tenant/resolve.server";

export type GradeWatermark = { buyer: WatermarkBuyer; orderNo: number | null };

type Sent = {
  message_id?: number;
  document?: { file_id?: string };
  photo?: { file_id?: string }[];
};

/** file_id из ответа Telegram на отправку файла (документ или фото). */
export function sentFile(r: TgResult): CachedFile | null {
  if (!r.ok || !r.result || typeof r.result !== "object") return null;
  const m = r.result as Sent;
  if (m.document?.file_id) return { id: m.document.file_id, kind: "document" };
  const photo = Array.isArray(m.photo) ? m.photo.at(-1)?.file_id : undefined;
  return photo ? { id: photo, kind: "photo" } : null;
}

/**
 * Клиент Telegram, который добавляет к каждой отправке protect_content (если
 * продавец запретил пересылку) и запоминает file_id отправленного файла.
 */
function wrapApi(api: TelegramApi, protect: boolean, seen: (f: CachedFile) => void): TelegramApi {
  const extra = protect ? { protect_content: true } : {};
  return {
    ...api,
    call: async (method, payload) => {
      const r = await api.call(method, { ...(payload as object), ...extra });
      const f = sentFile(r);
      if (f) seen(f);
      return r as never;
    },
    upload: api.upload
      ? async (method, fields, file, opts) => {
          const r = await api.upload!(
            method,
            protect ? { ...fields, protect_content: "true" } : fields,
            file,
            opts,
          );
          const f = sentFile(r);
          if (f) seen(f);
          return r;
        }
      : undefined,
  };
}

/**
 * Файлы и ссылки одной недели предмета. Файл, который этот бот уже
 * отправлял, уходит по file_id: без трафика хранилища и без повторной
 * загрузки (Telegram отдаёт копию сам). Первый раз — тем же путём, что
 * выдача заказа (документ по ссылке, иначе файлом, иначе ссылкой на 7
 * дней), и file_id запоминается. Не принятый Telegram file_id (бота сменили)
 * забываем и шлём заново; обрыв — не повторяем: файл мог дойти.
 */
export async function sendWeekMaterials(
  ctx: TenantContext,
  api: TelegramApi,
  chatId: number,
  m: Msg,
  title: string,
  mats: WeekMaterials,
  protect: boolean,
  budgetMs = DELIVERY_BUDGET_MS,
  watermark: GradeWatermark | null = null,
): Promise<"sent" | "failed"> {
  const deadline = Date.now() + budgetMs;
  const item = { name_snapshot: title } as OrderItemRow;
  const extra = protect ? { protect_content: true } : {};
  let ok = true;
  // Только файлы своего магазина: чужой ключ хранилища не отдаём, даже если он записан.
  const files = mats.files.filter((f) => isIssuedUploadKey(ctx.tenant.id, f.path));
  for (let i = 0; i < files.length; i++) {
    const f = files[i]!;
    const stampThis = Boolean(watermark && isPdfMaterial({ path: f.path, name: f.name }));
    let sendPath = f.path;
    if (stampThis && watermark) {
      const stamped = await stampGradePdf(ctx, watermark.buyer, watermark.orderNo, f.path);
      if (stamped) sendPath = stamped;
    } else {
      const known = await cachedFile(ctx, f.path);
      if (known) {
        const r = await api.call(known.kind === "photo" ? "sendPhoto" : "sendDocument", {
          chat_id: chatId,
          [known.kind]: known.id,
          caption: title,
          ...extra,
        });
        if (r.ok) continue;
        if (!rejectedForSure(r)) {
          ok = false;
          continue;
        }
        await forgetFile(ctx, f.path);
      }
    }
    let got: CachedFile | null = null;
    const send = telegramMaterialSender(
      wrapApi(api, protect, (x) => (got = x)),
      chatId,
      m,
      Math.max(0, deadline - Date.now()),
    );
    const r = await send(item, [{ path: sendPath, name: f.name, url: null }]);
    if (r !== "sent") ok = false;
    // Персональные копии с водяным знаком не кэшируем в общий file_id.
    if (got && !stampThis) await rememberFile(ctx, f.path, got);
  }
  if (mats.links.length) {
    // Ссылки (видео, тесты) — одним сообщением, по кнопке на ссылку: «скачать файл» тут неправда.
    const r = await api.call("sendMessage", {
      chat_id: chatId,
      text: `🔗 <b>${escapeHtml(title)}</b>`,
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: mats.links.map((l) => [{ text: l.title.slice(0, 60), url: l.url }]),
      },
      ...extra,
    });
    if (!r.ok) ok = false;
  }
  return ok ? "sent" : "failed";
}
