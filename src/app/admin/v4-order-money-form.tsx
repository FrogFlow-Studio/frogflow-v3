import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { v4CancelOrderFn, v4PayOrderFn, v4RefundOrderFn } from "@/app/admin/v4-orders.functions";
import { ErrorBox, useAction } from "@/app/ui";
import type { SellerOrderRefusal } from "@/v4/core/money/seller-actions";
import { panelT, type PanelKey } from "@/v4/screens/panel-texts";
import type { SellerLang } from "@/v4/screens/screens";

const REFUSAL: Record<SellerOrderRefusal, PanelKey> = {
  order_not_found: "omErrNotFound",
  already: "omErrAlready",
  reason_required: "omErrReason",
  refund_first: "omErrRefundFirst",
  amount_not_positive: "omErrAmount",
  nothing_due: "omErrNothingDue",
  exceeds_due: "omErrExceedsDue",
  refund_exceeds_paid: "omErrExceedsPaid",
  order_closed: "omErrClosed",
};

const toMinor = (s: string): number => {
  const n = Number(s.replace(",", ".").trim());
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};
const fromMinor = (m: number): string => (m > 0 ? String(m / 100) : "");
const newKey = () => crypto.randomUUID();

/**
 * Отмена, ручная оплата и возврат заказа v4 (как в v3). Это записи в книге:
 * деньги продавец возвращает сам, покупателю ничего не пишется. Ключ нажатия
 * один на попытку: двойной клик не запишет оплату или возврат дважды.
 */
export function V4OrderMoneyForm({
  orderId,
  lang,
  open,
  paidMinor,
  dueMinor,
}: {
  orderId: string;
  lang: SellerLang;
  open: boolean;
  paidMinor: number;
  dueMinor: number;
}) {
  const t = panelT(lang);
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [payAmount, setPayAmount] = useState(fromMinor(dueMinor));
  const [payNote, setPayNote] = useState("");
  const [refundAmount, setRefundAmount] = useState(fromMinor(paidMinor));
  const [restock, setRestock] = useState(true);
  const [payKey, setPayKey] = useState(newKey);
  const [refundKey, setRefundKey] = useState(newKey);
  const [note, setNote] = useState<string | null>(null);

  const cancel = useAction(async () => {
    const r = await v4CancelOrderFn({ data: { orderId, reason: reason.trim() } });
    setNote(t(r.ok ? "omCancelDone" : REFUSAL[r.code]));
    await router.invalidate();
  });
  const pay = useAction(async () => {
    const r = await v4PayOrderFn({
      data: {
        orderId,
        amountMinor: toMinor(payAmount),
        key: payKey,
        ...(payNote.trim() ? { note: payNote.trim() } : {}),
      },
    });
    if (r.ok) {
      setPayKey(newKey());
      setPayNote("");
      setNote(t(r.value.becamePaid ? "omPayDonePaid" : "omPayDone"));
    } else setNote(t(REFUSAL[r.code]));
    await router.invalidate();
  });
  const refund = useAction(async () => {
    const r = await v4RefundOrderFn({
      data: {
        orderId,
        amountMinor: toMinor(refundAmount),
        reason: reason.trim(),
        key: refundKey,
        restock,
      },
    });
    if (r.ok) {
      setRefundKey(newKey());
      setNote(t(r.value.restocked ? "omRefundDoneStock" : "omRefundDone"));
    } else setNote(t(REFUSAL[r.code]));
    await router.invalidate();
  });
  const busy = cancel.busy || pay.busy || refund.busy;
  const hasReason = reason.trim().length > 0;

  return (
    <details>
      <summary className="cursor-pointer text-muted">{t("omToggle")}</summary>
      <div className="mt-2 flex flex-col gap-2">
        <p className="text-muted">{t("omHint")}</p>
        {open && dueMinor > 0 ? (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void pay.run().catch(() => {});
            }}
          >
            <input
              className="input w-32"
              inputMode="decimal"
              aria-label={t("omAmount")}
              placeholder={t("omAmount")}
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
            />
            <input
              className="input max-w-xs"
              aria-label={t("omNote")}
              placeholder={t("omNote")}
              maxLength={500}
              value={payNote}
              onChange={(e) => setPayNote(e.target.value)}
            />
            <button
              type="submit"
              className="btn-secondary"
              disabled={busy || toMinor(payAmount) <= 0}
            >
              {t("omPay")}
            </button>
          </form>
        ) : null}
        <input
          className="input max-w-md"
          aria-label={t("omReason")}
          placeholder={t("omReason")}
          maxLength={500}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        {paidMinor > 0 ? (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void refund.run().catch(() => {});
            }}
          >
            <input
              className="input w-32"
              inputMode="decimal"
              aria-label={t("omAmount")}
              placeholder={t("omAmount")}
              value={refundAmount}
              onChange={(e) => setRefundAmount(e.target.value)}
            />
            <label className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={restock}
                onChange={(e) => setRestock(e.target.checked)}
              />
              {t("omRestock")}
            </label>
            <button
              type="submit"
              className="btn-secondary"
              disabled={busy || !hasReason || toMinor(refundAmount) <= 0}
            >
              {t("omRefund")}
            </button>
          </form>
        ) : null}
        {open && paidMinor <= 0 ? (
          <div>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy || !hasReason}
              onClick={() => void cancel.run().catch(() => {})}
            >
              {t("omCancel")}
            </button>
          </div>
        ) : null}
        <ErrorBox error={cancel.error ?? pay.error ?? refund.error} />
        {note ? (
          <span className="text-muted" role="status">
            {note}
          </span>
        ) : null}
      </div>
    </details>
  );
}
