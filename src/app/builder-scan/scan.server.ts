import { parseTicketQr } from "@/core/builder/engine/blocks/ticket";
import { builderDb } from "@/core/builder/db";
import { shopAdminIds } from "@/core/notify/recipients";
import { validateInitData } from "@/core/storefront/init-data";
import { servedByV2 } from "@/core/tenant/directory";
import type { TenantContext } from "@/core/tenant/resolve.server";
import { serverFailure } from "@/lib/server-failure";

/**
 * Сканер билетов «Своего бота»: контролёр на входе открывает приложение в чате бота, наводит
 * камеру на QR гостя, и билет гасится. Пускает только администраторов магазина (тот же список,
 * что получает записки бота), по подписи Telegram. Один билет проходит один раз: отметку
 * ставит условное обновление по статусу, выигравший пускает гостя.
 */
export type ScanResult =
  | { result: "ok"; number: string; event: string; holder: string }
  | { result: "used"; number: string; event: string; holder: string; usedAt: string }
  | { result: "unknown" };

export type ScanAccess =
  | { ok: true; by: string; lang: string | undefined }
  | { ok: false; reason: "off" | "auth" | "expired" | "staff" };

/** Кто сканирует: подпись Telegram этим ботом и место в списке администраторов магазина. */
export async function scanAccess(ctx: TenantContext, initData: string): Promise<ScanAccess> {
  if (
    !servedByV2(ctx.tenant) ||
    !ctx.tenant.settings.builder_on ||
    !ctx.tenant.settings.builder?.live_version ||
    !ctx.tenant.telegramTokenEnc
  )
    return { ok: false, reason: "off" };
  // Смена у входа длится часами: подпись живёт 12 часов, потом приложение надо открыть заново.
  const v = validateInitData(initData, ctx.secrets.telegramToken(), 12 * 3600);
  if (!v.ok) return { ok: false, reason: v.reason === "expired" ? "expired" : "auth" };
  if (!(await shopAdminIds(ctx)).includes(String(v.user.id))) return { ok: false, reason: "staff" };
  return { ok: true, by: String(v.user.id), lang: v.user.language_code };
}

type Ticket = { id: number; data: Record<string, unknown> };

const str = (v: unknown) => (typeof v === "string" ? v : "");

export async function scanTicket(ctx: TenantContext, qr: string, by: string, now = new Date()) {
  const code = parseTicketQr(qr);
  if (!code) return { result: "unknown" } satisfies ScanResult;
  const db = builderDb(ctx.db);
  const { data, error } = await db
    .from("records")
    .select("id, data")
    .eq("bot_id", ctx.tenant.id)
    .eq("data->>id", code)
    .not("data->>number", "is", null)
    .order("id")
    .limit(2);
  if (error) throw serverFailure(`Сканер билетов: ${error.message}`);
  const rows = data as Ticket[];
  // Код из 20 случайных знаков: двух одинаковых не бывает, а если вдруг — не пускаем вслепую.
  if (rows.length !== 1) return { result: "unknown" } satisfies ScanResult;
  const row = rows[0]!;
  const about = {
    number: str(row.data.number),
    event: str(row.data.event),
    holder: str(row.data.holder),
  };
  if (row.data.status === "valid") {
    const usedAt = now.toISOString();
    const won = await db
      .from("records")
      .update({ data: { ...row.data, status: "used", used_at: usedAt, used_by: by } })
      .eq("bot_id", ctx.tenant.id)
      .eq("id", row.id)
      .eq("data->>status", "valid")
      .select("id");
    if (won.error) throw serverFailure(`Сканер билетов, отметка: ${won.error.message}`);
    if (won.data.length === 1) return { result: "ok", ...about } satisfies ScanResult;
  }
  // Билет уже погасили (до нас или только что, другим телефоном у второго входа).
  const again = await db
    .from("records")
    .select("data")
    .eq("bot_id", ctx.tenant.id)
    .eq("id", row.id)
    .maybeSingle();
  if (again.error) throw serverFailure(`Сканер билетов, повтор: ${again.error.message}`);
  const d = (again.data?.data ?? row.data) as Record<string, unknown>;
  if (d.status !== "used") return { result: "unknown" } satisfies ScanResult;
  return { result: "used", ...about, usedAt: str(d.used_at) } satisfies ScanResult;
}
