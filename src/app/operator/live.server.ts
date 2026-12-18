import { serviceDb } from "@/core/db/client.server";
import { isMissingTable } from "@/core/community/not-ready";
import { serverFailure } from "@/lib/server-failure";

/**
 * Отпечаток входящих оператора для живого обновления панели без Realtime:
 * заявки на подключение, лиды и открытые обращения поддержки — сколько их и
 * когда менялись последний раз. Три коротких чтения по индексам, не списки.
 * Страница спрашивает его раз в полминуты и перечитывается, только когда он
 * изменился.
 */
export type OperatorStamp = {
  pendingRequests: number;
  requestsLatest: string | null;
  leads: number;
  leadsLatest: string | null;
  supportOpen: number | null;
  supportLatest: string | null;
};

export async function operatorStamp(): Promise<OperatorStamp> {
  const db = serviceDb();
  const [reqCount, reqLast, leadCount, leadLast, supCount, supLast] = await Promise.all([
    db.from("module_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
    db
      .from("module_requests")
      .select("requested_at")
      .eq("status", "pending")
      .order("requested_at", { ascending: false })
      .limit(1),
    db.from("sales_leads").select("id", { count: "exact", head: true }),
    db.from("sales_leads").select("updated_at").order("updated_at", { ascending: false }).limit(1),
    db
      .from("platform_threads")
      .select("id", { count: "exact", head: true })
      .neq("status", "resolved"),
    db
      .from("platform_threads")
      .select("last_message_at")
      .neq("status", "resolved")
      .order("last_message_at", { ascending: false })
      .limit(1),
  ]);
  const error = reqCount.error ?? reqLast.error ?? leadCount.error ?? leadLast.error;
  if (error) throw serverFailure(`[operator] отпечаток входящих: ${error.message}`);
  // Поддержка может быть ещё не развёрнута — тогда без неё, а не сбой.
  const supError = supCount.error ?? supLast.error;
  if (supError && !isMissingTable(supError))
    throw serverFailure(`[operator] отпечаток поддержки: ${supError.message}`);
  const first = <T>(rows: unknown, key: keyof T): string | null =>
    ((rows as T[] | null)?.[0]?.[key] as string | undefined) ?? null;
  return {
    pendingRequests: reqCount.count ?? 0,
    requestsLatest: first<{ requested_at: string }>(reqLast.data, "requested_at"),
    leads: leadCount.count ?? 0,
    leadsLatest: first<{ updated_at: string }>(leadLast.data, "updated_at"),
    supportOpen: supError ? null : (supCount.count ?? 0),
    supportLatest: supError
      ? null
      : first<{ last_message_at: string }>(supLast.data, "last_message_at"),
  };
}
