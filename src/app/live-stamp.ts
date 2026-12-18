import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

/**
 * Живое обновление без Realtime: пока вкладка видна, раз в `intervalMs`
 * спросить у сервера маленький отпечаток данных и вызвать `onChange`, только
 * когда он изменился. Первый ответ лишь запоминается — данные страницы уже
 * свежие из загрузчика. Скрытая вкладка не спрашивает; вернулись на неё —
 * сразу сверка. Ошибка сети или сессии не роняет страницу: следующая попытка
 * через интервал. `key` — смена страницы или магазина: начать с чистого листа.
 */
export function useLiveStamp<T>(
  read: () => Promise<T>,
  toKey: (value: T) => string,
  onChange: (value: T) => unknown,
  intervalMs: number,
  key = "",
): void {
  const last = useRef<string | null>(null);
  // Свежие функции без перезапуска таймера на каждой отрисовке.
  const fns = useRef({ read, toKey, onChange });
  fns.current = { read, toKey, onChange };
  useEffect(() => {
    last.current = null;
    let busy = false;
    let alive = true;
    const tick = async () => {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const value = await fns.current.read();
        if (!alive) return;
        const next = fns.current.toKey(value);
        const changed = stampChanged(last.current, next);
        last.current = next;
        if (changed) await fns.current.onChange(value);
      } catch {
        // Сеть или сессия: следующая попытка через интервал.
      } finally {
        busy = false;
      }
    };
    void tick();
    const timer = setInterval(() => void tick(), intervalMs);
    const onVisible = () => {
      if (!document.hidden) void tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [intervalMs, key]);
}

/** Первый ответ только запоминается; дальше — любое отличие. */
export function stampChanged(prev: string | null, next: string): boolean {
  return prev !== null && prev !== next;
}

/**
 * Перечитать страницу раз в `intervalMs`, пока вкладка видна: для страниц без
 * своей метки (табло здоровья, покупатели, продления), где минута не срочно.
 */
export function useTimedRefresh(intervalMs = 60_000): void {
  const router = useRouter();
  useLiveStamp(
    async () => Math.floor(Date.now() / intervalMs),
    String,
    () => router.invalidate(),
    intervalMs,
  );
}
