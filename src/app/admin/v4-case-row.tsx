import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { v4CaseActionFn, v4ReplyFn } from "@/app/admin/v4-today.functions";
import { intlLocale } from "@/app/i18n/admin";
import { Badge, ErrorBox, useAction } from "@/app/ui";
import { canEdit, type AdminRole } from "@/core/auth/roles";
import type { Locale } from "@/core/i18n/locale";
import { isPanelAction, type PanelAction } from "@/v4/screens/actions";
import { panelT, type PanelKey } from "@/v4/screens/panel-texts";
import type { CaseCard, Light } from "@/v4/screens/screens";

const TONE: Record<Light, "danger" | "warn" | "ok"> = {
  red: "danger",
  yellow: "warn",
  green: "ok",
};

const DOT: Record<Light, string> = { red: "🔴", yellow: "🟡", green: "🟢" };

const OUTCOME_TEXT: Partial<Record<string, PanelKey>> = {
  already: "already",
  case_not_found: "already",
  nothing_due: "nothingDue",
  reason_required: "reasonRequired",
};

/** Дело магазина v4 с кнопками (чек, ответ покупателю, шаг заказа): «Сегодня» и «Разговоры». */
export function V4CaseRow({
  card,
  shop,
}: {
  card: CaseCard;
  shop: { locale: Locale; role: AdminRole };
}) {
  const t = panelT(shop.locale);
  const router = useRouter();
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async (action: PanelAction) => {
    let reason: string | undefined;
    if (action === "receipt_accept" && !confirm(t("confirmAccept"))) return;
    if (action === "receipt_reject") {
      reason = prompt(t("rejectReason"))?.trim() || undefined;
      if (!reason) return;
    }
    const r = await v4CaseActionFn({ data: { caseId: card.id, action, reason } });
    if (!r.ok) {
      const k = OUTCOME_TEXT[r.code];
      setNote(k ? t(k) : r.code);
    }
    await router.invalidate();
  });
  const buttons = [card.primary, card.secondary].filter((b) => isPanelAction(b.action));
  const fmt = (d: Date) =>
    new Date(d).toLocaleString(intlLocale(shop.locale), { dateStyle: "short", timeStyle: "short" });
  return (
    <div className="rounded-lg border border-line bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="font-medium">
            {DOT[card.light]} {card.title}
          </div>
          {card.subject ? <div className="text-sm text-muted">{card.subject}</div> : null}
        </div>
        {card.dueAt ? (
          <Badge tone={TONE[card.light]}>
            {t("due")}: {fmt(card.dueAt)}
          </Badge>
        ) : null}
      </div>
      {canEdit(shop.role) && card.primary.action === "reply_buyer" ? (
        <ReplyBox caseId={card.id} locale={shop.locale} />
      ) : null}
      {canEdit(shop.role) && buttons.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {buttons.map((b, i) => (
            <button
              key={b.action}
              type="button"
              disabled={act.busy}
              className={i === 0 ? "btn-primary" : "btn-secondary"}
              onClick={() => void act.run(b.action as PanelAction).catch(() => {})}
            >
              {b.label}
            </button>
          ))}
        </div>
      ) : null}
      {note ? <div className="mt-2 text-sm text-muted">{note}</div> : null}
      <ErrorBox error={act.error} />
    </div>
  );
}

function ReplyBox({ caseId, locale }: { caseId: string; locale: Locale }) {
  const t = panelT(locale);
  const router = useRouter();
  const [text, setText] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    const r = await v4ReplyFn({ data: { caseId, text } });
    if (!r.ok) setNote(r.code);
    else {
      setText("");
      setNote(t("saved"));
    }
    await router.invalidate();
  });
  return (
    <form
      className="mt-3 flex flex-wrap gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        void act.run().catch(() => {});
      }}
    >
      <input
        className="input min-w-0 flex-1"
        value={text}
        maxLength={4000}
        placeholder={t("deskReply")}
        onChange={(e) => setText(e.target.value)}
      />
      <button type="submit" className="btn-secondary" disabled={act.busy || !text.trim()}>
        {t("deskSend")}
      </button>
      {note ? <span className="text-sm text-muted">{note}</span> : null}
    </form>
  );
}
