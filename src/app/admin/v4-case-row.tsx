import { Link, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import {
  v4CaseActionFn,
  v4OfferToCaseFn,
  v4ReceiptLinkFn,
  v4ReplyFn,
} from "@/app/admin/v4-today.functions";
import { fillQuickReply } from "@/v4/seller/quick-replies";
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
  products,
  quick,
}: {
  card: CaseCard;
  shop: { locale: Locale; role: AdminRole };
  /** Активные товары: в разговоре можно отправить покупателю карточку с «Купить» (058). */
  products?: { id: string; title: string }[];
  /** Быстрые ответы (059): выбор подставляет текст в ответ покупателю. */
  quick?: { id: string; title: string; body: string }[];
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
  // Чек дела — сам файл (14.7): продавец смотрит его перед «Деньги пришли».
  const receipt = useAction(async () => {
    if (!card.receiptId) return;
    // Окно открываем сразу по нажатию: после ожидания браузер его заблокирует.
    const tab = window.open("about:blank", "_blank");
    if (tab) tab.opener = null;
    try {
      const r = await v4ReceiptLinkFn({ data: { receiptId: card.receiptId } });
      if (r.url && tab) tab.location.href = r.url;
      else if (r.url) window.open(r.url, "_blank", "noopener,noreferrer");
      else {
        tab?.close();
        setNote(t("receiptMissing"));
      }
    } catch (e) {
      tab?.close();
      throw e;
    }
  });
  const buttons = [card.primary, card.secondary].filter((b) => isPanelAction(b.action));
  // «Открыть заказ» — переход на «Заказы (v4)» с номером заказа дела (22.9).
  const open = [card.primary, card.secondary].find((b) => b.action === "open_order");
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
        <ReplyBox
          caseId={card.id}
          locale={shop.locale}
          quick={quick ?? []}
          buyerName={card.buyerName}
          orderNo={card.orderNo}
        />
      ) : null}
      {canEdit(shop.role) && card.primary.action === "reply_buyer" && products?.length ? (
        <OfferBox caseId={card.id} locale={shop.locale} products={products} />
      ) : null}
      {(canEdit(shop.role) && buttons.length > 0) ||
      (open && card.orderNo != null) ||
      card.receiptId ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {card.receiptId ? (
            <button
              type="button"
              disabled={receipt.busy}
              className="btn-secondary"
              onClick={() => void receipt.run().catch(() => {})}
            >
              {t("openReceipt")}
            </button>
          ) : null}
          {open && card.orderNo != null ? (
            <Link
              to="/admin/v4-orders"
              search={{ no: card.orderNo }}
              className={open === card.primary ? "btn-primary" : "btn-secondary"}
            >
              {open.label}
            </Link>
          ) : null}
          {(canEdit(shop.role) ? buttons : []).map((b, i) => (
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
      <ErrorBox error={act.error ?? receipt.error} />
    </div>
  );
}

function ReplyBox({
  caseId,
  locale,
  quick,
  buyerName,
  orderNo,
}: {
  caseId: string;
  locale: Locale;
  quick: { id: string; title: string; body: string }[];
  buyerName: string | null;
  orderNo: number | null;
}) {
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
      {quick.length ? (
        <select
          className="input"
          aria-label={t("quickPick")}
          value=""
          onChange={(e) => {
            const q = quick.find((x) => x.id === e.target.value);
            if (q) setText(fillQuickReply(q.body, { name: buyerName, orderNo }));
          }}
        >
          <option value="">{t("quickPick")}</option>
          {quick.map((q) => (
            <option key={q.id} value={q.id}>
              {q.title}
            </option>
          ))}
        </select>
      ) : null}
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

const OFFER_TEXT: Record<"closed" | "no_buyer" | "no_product", PanelKey> = {
  closed: "offerClosed",
  no_buyer: "offerClosed",
  no_product: "offerNoProduct",
};

function OfferBox({
  caseId,
  locale,
  products,
}: {
  caseId: string;
  locale: Locale;
  products: { id: string; title: string }[];
}) {
  const t = panelT(locale);
  const [productId, setProductId] = useState("");
  const [note, setNote] = useState<string | null>(null);
  // Один ключ на выбор: двойной клик — одна карточка; новый выбор — новый ключ.
  const [ref, setRef] = useState(() => crypto.randomUUID());
  const act = useAction(async () => {
    const r = await v4OfferToCaseFn({ data: { caseId, productId, ref } });
    setNote(t(r.ok ? "offerQueued" : OFFER_TEXT[r.code]));
  });
  return (
    <form
      className="mt-3 flex flex-wrap gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!productId) return;
        void act.run().catch(() => {});
      }}
    >
      <select
        className="input min-w-0 flex-1"
        aria-label={t("offerPick")}
        value={productId}
        onChange={(e) => {
          setProductId(e.target.value);
          setRef(crypto.randomUUID());
          setNote(null);
        }}
      >
        <option value="">{t("offerPick")}</option>
        {products.map((p) => (
          <option key={p.id} value={p.id}>
            {p.title}
          </option>
        ))}
      </select>
      <button type="submit" className="btn-secondary" disabled={act.busy || !productId}>
        {t("offerSend")}
      </button>
      {note ? <span className="text-sm text-muted">{note}</span> : null}
      <ErrorBox error={act.error} />
    </form>
  );
}
