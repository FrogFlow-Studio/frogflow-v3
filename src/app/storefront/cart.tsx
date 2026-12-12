import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { mergeCartLines } from "./cart-merge";
import { captureLaunchParams, pickInitData } from "./tg-init-data";

/**
 * Корзина витрины: в браузере покупателя, по магазину. В Mini App магазина на v4
 * она общая с чатом (115): та же строка в базе, кнопка «Корзина» в чате видит те же
 * товары, второе устройство — тоже. Запись условная по версии: другое окно не затирается.
 */
export type CartLine = {
  productId: string;
  variantId: string | null;
  name: string;
  price: number;
  currency: string;
  image: string | null;
  qty: number;
  kind: "digital" | "physical";
};

type CartApi = {
  lines: CartLine[];
  count: number;
  total: number;
  currency: string;
  add: (line: Omit<CartLine, "qty">, qty?: number) => "ok" | "mixed";
  setQty: (productId: string, variantId: string | null, qty: number) => void;
  /** Несколько позиций сразу (повтор заказа): какие легли и какие не подошли по виду. */
  addMany: (incoming: CartLine[]) => { added: CartLine[]; mixed: CartLine[] };
  clear: () => void;
};

const Ctx = createContext<CartApi | null>(null);

export function CartProvider({ slug, children }: { slug: string; children: ReactNode }) {
  const key = `ff-cart-${slug}`;
  const [lines, setLines] = useState<CartLine[]>([]);
  const wa = useTelegramWebApp();
  /** Версия общей корзины; null — корзина только в браузере. */
  const shared = useRef<number | null>(null);
  /** Записи по очереди: каждая со свежей версией предыдущей. */
  const queue = useRef<Promise<void>>(Promise.resolve());
  const keep = useCallback(
    (next: CartLine[]) => {
      setLines(next);
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* приватный режим */
      }
    },
    [key],
  );
  const push = useCallback(
    (next: CartLine[], initData: string) => {
      queue.current = queue.current.then(async () => {
        const rev = shared.current;
        if (rev === null) return;
        try {
          const { storeCartSaveFn } = await import("./shop-order.functions");
          const r = await storeCartSaveFn({ data: { slug, initData, lines: next, rev } });
          if (!r.shared) shared.current = null;
          else if (r.saved) shared.current = r.rev;
          else {
            // Корзину поменяли в другом окне или в чате: показываем её, свою не навязываем.
            shared.current = r.rev;
            keep(r.lines as CartLine[]);
          }
        } catch {
          /* сеть: корзина в браузере остаётся, следующая запись попробует снова */
        }
      });
    },
    [slug, keep],
  );
  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) setLines(JSON.parse(raw) as CartLine[]);
    } catch {
      /* пусто */
    }
  }, [key]);
  const initData = wa?.initData ?? "";
  useEffect(() => {
    if (!initData) return;
    let alive = true;
    void (async () => {
      try {
        const { storeCartFn } = await import("./shop-order.functions");
        const r = await storeCartFn({ data: { slug, initData } });
        if (!alive || !r.shared) return;
        shared.current = r.rev;
        let local: CartLine[] = [];
        try {
          local = JSON.parse(localStorage.getItem(key) ?? "[]") as CartLine[];
        } catch {
          local = [];
        }
        // Общей корзины ещё не было — кладём в неё то, что собрано в этом браузере.
        if (r.rev === 0 && local.length) push(local, initData);
        else keep(r.lines as CartLine[]);
      } catch {
        /* магазин не на v4 или сеть: корзина в браузере */
      }
    })();
    return () => {
      alive = false;
    };
  }, [initData, slug, key, keep, push]);
  const persist = useCallback(
    (next: CartLine[]) => {
      keep(next);
      if (initData && shared.current !== null) push(next, initData);
    },
    [keep, push, initData],
  );
  const api = useMemo<CartApi>(() => {
    const total = lines.reduce((s, l) => s + l.price * l.qty, 0);
    return {
      lines,
      count: lines.reduce((s, l) => s + l.qty, 0),
      total,
      currency: lines[0]?.currency ?? "KZT",
      add: (line, qty = 1) => {
        if (lines.some((l) => l.kind !== line.kind)) return "mixed";
        const i = lines.findIndex(
          (l) => l.productId === line.productId && l.variantId === line.variantId,
        );
        if (i >= 0) {
          const next = lines.slice();
          next[i] = {
            ...next[i]!,
            qty: line.kind === "digital" ? 1 : Math.min(99, next[i]!.qty + qty),
          };
          persist(next);
        } else persist([...lines, { ...line, qty: line.kind === "digital" ? 1 : qty }]);
        return "ok";
      },
      setQty: (productId, variantId, qty) => {
        persist(
          qty <= 0
            ? lines.filter((l) => !(l.productId === productId && l.variantId === variantId))
            : lines.map((l) =>
                l.productId === productId && l.variantId === variantId
                  ? { ...l, qty: Math.min(99, qty) }
                  : l,
              ),
        );
      },
      addMany: (incoming) => {
        const r = mergeCartLines(lines, incoming);
        if (r.added.length) persist(r.lines);
        return { added: r.added, mixed: r.mixed };
      },
      clear: () => persist([]),
    };
  }, [lines, persist]);
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useCart(): CartApi {
  const c = useContext(Ctx);
  if (!c) throw new Error("useCart вне CartProvider");
  return c;
}

/** Telegram Mini App: объект появляется только внутри Telegram. */
export type TgWebApp = {
  initData: string;
  close: () => void;
  openTelegramLink: (url: string) => void;
  expand?: () => void;
  ready?: () => void;
  colorScheme?: "light" | "dark";
  /** Кнопка «Назад» в шапке Mini App (app/storefront/telegram-back). */
  BackButton?: {
    show: () => void;
    hide: () => void;
    onClick: (cb: () => void) => void;
    offClick: (cb: () => void) => void;
  };
  /** Нижняя кнопка действия Mini App (app/storefront/telegram-main). */
  MainButton?: {
    setText: (text: string) => void;
    show: () => void;
    hide: () => void;
    onClick: (cb: () => void) => void;
    offClick: (cb: () => void) => void;
  };
};

export function useTelegramWebApp(): TgWebApp | null {
  const [wa, setWa] = useState<TgWebApp | null>(null);
  useEffect(() => {
    // Параметры запуска — сразу, пока адрес не сменился и SDK мог не успеть.
    const captured = captureLaunchParams(window.location, window.sessionStorage);
    let tries = 0;
    const attach = (): boolean => {
      const w = (window as unknown as { Telegram?: { WebApp?: TgWebApp } }).Telegram?.WebApp;
      const initData = pickInitData({ sdk: w?.initData, captured });
      if (!initData) return false;
      if (w?.initData) {
        setWa(w);
        w.ready?.();
        w.expand?.();
        if (w.colorScheme === "dark") document.documentElement.classList.add("dark");
        return true;
      }
      // SDK ещё грузится: ждём его, а initData из параметров запуска годится для сервера сразу.
      if (w || tries >= 30) {
        setWa({
          initData,
          close: () => w?.close?.(),
          openTelegramLink: (url) =>
            w?.openTelegramLink ? w.openTelegramLink(url) : window.open(url),
        });
        return true;
      }
      return false;
    };
    if (attach()) return;
    const timer = setInterval(() => {
      tries++;
      if (attach() || tries >= 30) clearInterval(timer);
    }, 100);
    return () => clearInterval(timer);
  }, []);
  return wa;
}
