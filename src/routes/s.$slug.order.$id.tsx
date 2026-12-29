import { createFileRoute, useLoaderData } from "@tanstack/react-router";
import { useCallback, useEffect, useState, type ChangeEvent } from "react";
import {
  webCardPayFn,
  webOrderFn,
  webOrderReorderFn,
  webProofFn,
  webStripePayFn,
  webProdamusPayFn,
  webPickLanguageFn,
} from "@/app/storefront/checkout.functions";
import { useStorefrontLocale } from "@/app/storefront/locale";
import { ReorderButton } from "@/app/storefront/reorder";
import { TgLoginBox, useTgLogin } from "@/app/storefront/tg-login";
import { linkWebOrderFn, webOrderLinkStateFn } from "@/app/storefront/tg-login.functions";
import { formatMoneyUi } from "@/core/money/money";
import { intlLocale, isLocale, localeNames } from "@/core/i18n/locale";
import { isoToDisplay } from "@/core/fulfillment/pure";
import { orderSteps } from "@/core/storefront/order-steps";
import { ErrorBox, useAction } from "@/app/ui";
import type { StorefrontKey } from "@/app/i18n/storefront";
import { rememberOrderToken, savedOrderToken } from "@/app/storefront/order-token";
import { ORDER_PAGE_HEADERS } from "@/app/storefront/order-page-headers";
import { ORDER_PAGE_POLL_MS, orderStatusWaits } from "@/core/storefront/order-page-live";
import { StorePageMissing } from "@/app/storefront/missing";

export const Route = createFileRoute("/s/$slug/order/$id")({
  validateSearch: (s: Record<string, unknown>): { t: string } => ({
    t: typeof s.t === "string" ? s.t.slice(0, 64) : "",
  }),
  // Ссылка на заказ — ключ к странице: не в поиск, не в Referer наружу (оплата, отслеживание), не в кэш.
  head: () => ({
    meta: [
      { name: "robots", content: "noindex,nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  headers: () => ORDER_PAGE_HEADERS,
  component: OrderPage,
  notFoundComponent: StorePageMissing,
});

type View = Awaited<ReturnType<typeof webOrderFn>>;

const PROOF_NOTE: Record<string, StorefrontKey> = {
  retry: "checkout.proof.retry",
  paymentFailed: "checkout.proof.paymentFailed",
  review: "checkout.proof.review",
  delivered: "checkout.proof.delivered",
  balance: "checkout.proof.balance",
};

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

/** Страница заказа с сайта: открывается по подписанной ссылке из оформления и письма. */
function OrderPage() {
  const { slug, id } = Route.useParams();
  const { t: fromUrl } = Route.useSearch();
  const [token, setToken] = useState(fromUrl);
  const [noLink, setNoLink] = useState(false);
  useEffect(() => {
    if (fromUrl) rememberOrderToken(slug, id, fromUrl);
    else {
      const saved = savedOrderToken(slug, id);
      setToken(saved);
      setNoLink(!saved);
    }
  }, [slug, id, fromUrl]);
  const { t, locale } = useStorefrontLocale();
  const shop = useLoaderData({ from: "/s/$slug" });
  const login = useTgLogin(slug);
  const [view, setView] = useState<View | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [note, setNote] = useState<StorefrontKey | null>(null);
  const ref = { slug, id: Number(id), t: token };
  const load = useCallback(() => {
    if (!token) return;
    webOrderFn({ data: { slug, id: Number(id), t: token } })
      .then(setView)
      .catch(setLoadError);
  }, [slug, id, token]);
  useEffect(load, [load]);
  // Пока чек на проверке или шлюз не подтвердил оплату, страница сама перечитывает
  // уже записанный статус. Скрытая вкладка не спрашивает. «Оплачено» здесь не пишется.
  const waiting = view ? orderStatusWaits(view.status) : false;
  useEffect(() => {
    if (!waiting || !token) return;
    let alive = true;
    const tick = () => {
      if (document.hidden) return;
      webOrderFn({ data: { slug, id: Number(id), t: token } })
        .then((next) => {
          if (alive) setView(next);
        })
        .catch(() => {});
    };
    const timer = setInterval(tick, ORDER_PAGE_POLL_MS);
    const onVisible = () => {
      if (!document.hidden) tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [waiting, token, slug, id]);
  const proof = useAction(async (file: File) => {
    const r = await webProofFn({
      data: { ...ref, mime: file.type || "application/octet-stream", data: await toBase64(file) },
    });
    if (r.ok)
      setNote(
        PROOF_NOTE[r.result === "retry" && r.paymentFailed ? "paymentFailed" : r.result] ?? null,
      );
    load();
  });
  // Привязка к Telegram: только вошедшему и только по подписанной ссылке этого заказа.
  const me = Boolean(login.state?.me);
  const [linkState, setLinkState] = useState<"linked" | "linkable" | null>(null);
  useEffect(() => {
    if (!token || !me) return setLinkState(null);
    webOrderLinkStateFn({ data: { slug, id: Number(id), t: token } })
      .then((r) => setLinkState(r.state))
      .catch(() => setLinkState(null));
  }, [slug, id, token, me]);
  const link = useAction(async () => {
    await linkWebOrderFn({ data: ref });
    setLinkState("linked");
  });
  const card = useAction(async () => {
    const r = await webCardPayFn({ data: ref });
    window.location.assign(r.url);
  });
  const abroad = useAction(async () => {
    const r = await webStripePayFn({ data: ref });
    window.location.assign(r.url);
  });
  const russia = useAction(async () => {
    const r = await webProdamusPayFn({ data: ref });
    window.location.assign(r.url);
  });
  if (noLink) return <p className="text-sm text-muted">{t("order.noLink")}</p>;
  if (loadError) return <ErrorBox error={loadError} />;
  if (!view) return <p className="text-sm text-muted">…</p>;
  const steps = orderSteps(
    view.status,
    view.fulfillment !== null,
    view.fulfillment?.type === "delivery",
  );
  const awaiting = view.status === "awaiting_payment";
  const checking = view.status === "awaiting_confirmation";
  return (
    <div className="mx-auto max-w-xl space-y-5">
      <div>
        <h1 className="text-xl font-semibold">{t("order.title", { no: view.no })}</h1>
        <p className="mt-1 text-sm text-muted">
          {t(`orders.status.${view.status}` as StorefrontKey)}
        </p>
        <p className="mt-2 text-xs text-muted">{t("order.saveLink")}</p>
      </div>
      {steps.length > 0 && (
        <ol className="flex gap-2 text-xs" aria-label={t("order.steps")}>
          {steps.map((s) => (
            <li
              key={s.key}
              aria-current={s.state === "current" ? "step" : undefined}
              className={`flex-1 rounded-md border px-2 py-2 text-center ${
                s.state === "done"
                  ? "border-ok bg-ok/10 text-ok"
                  : s.state === "current"
                    ? "border-accent bg-accent/10 font-semibold text-accent"
                    : "border-line text-muted"
              }`}
            >
              {s.state === "done" ? "✓ " : ""}
              {t(`order.step.${s.key}` as StorefrontKey)}
            </li>
          ))}
        </ol>
      )}
      <ul className="divide-y divide-line text-sm">
        {view.items.map((i, n) => (
          <li key={n} className="flex justify-between gap-3 py-2">
            <span className="truncate">
              {i.name}
              {i.qty > 1 ? ` × ${i.qty}` : ""}
            </span>
            <span className="tabular-nums">{formatMoneyUi(i.price * i.qty, view.currency)}</span>
          </li>
        ))}
      </ul>
      <ReorderButton slug={slug} plan={() => webOrderReorderFn({ data: ref })} />
      {shop.contactLink && (
        <a
          className="btn-secondary w-full text-center"
          href={shop.contactLink}
          target="_blank"
          rel="noreferrer"
        >
          {t("order.writeShop")}
        </a>
      )}
      {view.preorder && (
        <p className="text-sm text-muted">
          {view.preorder.from
            ? t("order.preorder", {
                date: new Date(`${view.preorder.from}T12:00:00`).toLocaleDateString(
                  intlLocale(locale),
                  { day: "numeric", month: "long", year: "numeric" },
                ),
              })
            : t("order.preorderNoDate")}
        </p>
      )}
      {view.discount > 0 && (
        <div className="space-y-1 text-sm">
          <div className="flex justify-between gap-3">
            <span>{t("order.discount")}</span>
            <span className="tabular-nums">−{formatMoneyUi(view.discount, view.currency)}</span>
          </div>
          <div className="flex justify-between gap-3 font-semibold">
            <span>{t("cart.total")}</span>
            <span className="tabular-nums">{formatMoneyUi(view.total, view.currency)}</span>
          </div>
        </div>
      )}
      {view.fulfillment?.type && (
        <p className="text-sm">
          {t(view.fulfillment.type === "delivery" ? "order.deliveryOn" : "order.pickupOn", {
            date: view.fulfillment.date ? isoToDisplay(view.fulfillment.date) : "—",
          })}
          {view.fulfillment.zone ? ` · ${view.fulfillment.zone}` : ""}
          {view.fulfillment.address ? ` · ${view.fulfillment.address}` : ""}
        </p>
      )}
      {view.courier && (
        <p className="rounded-md bg-surface-2 px-3 py-2 text-sm">
          🚚{" "}
          {t("order.courier", {
            provider: t(`order.courier.${view.courier.provider}` as StorefrontKey),
          })}
          {view.courier.trackUrl && (
            <>
              {" · "}
              <a
                className="underline"
                href={view.courier.trackUrl}
                target="_blank"
                rel="noreferrer"
              >
                {t("order.courierTrack")}
              </a>
            </>
          )}
        </p>
      )}
      {view.tracking && (
        <p className="rounded-md bg-surface-2 px-3 py-2 text-sm">
          📦 {t("order.tracking", { number: view.tracking.number ?? "—" })}
          {view.tracking.url && (
            <>
              {" · "}
              <a className="underline" href={view.tracking.url} target="_blank" rel="noreferrer">
                {t("order.courierTrack")}
              </a>
            </>
          )}
        </p>
      )}
      {note && <p className="rounded-md bg-surface-2 px-3 py-2 text-sm">{t(note)}</p>}
      {awaiting && view.kaspiInvoice && (
        <p className="rounded-md bg-surface-2 px-3 py-2 text-sm" data-testid="order-kaspi-invoice">
          {t("order.kaspiInvoice", {
            sum: formatMoneyUi(view.due, view.currency),
            phone: view.kaspiInvoice.phone,
          })}
        </p>
      )}
      {awaiting && view.payment && (
        <PayBox
          title={t("order.pay")}
          due={view.due}
          currency={view.currency}
          hint={view.due < view.total ? t("order.depositHint") : null}
          payment={view.payment}
          card={card}
          abroad={abroad}
          russia={russia}
          proof={proof}
        />
      )}
      {view.balance && (
        <PayBox
          title={t("order.balanceTitle")}
          due={view.balance.due}
          currency={view.currency}
          hint={t("order.balancePaid", {
            paid: formatMoneyUi(view.balance.paid, view.currency),
            total: formatMoneyUi(view.total, view.currency),
          })}
          payment={view.balance}
          card={card}
          proof={proof}
        />
      )}
      {view.balancePending && !note && (
        <p className="rounded-md bg-surface-2 px-3 py-2 text-sm">{t("order.balancePending")}</p>
      )}
      {checking && !note && (
        <p className="rounded-md bg-surface-2 px-3 py-2 text-sm">
          {t(
            view.gift
              ? "order.gift.waiting"
              : !view.fulfillment
                ? "order.waiting"
                : view.proof
                  ? "order.waitingPhysical"
                  : "order.waitingSeller",
          )}
        </p>
      )}
      {view.gift?.code && (
        <section className="card space-y-2 p-5">
          <h2 className="font-semibold">{t("order.gift.title")}</h2>
          <p className="text-sm">
            {t("order.gift.amount", { sum: formatMoneyUi(view.gift.amount, view.gift.currency) })}
          </p>
          <p className="rounded-md bg-surface-2 px-3 py-2 text-center font-mono text-xl tracking-wider select-all">
            {view.gift.code}
          </p>
          <p className="text-xs text-muted">{t("order.gift.hint")}</p>
        </section>
      )}
      {view.giftRest && (
        <section className="card space-y-2 p-5">
          <h2 className="font-semibold">{t("order.giftRest.title")}</h2>
          <p className="text-sm">
            {t("order.gift.amount", {
              sum: formatMoneyUi(view.giftRest.amount, view.giftRest.currency),
            })}
          </p>
          <p className="rounded-md bg-surface-2 px-3 py-2 text-center font-mono text-xl tracking-wider select-all">
            {view.giftRest.code}
          </p>
          <p className="text-xs text-muted">{t("order.giftRest.hint")}</p>
        </section>
      )}
      {view.languagePick.length > 0 && token && (
        <LanguagePick view={view} ref_={{ slug, id: Number(id), t: token }} onDone={load} />
      )}
      {view.materials.length > 0 && (
        <section className="card space-y-2 p-5">
          <h2 className="font-semibold">{t("order.materials")}</h2>
          <ul className="space-y-1 text-sm">
            {view.materials.map((m, n) => (
              <li key={n}>
                <a
                  href={m.url}
                  className="text-accent hover:underline"
                  target="_blank"
                  rel="noreferrer"
                >
                  {m.name}
                </a>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted">{t("order.linkHint")}</p>
        </section>
      )}
      {linkState === "linkable" && (
        <section className="card space-y-2 p-5">
          <button
            className="btn-primary w-full"
            disabled={link.busy}
            onClick={() => void link.run().catch(() => {})}
          >
            {t("order.link.button")}
          </button>
          <p className="text-xs text-muted">{t("order.link.hint")}</p>
          <ErrorBox error={link.error} />
        </section>
      )}
      {linkState === "linked" && <p className="text-sm text-muted">{t("order.link.done")}</p>}
      {/* Не вошедшему — вход: ради баллов и чтобы привязать заказ к своему Telegram. */}
      {login.state?.bot && !login.state.me && !login.inTelegram && (
        <div className="border-t border-line pt-4">
          <TgLoginBox login={login} />
        </div>
      )}
    </div>
  );
}

type Action<A extends unknown[]> = {
  busy: boolean;
  error: unknown;
  run: (...a: A) => Promise<unknown>;
};

/**
 * Как платить: карта через Robokassa продавца и/или перевод по реквизитам с
 * чеком. Сумму и способ даёт сервер — и за заказ, и за остаток по задатку.
 */
function PayBox(props: {
  title: string;
  due: number;
  currency: string;
  hint: string | null;
  payment: {
    instructions: string | null;
    qr: string | null;
    card: boolean;
    abroad?: boolean;
    russia?: { amount: number; currency: string } | null;
  };
  card: Action<[]>;
  abroad?: Action<[]>;
  russia?: Action<[]>;
  proof: Action<[File]>;
}) {
  const { t } = useStorefrontLocale();
  const { payment, card, abroad, russia, proof } = props;
  const [pickedName, setPickedName] = useState<string | null>(null);
  return (
    <section className="card space-y-3 p-5">
      <h2 className="font-semibold">{props.title}</h2>
      <p className="text-lg font-semibold tabular-nums">
        {t("order.amount", { sum: formatMoneyUi(props.due, props.currency) })}
      </p>
      {props.hint && <p className="text-xs text-muted">{props.hint}</p>}
      {payment.card && (
        <div className="space-y-1">
          <button
            className="btn-primary w-full"
            disabled={card.busy}
            onClick={() => void card.run().catch(() => {})}
          >
            {t("order.payCard")}
          </button>
          <p className="text-xs text-muted">{t("order.payCardHint")}</p>
          <ErrorBox error={card.error} />
        </div>
      )}
      {payment.abroad && abroad && (
        <div className="space-y-1">
          <button
            className={payment.card ? "btn-secondary w-full" : "btn-primary w-full"}
            disabled={abroad.busy}
            onClick={() => void abroad.run().catch(() => {})}
          >
            {t("order.payAbroad")}
          </button>
          <p className="text-xs text-muted">{t("order.payAbroadHint")}</p>
          <ErrorBox error={abroad.error} />
        </div>
      )}
      {payment.russia && russia && (
        <div className="space-y-1">
          <button
            className={
              payment.card || payment.abroad ? "btn-secondary w-full" : "btn-primary w-full"
            }
            disabled={russia.busy}
            onClick={() => void russia.run().catch(() => {})}
          >
            {t("order.payRussia")}
            {payment.russia.currency !== props.currency.toUpperCase() &&
              ` · ${formatMoneyUi(payment.russia.amount, payment.russia.currency)}`}
          </button>
          <p className="text-xs text-muted">{t("order.payRussiaHint")}</p>
          <ErrorBox error={russia.error} />
        </div>
      )}
      {(payment.card || payment.abroad || payment.russia) &&
        (payment.instructions || payment.qr) && (
          <h3 className="pt-2 text-sm font-medium">{t("order.payTransfer")}</h3>
        )}
      {payment.instructions && (
        <p className="text-sm whitespace-pre-line">{payment.instructions}</p>
      )}
      {payment.qr && <img src={payment.qr} alt="QR" className="h-48 w-48 rounded object-contain" />}
      {(payment.instructions || payment.qr) && (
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
              if (f) {
                setPickedName(f.name);
                void proof.run(f).catch(() => {});
              }
              e.currentTarget.value = "";
            }}
          />
          {(proof.busy || pickedName) && (
            <p
              className="mt-2 flex items-center gap-2 text-xs text-muted"
              role="status"
              aria-live="polite"
            >
              {proof.busy && (
                <span
                  className="inline-block h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-accent border-t-transparent"
                  aria-hidden
                />
              )}
              <span className="truncate">
                {pickedName ? pickedName : "…"}
                {proof.busy ? ` · ${t("checkout.checking")}` : ""}
              </span>
            </p>
          )}
          <ErrorBox error={proof.error} />
        </div>
      )}
    </section>
  );
}

/** Выбор языка файлов: по одной кнопке на язык у каждой позиции, выбор один раз. */
function LanguagePick({
  view,
  ref_,
  onDone,
}: {
  view: View;
  ref_: { slug: string; id: number; t: string };
  onDone: () => void;
}) {
  const { t } = useStorefrontLocale();
  const pick = useAction(async (itemId: string, lang: "ru" | "kk" | "en" | "uz") => {
    await webPickLanguageFn({ data: { ...ref_, itemId, lang } });
    onDone();
  });
  return (
    <section className="card space-y-3 p-5">
      <h2 className="font-semibold">{t("order.langPick.title")}</h2>
      <p className="text-sm text-muted">{t("order.langPick.hint")}</p>
      {view.languagePick.map((it) => (
        <div key={it.itemId} className="space-y-2">
          <p className="text-sm font-medium">{it.name}</p>
          <div className="flex flex-wrap gap-2">
            {it.langs.filter(isLocale).map((l) => (
              <button
                key={l}
                className="btn-secondary"
                disabled={pick.busy}
                onClick={() => void pick.run(it.itemId, l).catch(() => {})}
              >
                {localeNames[l]}
              </button>
            ))}
          </div>
        </div>
      ))}
      <ErrorBox error={pick.error} />
    </section>
  );
}
