import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState, type ChangeEvent } from "react";
import { v4WebOrderFn, v4WebProofFn } from "@/app/storefront/v4-order.functions";
import { useStorefrontLocale } from "@/app/storefront/locale";
import { formatMoneyUi } from "@/core/money/money";
import { intlLocale } from "@/app/i18n/admin";
import { ErrorBox, useAction } from "@/app/ui";
import { ORDER_PAGE_HEADERS } from "@/app/storefront/order-page-headers";
import { StorePageMissing } from "@/app/storefront/missing";

/**
 * Страница заказа сайта магазина v4 (вопрос 3, 13.12): номер, состояние, состав,
 * «Оплатить онлайн» (страница шлюзов v4), реквизиты перевода и чек файлом, после
 * оплаты — купленное в кабинете v4. Открывается по подписанной ссылке.
 */
export const Route = createFileRoute("/s/$slug/o4/$orderId")({
  validateSearch: (s: Record<string, unknown>): { t: string } => ({
    t: typeof s.t === "string" ? s.t.slice(0, 64) : "",
  }),
  // Ссылка на заказ — ключ к странице: не в поиск, не в Referer наружу, не в кэш.
  head: () => ({
    meta: [
      { name: "robots", content: "noindex,nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  headers: () => ORDER_PAGE_HEADERS,
  component: V4OrderPage,
  notFoundComponent: StorePageMissing,
});

type View = Awaited<ReturnType<typeof v4WebOrderFn>>;

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

function V4OrderPage() {
  const { slug, orderId } = Route.useParams();
  const { t: token } = Route.useSearch();
  const { t, locale } = useStorefrontLocale();
  const [view, setView] = useState<View | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [sent, setSent] = useState(false);
  const load = useCallback(() => {
    v4WebOrderFn({ data: { slug, orderId, t: token } })
      .then(setView)
      .catch(setLoadError);
  }, [slug, orderId, token]);
  useEffect(load, [load]);
  const proof = useAction(async (file: File) => {
    await v4WebProofFn({ data: { slug, orderId, t: token, data: await toBase64(file) } });
    setSent(true);
    load();
  });
  if (loadError) return <ErrorBox error={loadError} />;
  if (!view) return null;
  const open = view.state === "unpaid" || view.state === "partial";
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <h1 className="text-xl font-semibold">{t("order.title", { no: String(view.no) })}</h1>
      <p className="text-sm text-muted">
        {new Date(view.createdAt).toLocaleDateString(intlLocale(locale))} ·{" "}
        {t(`orders.status.${view.status}` as never) || view.status}
      </p>
      <ul className="divide-y divide-line rounded-md border border-line text-sm">
        {view.items.map((i, n) => (
          <li key={n} className="flex justify-between px-3 py-2">
            <span>{i.name}</span>
            <span className="text-muted">× {i.qty}</span>
          </li>
        ))}
      </ul>
      <p className="text-sm font-medium">
        {t("cart.total")}: {formatMoneyUi(view.total, view.currency)}
      </p>
      {(sent || view.receipt === "waiting") && (
        <p className="text-sm">{t("checkout.proof.review")}</p>
      )}
      {open && view.receipt === "rejected" && !sent && (
        <p className="text-sm text-danger">{t("order.receiptRejected")}</p>
      )}
      {open && (view.payUrl || view.transfer) && (
        <section className="space-y-3 rounded-md border border-line p-3">
          <h2 className="text-sm font-semibold">{t("order.pay")}</h2>
          <p className="text-sm">
            {t("order.amount", { sum: formatMoneyUi(view.due, view.currency) })}
          </p>
          {view.payUrl && (
            <a className="btn-primary block w-full text-center" href={view.payUrl}>
              {t("order.payOnline")}
            </a>
          )}
          {view.payUrl && view.transfer && (
            <h3 className="pt-2 text-sm font-medium">{t("order.payTransfer")}</h3>
          )}
          {view.transfer && (
            <>
              <p className="text-sm whitespace-pre-line">{view.transfer}</p>
              <div>
                <h3 className="text-sm font-medium">{t("order.proofTitle")}</h3>
                <p className="text-xs text-muted">{t("order.proofHint")}</p>
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  className="mt-2 block text-sm"
                  disabled={proof.busy}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => {
                    const f = e.currentTarget.files?.[0];
                    if (f) void proof.run(f).catch(() => {});
                    e.currentTarget.value = "";
                  }}
                />
                <ErrorBox error={proof.error} />
              </div>
            </>
          )}
        </section>
      )}
      {view.cabinetUrl && (
        <a className="btn-primary block w-full text-center" href={view.cabinetUrl}>
          {t("orders.cabinet")}
        </a>
      )}
      <p className="text-xs text-muted">{t("order.saveLink")}</p>
    </div>
  );
}
