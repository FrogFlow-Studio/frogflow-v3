import { useRouter, useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { adminBadgesFn } from "@/app/admin/shop.functions";
import type { NavBadges } from "@/app/admin/nav-badges.server";
import { useLiveStamp } from "@/app/live-stamp";

/**
 * Страницы, чей список — то же число, что на пункте меню (и «Обзор» с блоком
 * «Ждёт вас»). Чат и поддержка обновляются сами, заказы — своим отпечатком.
 */
export const LIVE_LIST_PAGES = [
  "/admin/tasks",
  "/admin/tickets",
  "/admin/homework",
  "/admin/undelivered",
  "/admin/media",
] as const;

export function listPageShowsBadges(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, "") || "/";
  return path === "/admin" || LIVE_LIST_PAGES.some((p) => path === p || path.startsWith(`${p}/`));
}

/** Ключ для сравнения: меняется, только когда меняется какое-то число. */
export function badgesKey(b: NavBadges & { botId: string }): string {
  return JSON.stringify([
    b.botId,
    b.homeworkWaiting,
    b.consultantTasksOpen,
    b.consultantMediaDemands,
    b.chatUnread,
    b.ticketsOpen,
    b.newsUnread,
    b.supportUnread,
    b.undelivered,
    b.waitingFailed,
  ]);
}

/**
 * Числа меню без перезагрузки: раз в полминуты, пока вкладка видна. Вернёт
 * свежие числа поверх шапки или null, если шапка не старее последнего ответа.
 * Изменилось число, а открыт его список или «Обзор» — страница перечитывается.
 * Новые данные шапки (переход, перечитывание) сбрасывают живые числа: они
 * свежее.
 */
export function useLiveBadges(
  shop: { botId: string },
  intervalMs = 30_000,
): (NavBadges & { botId: string }) | null {
  const router = useRouter();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [live, setLive] = useState<(NavBadges & { botId: string }) | null>(null);
  useEffect(() => setLive(null), [shop]);
  useLiveStamp(
    () => adminBadgesFn(),
    badgesKey,
    async (b) => {
      // Ответ про другой магазин (переключили в другой вкладке) — не рисовать.
      if (b.botId !== shop.botId) return;
      setLive(b);
      if (listPageShowsBadges(pathname)) await router.invalidate();
    },
    intervalMs,
    shop.botId,
  );
  return live && live.botId === shop.botId ? live : null;
}
