import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { readWebSource } from "@/app/storefront/source";
import { useState, type FormEvent } from "react";
import { webCheckoutFn, webCheckoutInfoFn } from "@/app/storefront/checkout.functions";
import { CHALLENGE_MIN_FILL_MS, solveChallenge } from "@/app/signup/challenge-solve";
import { useCart } from "@/app/storefront/cart";
import { rememberOrderToken } from "@/app/storefront/order-token";
import { useStorefrontLocale } from "@/app/storefront/locale";
import { TgLoginBox, useTgLogin } from "@/app/storefront/tg-login";
import { useSavedAddresses } from "@/app/storefront/my-addresses";
import { webAddressSaveFn } from "@/app/storefront/tg-login.functions";
import { addrT } from "@/app/i18n/storefront-addr";
import { formatMoneyUi } from "@/core/money/money";
import { Empty, ErrorBox, Field, useAction } from "@/app/ui";
import { freeDeliveryHint } from "@/core/fulfillment/free-delivery-hint";
import { describeClosed, isClosedDay } from "@/core/fulfillment/closed-days";
import { StorePageMissing } from "@/app/storefront/missing";

export const Route = createFileRoute("/s/$slug/checkout")({
  loader: ({ params }) => webCheckoutInfoFn({ data: { slug: params.slug } }),
  component: CheckoutPage,
  notFoundComponent: StorePageMissing,
});

/** Оформление на сайте: контакты и страна оплаты → заказ → страница заказа с оплатой. */
function CheckoutPage() {
  const { slug } = Route.useParams();
  const info = Route.useLoaderData();
  const { t, locale } = useStorefrontLocale();
  const cart = useCart();
  // Вошёл через Telegram — заказ попадёт к тому же покупателю, что и в боте.
  const login = useTgLogin(slug);
  const navigate = useNavigate();
  // Сохранённые адреса (К5): только вошедшему; выбранный подставляется в поле адреса.
  const saved = useSavedAddresses(slug, Boolean(login.state?.available && login.state.me));
  const at = addrT(locale);
  const [address, setAddress] = useState("");
  // Решение задачи одноразовое: после отказа (неверный промокод, товар
  // закончился) берём новую, чтобы покупатель исправил поле и отправил снова.
  const [challenge, setChallenge] = useState(info.enabled ? info.challenge : "");
  const physical = cart.lines.some((l) => l.kind === "physical");
  // Корзина в валюте магазина меньше минимума — подсказка и кнопка закрыта; в другой
  // валюте (цена страны) сравнит сервер при оформлении.
  const minOrder = info.enabled ? info.minOrder : null;
  const shortfall =
    minOrder &&
    minOrder.currency === cart.currency &&
    cart.total > 0 &&
    cart.total < minOrder.amount
      ? Math.ceil(minOrder.amount - cart.total)
      : 0;
  // Порядок слов у языков разный («Я принимаю …» / «Мен … қабылдаймын»):
  // ссылки встают на место {docs}.
  const consentText = t("checkout.consent", { docs: "\u0000" }).split("\u0000");
  const ff = info.enabled ? info.fulfillment : null;
  const [ftype, setFtype] = useState<"pickup" | "delivery">(
    ff && !ff.pickup && ff.delivery ? "delivery" : "pickup",
  );
  const [zoneId, setZoneId] = useState("");
  // Бесплатная доставка: товары корзины против порога зоны (промокод сервер учтёт при оформлении).
  // Пока введён промокод, «бесплатно» не обещаем: сумму после скидки знает только сервер.
  const [promoTyped, setPromoTyped] = useState(false);
  const [giftOn, setGiftOn] = useState(false);
  const [giftWrap, setGiftWrap] = useState(false);
  const reached = (z: { freeFrom: { amount: number; currency: string } | null }) =>
    Boolean(
      z.freeFrom &&
      z.freeFrom.currency === cart.currency &&
      freeDeliveryHint(cart.total, z.freeFrom.amount, promoTyped) === "reached",
    );
  const hintZone = ff?.zones.find((z) => z.id === zoneId) ?? null;
  const hintFrom = (hintZone ? [hintZone] : (ff?.zones ?? []))
    .map((z) => z.freeFrom)
    .filter(
      (f): f is { amount: number; currency: string } => f !== null && f.currency === cart.currency,
    )
    .sort((a, b) => a.amount - b.amount)[0];
  const [fdate, setFdate] = useState("");
  // Живой расчёт итога с доставкой и подарочной упаковкой до отправки формы.
  const deliveryFee =
    physical &&
    ftype === "delivery" &&
    hintZone &&
    hintZone.fee.currency === cart.currency &&
    !reached(hintZone)
      ? hintZone.fee.amount
      : 0;
  const wrapFee =
    info.enabled &&
    info.giftMark &&
    giftOn &&
    giftWrap &&
    info.giftWrap &&
    info.giftWrap.currency === cart.currency
      ? info.giftWrap.amount
      : 0;
  const grandTotal = cart.total + deliveryFee + wrapFee;
  const { run, busy, error } = useAction(async (f: FormData) => {
    if (!info.enabled) return;
    // Задача против ботов решается в браузере, пока кнопка «занята».
    const answer = await solveChallenge(challenge);
    // Сервер не принимает форму быстрее трёх секунд после выдачи задачи
    // (автозаполнение успевает) — дожидаемся молча, а не просим обновить.
    const issued = Number(challenge.split(".")[1]);
    const wait = issued + CHALLENGE_MIN_FILL_MS + 250 - Date.now();
    if (wait > 0)
      await new Promise((r) => setTimeout(r, Math.min(wait, CHALLENGE_MIN_FILL_MS + 250)));
    const r = await webCheckoutFn({
      data: {
        slug,
        items: cart.lines.map((l) => ({
          product_id: l.productId,
          product_variant_id: l.variantId,
          quantity: l.qty,
        })),
        name: String(f.get("name") ?? ""),
        email: String(f.get("email") ?? ""),
        phone: String(f.get("phone") ?? "") || undefined,
        bin: String(f.get("bin") ?? "") || undefined,
        company: String(f.get("company") ?? "") || undefined,
        country: String(f.get("country") ?? ""),
        fulfillment: physical
          ? {
              type: ftype,
              date: String(f.get("date") ?? ""),
              slot: String(f.get("slot") ?? "") || null,
              zoneId: ftype === "delivery" ? String(f.get("zone") ?? "") || null : null,
              address: ftype === "delivery" ? String(f.get("address") ?? "") : null,
              note: String(f.get("note") ?? "") || null,
            }
          : null,
        promo: String(f.get("promo") ?? "") || undefined,
        gift: String(f.get("gift") ?? "") || undefined,
        giftMark:
          info.giftMark && f.get("giftOn") === "on"
            ? {
                recipient: String(f.get("giftRecipient") ?? ""),
                message: String(f.get("giftMessage") ?? ""),
                wrap: info.giftWrap ? f.get("giftWrap") === "on" : false,
              }
            : null,
        consent: f.get("consent") === "on",
        website: String(f.get("website") ?? ""),
        source: readWebSource(slug),
        challenge,
        answer,
      },
    }).catch(async (e: unknown) => {
      const fresh = await webCheckoutInfoFn({ data: { slug } }).catch(() => null);
      if (fresh?.enabled) setChallenge(fresh.challenge);
      throw e;
    });
    // «Запомнить адрес» (К5): заказ уже оформлен, сбой сохранения его не затрагивает.
    if (physical && ftype === "delivery" && f.get("rememberAddress") === "on")
      await webAddressSaveFn({ data: { slug, text: String(f.get("address") ?? "") } }).catch(
        () => {},
      );
    cart.clear();
    rememberOrderToken(slug, String(r.id), r.t);
    await navigate({
      to: "/s/$slug/order/$id",
      params: { slug, id: String(r.id) },
      search: { t: r.t },
    });
  });
  if (!info.enabled || cart.lines.length === 0) {
    return (
      <Empty>
        {t("cart.empty")}{" "}
        <Link to="/s/$slug" params={{ slug }} className="text-accent hover:underline">
          {t("cart.toCatalog")}
        </Link>
      </Empty>
    );
  }
  return (
    <div className="mx-auto max-w-xl">
      <h1 className="mb-4 text-xl font-semibold">{t("checkout.title")}</h1>
      <div className="mb-4">
        <TgLoginBox login={login} />
      </div>
      <ul className="mb-4 divide-y divide-line text-sm">
        {cart.lines.map((l) => (
          <li key={`${l.productId}:${l.variantId}`} className="flex justify-between gap-3 py-2">
            <span className="truncate">
              {l.name}
              {l.qty > 1 ? ` × ${l.qty}` : ""}
            </span>
            <span className="tabular-nums">{formatMoneyUi(l.price * l.qty, l.currency)}</span>
          </li>
        ))}
      </ul>
      <div className="mb-4 space-y-1">
        {deliveryFee > 0 && (
          <div className="flex items-center justify-between text-sm text-muted">
            <span>{t("checkout.fulfillment.delivery")}</span>
            <span className="tabular-nums">+{formatMoneyUi(deliveryFee, cart.currency)}</span>
          </div>
        )}
        {wrapFee > 0 && (
          <div className="flex items-center justify-between text-sm text-muted">
            <span>
              {t("checkout.giftWrap", {
                price: formatMoneyUi(wrapFee, cart.currency),
              })}
            </span>
            <span className="tabular-nums">+{formatMoneyUi(wrapFee, cart.currency)}</span>
          </div>
        )}
        <div className="flex items-center justify-between text-lg font-semibold">
          <span>{t("cart.total")}</span>
          <span className="tabular-nums">{formatMoneyUi(grandTotal, cart.currency)}</span>
        </div>
      </div>
      <form
        className="card space-y-4 p-5"
        onSubmit={(e: FormEvent<HTMLFormElement>) => {
          e.preventDefault();
          void run(new FormData(e.currentTarget)).catch(() => {});
        }}
      >
        <Field label={t("checkout.name")}>
          <input className="input" name="name" required maxLength={64} autoComplete="name" />
        </Field>
        <Field label={t("checkout.email")}>
          <input
            className="input"
            name="email"
            type="email"
            required
            maxLength={254}
            autoComplete="email"
          />
        </Field>
        {info.kaspiInvoice ? (
          <>
            <Field label={t("checkout.kaspiPhone")} hint={t("checkout.kaspiPhoneHint")}>
              <input
                className="input"
                name="phone"
                type="tel"
                required
                maxLength={32}
                autoComplete="tel"
                placeholder="+7 7XX XXX XX XX"
              />
            </Field>
            {info.kaspiInvoice.bin && (
              <>
                <Field label={t("checkout.bin")}>
                  <input className="input" name="bin" inputMode="numeric" maxLength={20} />
                </Field>
                <Field label={t("checkout.company")}>
                  <input
                    className="input"
                    name="company"
                    maxLength={120}
                    autoComplete="organization"
                  />
                </Field>
              </>
            )}
          </>
        ) : (
          <Field label={t("checkout.phone")}>
            <input className="input" name="phone" type="tel" maxLength={32} autoComplete="tel" />
          </Field>
        )}
        {info.countries.length > 1 ? (
          <Field label={t("checkout.country")}>
            <select className="input" name="country" defaultValue={info.countries[0]?.code}>
              {info.countries.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <input type="hidden" name="country" value={info.countries[0]?.code ?? ""} />
        )}
        {physical && ff && (
          <fieldset className="space-y-3">
            <legend className="text-sm font-medium">{t("checkout.fulfillment.title")}</legend>
            {ff.pickup && ff.delivery && (
              <div className="flex gap-4 text-sm">
                {(["pickup", "delivery"] as const).map((k) => (
                  <label key={k} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="ftype"
                      checked={ftype === k}
                      onChange={() => setFtype(k)}
                    />
                    {t(`checkout.fulfillment.${k}`)}
                  </label>
                ))}
              </div>
            )}
            <Field label={t("checkout.fulfillment.date")} hint={t("checkout.fulfillment.dateHint")}>
              <input
                className="input"
                name="date"
                type="date"
                required
                min={ff.today}
                onChange={(e) => {
                  // Нерабочий или занятый день: браузер не умеет гасить отдельные даты, поэтому — своим сообщением.
                  const v = e.currentTarget.value;
                  setFdate(v);
                  e.currentTarget.setCustomValidity(
                    v && isClosedDay(v, { weekdays: ff.closedWeekdays, ranges: ff.closedRanges })
                      ? t("checkout.fulfillment.closedPick")
                      : v && ff.fullDays.includes(v)
                        ? t("checkout.fulfillment.dayFullPick")
                        : "",
                  );
                }}
              />
            </Field>
            {(ff.closedWeekdays.length > 0 || ff.closedRanges.length > 0) && (
              <p className="text-xs text-muted">
                {t("checkout.fulfillment.closedNote", {
                  list: describeClosed(
                    { weekdays: ff.closedWeekdays, ranges: ff.closedRanges },
                    locale,
                  ),
                })}
              </p>
            )}
            {ff.slots.length > 0 && (
              <Field label={t("checkout.fulfillment.slot")}>
                <select className="input" name="slot" required defaultValue="">
                  <option value="" disabled />
                  {ff.slots.map((s) => {
                    const busy = (ff.fullSlots[fdate] ?? []).includes(s);
                    return (
                      <option key={s} value={s} disabled={busy}>
                        {busy ? `${s} (${t("checkout.fulfillment.slotBusy")})` : s}
                      </option>
                    );
                  })}
                </select>
              </Field>
            )}
            {ftype === "delivery" && ff.zones.length > 0 && (
              <Field label={t("checkout.fulfillment.zone")}>
                <select
                  className="input"
                  name="zone"
                  required
                  value={zoneId}
                  onChange={(e) => setZoneId(e.target.value)}
                >
                  <option value="" disabled />
                  {ff.zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name} (
                      {reached(z)
                        ? t("checkout.freeDelivery.word")
                        : `+${formatMoneyUi(z.fee.amount, z.fee.currency)}`}
                      )
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {ftype === "delivery" && hintFrom && cart.total > 0 && (
              <p className="text-sm text-muted" role="status" data-testid="free-delivery-hint">
                {freeDeliveryHint(cart.total, hintFrom.amount, promoTyped) === "reached"
                  ? t("checkout.freeDelivery.reached", {
                      from: formatMoneyUi(hintFrom.amount, hintFrom.currency),
                    })
                  : freeDeliveryHint(cart.total, hintFrom.amount, promoTyped) === "promo"
                    ? t("checkout.freeDelivery.promo", {
                        from: formatMoneyUi(hintFrom.amount, hintFrom.currency),
                      })
                    : t("checkout.freeDelivery.left", {
                        left: formatMoneyUi(
                          Math.ceil(hintFrom.amount - cart.total),
                          hintFrom.currency,
                        ),
                        from: formatMoneyUi(hintFrom.amount, hintFrom.currency),
                      })}
              </p>
            )}
            {ftype === "delivery" && saved.items && saved.items.length > 0 && (
              <Field label={at("addr.pick")}>
                <select
                  className="input"
                  data-testid="saved-address"
                  value=""
                  onChange={(e) => e.target.value && setAddress(e.target.value)}
                >
                  <option value="">{at("addr.pickNone")}</option>
                  {saved.items.map((a) => (
                    <option key={a.id} value={a.text}>
                      {a.text}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {ftype === "delivery" && (
              <Field label={t("checkout.fulfillment.address")}>
                <textarea
                  className="input"
                  name="address"
                  required
                  maxLength={500}
                  rows={2}
                  autoComplete="street-address"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                />
              </Field>
            )}
            {ftype === "delivery" && saved.items && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="rememberAddress" />
                {at("addr.remember")}
              </label>
            )}
            <Field label={t("checkout.fulfillment.note")}>
              <textarea className="input" name="note" maxLength={500} rows={2} />
            </Field>
          </fieldset>
        )}
        {info.codes.promo && (
          <Field label={t("checkout.promo")}>
            <input
              className="input"
              name="promo"
              maxLength={40}
              autoComplete="off"
              onChange={(e) => setPromoTyped(e.target.value.trim() !== "")}
            />
          </Field>
        )}
        {info.codes.gift && (
          <Field label={t("checkout.gift")}>
            <input className="input" name="gift" maxLength={40} autoComplete="off" />
          </Field>
        )}
        {info.giftMark && (
          <fieldset className="space-y-2">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="giftOn"
                checked={giftOn}
                onChange={(e) => setGiftOn(e.target.checked)}
              />
              {t("checkout.giftOn")}
            </label>
            {giftOn && (
              <>
                <Field label={t("checkout.giftRecipient")}>
                  <input
                    className="input"
                    name="giftRecipient"
                    maxLength={100}
                    autoComplete="off"
                  />
                </Field>
                <Field label={t("checkout.giftMessage")}>
                  <textarea className="input" name="giftMessage" maxLength={300} rows={3} />
                </Field>
                {info.giftWrap && (
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      name="giftWrap"
                      checked={giftWrap}
                      onChange={(e) => setGiftWrap(e.target.checked)}
                    />
                    {t("checkout.giftWrap", {
                      price: formatMoneyUi(info.giftWrap.amount, info.giftWrap.currency),
                    })}
                  </label>
                )}
              </>
            )}
          </fieldset>
        )}
        {(info.consent.offer || info.consent.privacy) && (
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="consent" required className="mt-1" />
            <span>
              {consentText[0]}
              {info.consent.offer && (
                <Link
                  to="/s/$slug/legal/$doc"
                  params={{ slug, doc: "offer" }}
                  target="_blank"
                  className="text-accent hover:underline"
                >
                  {t("checkout.consentOffer")}
                </Link>
              )}
              {info.consent.offer && info.consent.privacy && t("checkout.consentAnd")}
              {info.consent.privacy && (
                <Link
                  to="/s/$slug/legal/$doc"
                  params={{ slug, doc: "privacy" }}
                  target="_blank"
                  className="text-accent hover:underline"
                >
                  {t("checkout.consentPrivacy")}
                </Link>
              )}
              {consentText[1]}
            </span>
          </label>
        )}
        {/* Приманка для ботов: человек это поле не видит и не заполняет. */}
        <input
          name="website"
          tabIndex={-1}
          autoComplete="off"
          className="hidden"
          aria-hidden="true"
        />
        {shortfall > 0 && minOrder && (
          <p className="rounded-md border border-warn/40 bg-warn/5 p-3 text-sm" role="status">
            {t("checkout.error.belowMin", {
              min: formatMoneyUi(minOrder.amount, minOrder.currency),
              short: formatMoneyUi(shortfall, minOrder.currency),
            })}
          </p>
        )}
        <button className="btn-primary w-full" disabled={busy || shortfall > 0}>
          {busy
            ? t("checkout.checking")
            : `${t("checkout.submit")} · ${formatMoneyUi(grandTotal, cart.currency)}`}
        </button>
        <ErrorBox error={error} />
      </form>
    </div>
  );
}
