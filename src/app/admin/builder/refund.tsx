import { useState } from "react";
import { refundBotPaymentFn } from "@/app/admin/builder-clients.functions";
import { ErrorBox, useAction } from "@/app/ui";
import { formatMoneyUi } from "@/core/money/money";
import type { Screen } from "./shared";

export interface Refundable {
  id: number;
  refund: { left: number; was: number; currency: string; stars: boolean };
}

/** Возврат: Звёзды отдаёт Telegram целиком, остальное продавец вернул сам и записывает сколько. */
export function RefundForm({
  s,
  row,
  onDone,
  onClose,
}: {
  s: Screen;
  row: Refundable;
  onDone: (note: string) => void;
  onClose: () => void;
}) {
  const { left, was, currency, stars } = row.refund;
  const [text, setText] = useState(String(left));
  const amount = Number(text.replace(/\s/g, "").replace(",", "."));
  const sum = formatMoneyUi(left, currency);
  const send = useAction(async () => {
    const r = await refundBotPaymentFn({ data: { id: row.id, amount, was } });
    onDone(s.t(r.stillRenews ? "builder.refund.renews" : "builder.refund.done"));
  });
  return (
    <section
      aria-label={s.t("builder.refund.title")}
      className="mb-3 rounded-lg border border-accent/40 p-3"
    >
      <h4 className="mb-1 text-sm font-medium">{s.t("builder.refund.title")}</h4>
      <p className="mb-3 text-sm text-muted">
        {stars ? s.t("builder.refund.stars", { sum }) : s.t("builder.refund.own")}
      </p>
      {stars ? null : (
        <label className="mb-3 block max-w-56">
          <span className="label">
            {s.t("builder.refund.sum")}, {currency}
          </span>
          <input
            className="input"
            inputMode="decimal"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
      )}
      <ErrorBox error={send.error} />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-primary"
          disabled={send.busy || !(amount > 0) || amount > left}
          onClick={() => void send.run().catch(() => {})}
        >
          {stars ? s.t("builder.refund.goStars", { sum }) : s.t("builder.refund.go")}
        </button>
        <button type="button" className="btn-ghost" onClick={onClose}>
          {s.t("common.cancel")}
        </button>
      </div>
    </section>
  );
}
