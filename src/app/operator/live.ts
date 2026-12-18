import { useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { operatorStampFn } from "@/app/operator/platform.functions";
import type { OperatorStamp } from "@/app/operator/live.server";
import { useLiveStamp } from "@/app/live-stamp";

/** Страницы оператора, чьи списки — это входящие из отпечатка. */
export function operatorPageIsLive(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, "") || "/";
  return ["/operator", "/operator/requests", "/operator/leads"].includes(path);
}

export function operatorStampKey(s: OperatorStamp): string {
  return JSON.stringify([
    s.pendingRequests,
    s.requestsLatest,
    s.leads,
    s.leadsLatest,
    s.supportOpen,
    s.supportLatest,
  ]);
}

/**
 * Входящие оператора без перезагрузки: раз в полминуты, пока вкладка видна.
 * Новая заявка, лид или обращение — число на «Входящих» меняется сразу, а
 * обзор, заявки и лиды перечитываются, если открыты. Вернёт свежее число
 * заявок или null, пока ответа не было.
 */
export function useLiveOperator(
  pathname: string,
  fromContext: unknown,
  intervalMs = 30_000,
): number | null {
  const router = useRouter();
  const [pending, setPending] = useState<number | null>(null);
  // Шапка перечитана (переход, действие) — её число свежее живого.
  useEffect(() => setPending(null), [fromContext]);
  useLiveStamp(
    () => operatorStampFn(),
    operatorStampKey,
    async (s) => {
      setPending(s.pendingRequests);
      if (operatorPageIsLive(pathname)) await router.invalidate();
    },
    intervalMs,
  );
  return pending;
}

/** Табло здоровья: перечитать раз в минуту, пока вкладка видна. */
export function useTimedRefresh(intervalMs = 60_000): void {
  const router = useRouter();
  useLiveStamp(
    async () => Math.floor(Date.now() / intervalMs),
    String,
    () => router.invalidate(),
    intervalMs,
  );
}
