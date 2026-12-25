import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { z } from "zod";
import { appsT, type AppsKey } from "@/app/builder-apps/i18n";
import { storeLayoutFn } from "@/app/builder-apps/store.functions";
import type { StoreProduct } from "@/app/builder-apps/store.server";

/**
 * Витрина «Своего бота»: приложение внутри чата. Гость собирает корзину, «Перейти к оформлению»
 * отдаёт её боту (Telegram.WebApp.sendData), а заказ оформляется в чате по ценам из таблицы.
 */
export const Route = createFileRoute("/app/$bot/store")({
  validateSearch: z.object({ lang: z.string().max(5).optional().catch(undefined) }),
  head: () => ({
    meta: [{ title: "Store" }, { name: "robots", content: "noindex" }],
    scripts: [{ src: "https://telegram.org/js/telegram-web-app.js" }],
  }),
  component: StorePage,
});

type WebApp = { initData: string; ready(): void; expand(): void; sendData(data: string): void };
const webApp = () => (globalThis as { Telegram?: { WebApp?: WebApp } }).Telegram?.WebApp ?? null;

const SIGN: Record<string, string> = { KZT: "₸", KGS: "сом", UZS: "so‘m", RUB: "₽", USD: "$" };
const MAX_LINES = 50;

function StorePage() {
  const { bot } = Route.useParams();
  const { lang } = Route.useSearch();
  const t = appsT(lang);
  const [products, setProducts] = useState<StoreProduct[] | null>(null);
  const [currency, setCurrency] = useState("KZT");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [problem, setProblem] = useState<AppsKey | null>(null);

  useEffect(() => {
    const app = webApp();
    if (!app?.initData) return void setProblem("outside");
    app.ready();
    app.expand();
    void storeLayoutFn({ data: { bot, initData: app.initData } })
      .then((r) => {
        if (!r.ok) return setProblem(r.reason === "busy" ? "busy" : "off");
        if (!r.products.length) return setProblem("storeEmpty");
        setProducts(r.products);
        setCurrency(r.currency);
      })
      .catch(() => setProblem("failed"));
  }, [bot]);

  const money = (n: number) =>
    `${n.toLocaleString("ru-RU").replace(/\u00a0/g, " ")} ${SIGN[currency] ?? currency}`;
  const change = (id: string, d: number) =>
    setCart((c) => {
      const qty = Math.max(0, Math.min(99, (c[id] ?? 0) + d));
      const next = { ...c, [id]: qty };
      if (!qty) delete next[id];
      return Object.keys(next).length > MAX_LINES ? c : next;
    });

  if (problem)
    return <main className="mx-auto max-w-md p-6 text-center text-sm">{t(problem)}</main>;
  if (!products) return <main className="p-6" aria-busy="true" />;
  const total = products.reduce((s, p) => s + p.price * (cart[p.id] ?? 0), 0);
  const lines = Object.entries(cart);
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-3 p-4 pb-24">
      <h1 className="text-lg font-semibold">{t("storeTitle")}</h1>
      {products.map((p) => {
        const qty = cart[p.id] ?? 0;
        return (
          <div key={p.id} className="flex gap-3 rounded-lg border border-line p-2">
            {p.photo && (
              <img src={p.photo} alt="" className="h-20 w-20 shrink-0 rounded-md object-cover" />
            )}
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="font-medium">{p.name}</div>
              {p.description && <div className="text-xs text-muted">{p.description}</div>}
              <div className="mt-auto flex items-center justify-between gap-2">
                <span className="text-sm font-semibold">{money(p.price)}</span>
                {qty ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className="btn-secondary h-8 w-8"
                      onClick={() => change(p.id, -1)}
                    >
                      −
                    </button>
                    <span className="w-6 text-center">{qty}</span>
                    <button
                      type="button"
                      className="btn-secondary h-8 w-8"
                      onClick={() => change(p.id, 1)}
                    >
                      +
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn-secondary h-8 px-3 text-sm"
                    onClick={() => change(p.id, 1)}
                  >
                    {t("storeAdd")}
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })}
      {lines.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 bg-surface p-3">
          <button
            type="button"
            className="btn-primary mx-auto block h-12 w-full max-w-md text-base"
            onClick={() =>
              webApp()?.sendData(JSON.stringify({ items: lines.map(([i, qty]) => ({ i, qty })) }))
            }
          >
            {t("storeDone", { sum: money(total) })}
          </button>
        </div>
      )}
    </main>
  );
}
