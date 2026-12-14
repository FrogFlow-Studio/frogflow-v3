import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { v4ProductLinksFn, v4SetProductLinksFn } from "@/app/admin/v4-links.functions";
import { v4ProductBundleFn, v4SetProductBundleFn } from "@/app/admin/v4-bundle.functions";
import { v4RenewDaysFn, v4SetRenewDaysFn } from "@/app/admin/v4-renew.functions";
import { v4ClubWarnDaysFn, v4SetClubWarnDaysFn } from "@/app/admin/v4-club.functions";
import { v4AllLangsOfferFn, v4SetAllLangsOfferFn } from "@/app/admin/v4-all-langs.functions";
import {
  v4AddStreamFn,
  v4ClubChatFn,
  v4ClubBotsFn,
  v4DeleteLiveFn,
  v4DeleteStreamFn,
  v4LessonContentFn,
  v4LessonDayFn,
  v4LessonQuizFn,
  v4LivesFn,
  v4SaveLiveFn,
  v4StreamChatFn,
  v4StreamsFn,
} from "@/app/admin/v4-streams.functions";
import { v4ProductTextsFn, v4SaveProductTextFn } from "@/app/admin/v4-texts.functions";
import {
  v4AddLessonFn,
  v4SaveProductFn,
  v4SetPreorderFn,
  v4StockFn,
  v4StocktakeFn,
} from "@/app/admin/v4-today.functions";
import {
  v4AddProductFileFn,
  v4CurrencyPricesFn,
  v4ProductFilesFn,
  v4ProductCircleFn,
  v4ProductPhotosFn,
  v4SetProductCircleFn,
  v4RemoveProductFileFn,
  v4SaveCurrencyPriceFn,
  v4SetProductPhotosFn,
} from "@/app/admin/v4-media.functions";
import {
  v4SaveVariantFn,
  v4SetVariantActiveFn,
  v4VariantsFn,
} from "@/app/admin/v4-variants.functions";
import { uploadFile } from "@/app/admin/upload-client";
import { LessonQuizEditor } from "@/app/admin/lesson-quiz-editor";
import { adminT } from "@/app/i18n/admin";
import { ErrorBox, useAction } from "@/app/ui";
import { panelT } from "@/v4/screens/panel-texts";
import { warehouseLine } from "@/v4/screens/school-stock";
import type { SellerLang } from "@/v4/screens/screens";
import type { LessonRow, ListedProduct } from "@/v4/core/platform";
import type { LessonQuiz } from "@/core/courses/lesson-quiz";
import type { CurrencyPrice } from "@/v4/seller/media-rates";
import type { Variant } from "@/v4/seller/variants";
import { TEXT_LANGS, type TextLang } from "@/v4/seller/product-texts";
import { CHAT_RE, type CourseStream } from "@/v4/seller/streams";
import type { CourseLive } from "@/v4/seller/lives";

type ProductKind = "file" | "club" | "gift";
const kindOf = (v: string): ProductKind => (v === "club" || v === "gift" ? v : "file");

function minorOf(raw: string): number | null {
  const n = Number(raw.replace(",", "."));
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}

/** Уроки и потоки — у клуба и у товара-файла (курс с вечным доступом, 117), не у вещи. */
function hasLessons(p: ListedProduct): boolean {
  return p.kind === "club" || (p.kind === "file" && !p.physical);
}

/** Товары v4: создать, править, склад и уроки курсов (страница «Каталог (v4)»). */
export function V4ProductDesk({
  products,
  lessons,
  lang,
  part = "all",
  upsell = false,
  gifts = false,
  bundles = false,
  renewals = false,
}: {
  products: ListedProduct[];
  lessons: LessonRow[];
  lang: SellerLang;
  /** Модуль upsell: блок «С этим берут» только с ним. */
  upsell?: boolean;
  /** Модуль bundles: состав товара-набора (122) только с ним. */
  bundles?: boolean;
  /** Модуль subscriptions: срок товара-подписки (123) только с ним. */
  renewals?: boolean;
  /** Модуль сертификатов: вид «Подарочный сертификат» (111, 19.6) только с ним. */
  gifts?: boolean;
  /** Вкладка каталога: товары, курсы или склад. `all` — всё сразу. */
  part?: "all" | "goods" | "courses" | "stock";
}) {
  const t = panelT(lang);
  const router = useRouter();
  const [productId, setProductId] = useState<string | null>(null);
  const current = products.find((p) => p.id === productId) ?? null;
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<ProductKind>("file");
  const [price, setPrice] = useState("");
  const [about, setAbout] = useState("");
  const [track, setTrack] = useState(false);
  const [physical, setPhysical] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    const priceMinor = minorOf(price);
    if (!title.trim() || priceMinor == null) return;
    const r = await v4SaveProductFn({
      data: {
        title: title.trim(),
        kind,
        priceMinor,
        description: about.trim() || undefined,
        ...(current ? { productId: current.id } : {}),
        // Сертификат — не вещь и без склада (111).
        trackStock: kind === "gift" ? false : track,
        physical: kind === "gift" ? false : physical || track,
      },
    });
    if (!r.ok) setNote(r.code);
    else {
      setNote(t("saved"));
      if (!current) {
        setTitle("");
        setPrice("");
        setAbout("");
        setTrack(false);
        setPhysical(false);
      }
    }
    await router.invalidate();
  });
  function edit(p: ListedProduct) {
    setProductId(p.id);
    setTitle(p.title);
    setKind(kindOf(p.kind));
    setPrice((p.priceMinor / 100).toFixed(2));
    setAbout(p.description ?? "");
    setTrack(p.trackStock);
    setPhysical(p.physical);
    setNote(null);
  }
  return (
    <div className="mt-3 space-y-3 border-t border-line pt-3">
      {products.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {products.map((p) => (
            <button key={p.id} type="button" className="btn-secondary" onClick={() => edit(p)}>
              {t("productEdit")}: {p.title}
            </button>
          ))}
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              setProductId(null);
              setTitle("");
              setKind("file");
              setPrice("");
              setAbout("");
              setTrack(false);
              setPhysical(false);
            }}
          >
            {t("productNew")}
          </button>
        </div>
      ) : null}
      {part === "all" || part === "goods" ? (
        <form
          className="grid gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void act.run().catch(() => {});
          }}
        >
          <input
            className="input"
            value={title}
            maxLength={200}
            placeholder={t("productTitle")}
            onChange={(e) => setTitle(e.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <select
              className="input"
              aria-label={t("productKind")}
              value={kind}
              onChange={(e) => setKind(kindOf(e.target.value))}
            >
              <option value="file">{t("kindFile")}</option>
              <option value="club">{t("kindClub")}</option>
              {gifts || kind === "gift" ? <option value="gift">{t("kindGift")}</option> : null}
            </select>
            <input
              className="input w-32"
              inputMode="decimal"
              value={price}
              placeholder={t("productPrice")}
              onChange={(e) => setPrice(e.target.value)}
            />
          </div>
          <textarea
            className="input min-h-16"
            value={about}
            maxLength={4000}
            placeholder={t("productAbout")}
            onChange={(e) => setAbout(e.target.value)}
          />
          {kind === "gift" ? (
            <p className="text-sm text-muted">{t("kindGiftHint")}</p>
          ) : (
            <>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={track}
                  onChange={(e) => setTrack(e.target.checked)}
                />
                {t("productTrack")}
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={physical || track}
                  disabled={track}
                  onChange={(e) => setPhysical(e.target.checked)}
                />
                {t("productPhysical")}
              </label>
            </>
          )}
          <button type="submit" className="btn-primary w-fit" disabled={act.busy || !title.trim()}>
            {t("save")}
          </button>
          {note ? <span className="text-sm text-muted">{note}</span> : null}
          <ErrorBox error={act.error} />
        </form>
      ) : null}
      {upsell && current && (part === "all" || part === "goods") ? (
        <LinksBox
          key={current.id}
          productId={current.id}
          others={products.filter((p) => p.id !== current.id && p.status === "active")}
          lang={lang}
        />
      ) : null}
      {renewals && current && (part === "all" || part === "goods") ? (
        <RenewBox key={`r-${current.id}`} productId={current.id} lang={lang} />
      ) : null}
      {current && current.kind === "club" && (part === "all" || part === "goods") ? (
        <ClubWarnBox lang={lang} />
      ) : null}
      {current && current.kind === "file" && (part === "all" || part === "goods") ? (
        <AllLangsBox lang={lang} />
      ) : null}
      {bundles && current && (part === "all" || part === "goods") ? (
        <BundleBox
          key={`b-${current.id}`}
          productId={current.id}
          others={products.filter((p) => p.id !== current.id && p.status === "active")}
          lang={lang}
        />
      ) : null}
      {current && (part === "all" || part === "goods") ? (
        <PricesBox key={`c-${current.id}`} productId={current.id} lang={lang} />
      ) : null}
      {current && (part === "all" || part === "goods") ? (
        <VariantsBox key={`v-${current.id}`} productId={current.id} lang={lang} />
      ) : null}
      {current && (part === "all" || part === "goods") ? (
        <TextsBox key={`t-${current.id}`} productId={current.id} lang={lang} />
      ) : null}
      {current && (part === "all" || part === "goods") ? (
        <>
          <PhotosBox key={`p-${current.id}`} productId={current.id} lang={lang} />
          <CircleBox key={`c-${current.id}`} productId={current.id} lang={lang} />
        </>
      ) : null}
      {current && current.kind !== "physical" && (part === "all" || part === "goods") ? (
        <FilesBox key={`f-${current.id}`} productId={current.id} lang={lang} />
      ) : null}
      {current && (part === "all" || part === "stock") ? (
        current.trackStock ? (
          <>
            <StockBox productId={current.id} lang={lang} />
            <PreorderBox key={`pre-${current.id}`} product={current} lang={lang} />
          </>
        ) : (
          <p className="text-sm text-muted">{t("stockOff")}</p>
        )
      ) : null}
      {current && hasLessons(current) && (part === "all" || part === "courses") ? (
        <>
          <StreamsBox key={`s-${current.id}`} productId={current.id} lang={lang} />
          <LivesBox key={`l-${current.id}`} productId={current.id} lang={lang} />
        </>
      ) : null}
      {current && hasLessons(current) && (part === "all" || part === "courses") ? (
        <LessonBox
          lang={lang}
          productId={current.id}
          lessons={lessons.filter((l) => l.productId === current.id)}
        />
      ) : null}
    </div>
  );
}

/** Варианты товара (096, разбор 22.16): добавить, переименовать с ценой, снять с продажи. */
function VariantsBox({ productId, lang }: { productId: string; lang: SellerLang }) {
  const t = panelT(lang);
  const [variants, setVariants] = useState<Variant[] | null>(null);
  const [label, setLabel] = useState("");
  const [price, setPrice] = useState("");
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void v4VariantsFn({ data: { productId } }).then((r) => {
      if (live) setVariants(r.connected ? r.variants : null);
    });
    return () => {
      live = false;
    };
  }, [productId]);
  const reload = async () => {
    const r = await v4VariantsFn({ data: { productId } });
    setVariants(r.connected ? r.variants : null);
  };
  const add = useAction(async () => {
    const priceMinor = minorOf(price);
    if (!label.trim() || priceMinor == null) return;
    const r = await v4SaveVariantFn({ data: { productId, label: label.trim(), priceMinor } });
    setNote(r.ok ? t("saved") : r.code);
    if (r.ok) {
      setLabel("");
      setPrice("");
    }
    await reload();
  });
  const toggle = useAction(async (v: Variant) => {
    await v4SetVariantActiveFn({ data: { variantId: v.id, active: v.status !== "active" } });
    await reload();
  });
  if (variants == null) return null;
  return (
    <div className="space-y-2" data-testid="v4-variants">
      <p className="text-sm font-medium">{t("variantsTitle")}</p>
      <p className="text-xs text-muted">{t("variantsHint")}</p>
      {variants.map((v) => (
        <div key={v.id} className="flex flex-wrap items-center gap-2 text-sm">
          <span className={v.status === "active" ? "" : "text-muted line-through"}>
            {v.label} — {(v.priceMinor / 100).toFixed(2)}
          </span>
          <button
            type="button"
            className="btn-secondary"
            disabled={toggle.busy}
            onClick={() => void toggle.run(v).catch(() => {})}
          >
            {v.status === "active" ? t("variantOff") : t("variantOn")}
          </button>
        </div>
      ))}
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void add.run().catch(() => {});
        }}
      >
        <input
          className="input w-40"
          value={label}
          maxLength={60}
          placeholder={t("variantLabel")}
          onChange={(e) => setLabel(e.target.value)}
        />
        <input
          className="input w-32"
          inputMode="decimal"
          value={price}
          placeholder={t("productPrice")}
          onChange={(e) => setPrice(e.target.value)}
        />
        <button type="submit" className="btn-secondary" disabled={add.busy || !label.trim()}>
          {t("variantAdd")}
        </button>
      </form>
      {note ? <span className="text-sm text-muted">{note}</span> : null}
      <ErrorBox error={add.error ?? toggle.error} />
    </div>
  );
}

/** Своя цена в других валютах (094, разбор 22.16); пустое поле — по курсу. */
function PricesBox({ productId, lang }: { productId: string; lang: SellerLang }) {
  const t = panelT(lang);
  const [prices, setPrices] = useState<CurrencyPrice[] | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [note, setNote] = useState<string | null>(null);
  const show = (r: { prices: CurrencyPrice[]; connected: boolean }) => {
    setPrices(r.connected ? r.prices : null);
    setDraft(
      Object.fromEntries(
        r.prices.map((p) => [
          p.currency,
          p.own && p.amountMinor != null ? (p.amountMinor / 100).toFixed(2) : "",
        ]),
      ),
    );
  };
  useEffect(() => {
    let live = true;
    void v4CurrencyPricesFn({ data: { productId } }).then((r) => {
      if (live) show(r);
    });
    return () => {
      live = false;
    };
  }, [productId]);
  const act = useAction(async (currency: string) => {
    const raw = (draft[currency] ?? "").trim();
    const amountMinor = raw === "" ? null : minorOf(raw);
    if (raw !== "" && amountMinor == null) return;
    const r = await v4SaveCurrencyPriceFn({ data: { productId, currency, amountMinor } });
    setNote(r.ok ? t("saved") : r.code);
    show(await v4CurrencyPricesFn({ data: { productId } }));
  });
  if (prices == null) return null;
  return (
    <div className="space-y-2" data-testid="v4-fx-prices">
      <p className="text-sm font-medium">{t("fxPricesTitle")}</p>
      {prices.length === 0 ? (
        <p className="text-xs text-muted">{t("fxPricesNone")}</p>
      ) : (
        <>
          <p className="text-xs text-muted">{t("fxPricesHint")}</p>
          {prices.map((p) => (
            <form
              key={p.currency}
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void act.run(p.currency).catch(() => {});
              }}
            >
              <span className="w-12 text-sm">{p.currency}</span>
              <input
                className="input w-32"
                inputMode="decimal"
                aria-label={`${t("productPrice")} ${p.currency}`}
                value={draft[p.currency] ?? ""}
                placeholder={p.amountMinor == null ? "" : (p.amountMinor / 100).toFixed(2)}
                onChange={(e) => setDraft({ ...draft, [p.currency]: e.target.value })}
              />
              <span className="text-xs text-muted">
                {p.own ? t("fxPriceOwn") : t("fxPriceByRate")}
              </span>
              <button type="submit" className="btn-secondary" disabled={act.busy}>
                {t("save")}
              </button>
            </form>
          ))}
        </>
      )}
      {note ? <span className="text-sm text-muted">{note}</span> : null}
      <ErrorBox error={act.error} />
    </div>
  );
}

/** Предзаказ (106, разбор 18.4): нет остатка — заказ принимается, дата отправки по желанию. */
function PreorderBox({ product, lang }: { product: ListedProduct; lang: SellerLang }) {
  const t = panelT(lang);
  const router = useRouter();
  const [on, setOn] = useState(product.preorder !== null);
  const [from, setFrom] = useState(product.preorder?.from ?? "");
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    const r = await v4SetPreorderFn({
      data: { productId: product.id, on, from: on && from ? from : null },
    });
    setNote(r.ok ? t("saved") : r.code);
    await router.invalidate();
  });
  return (
    <form
      className="flex flex-col gap-2 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        void act.run().catch(() => {});
      }}
    >
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} />
        {t("preorderOn")}
      </label>
      {on ? (
        <label className="flex items-center gap-2">
          {t("preorderFrom")}
          <input
            type="date"
            className="input w-44"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
      ) : null}
      <span className="text-muted">{t("preorderHint")}</span>
      <span className="flex items-center gap-2">
        <button type="submit" className="btn-secondary" disabled={act.busy}>
          {t("save")}
        </button>
        {note ? <span className="text-muted">{note}</span> : null}
      </span>
      <ErrorBox error={act.error} />
    </form>
  );
}

function StockBox({ productId, lang }: { productId: string; lang: SellerLang }) {
  const t = panelT(lang);
  const router = useRouter();
  const key = useRef<string | null>(null);
  const [target, setTarget] = useState("0");
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    const n = Number(target);
    if (!Number.isInteger(n) || n < 0) return;
    if (!key.current) key.current = crypto.randomUUID();
    const r = await v4StocktakeFn({ data: { productId, target: n, externalRef: key.current } });
    setNote(r.ok ? t("saved") : r.code);
    await router.invalidate();
  });
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void act.run().catch(() => {});
      }}
    >
      <input
        className="input w-28"
        inputMode="numeric"
        value={target}
        aria-label={t("stockLabel")}
        onChange={(e) => {
          key.current = null;
          setTarget(e.target.value);
        }}
      />
      <button type="submit" className="btn-secondary" disabled={act.busy}>
        {t("stockSet")}
      </button>
      <Move qty={target} productId={productId} reason="receipt" lang={lang} />
      <Move qty={target} productId={productId} reason="writeoff" lang={lang} />
      {note ? <span className="text-sm text-muted">{note}</span> : null}
    </form>
  );
}

function Move({
  productId,
  reason,
  qty,
  lang,
}: {
  productId: string;
  reason: "receipt" | "writeoff";
  qty: string;
  lang: SellerLang;
}) {
  const router = useRouter();
  const key = useRef(crypto.randomUUID());
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    const n = Number(qty);
    if (!Number.isInteger(n) || n < 1) return;
    const r = await v4StockFn({ data: { productId, reason, qty: n, ref: key.current, lang } });
    setNote(r.ok ? r.value : r.code);
    if (r.ok) key.current = crypto.randomUUID();
    await router.invalidate();
  });
  return (
    <button
      type="button"
      className="btn-secondary"
      disabled={act.busy}
      onClick={() => void act.run()}
    >
      {note ?? warehouseLine([{ reason }], lang)}
    </button>
  );
}

function LessonBox({
  productId,
  lessons,
  lang,
}: {
  productId: string;
  lessons: LessonRow[];
  lang: SellerLang;
}) {
  const t = panelT(lang);
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    if (!title.trim()) return;
    const r = await v4AddLessonFn({ data: { productId, title: title.trim() } });
    if (!r.ok) setNote(r.code);
    else {
      setTitle("");
      setNote(t("saved"));
    }
    await router.invalidate();
  });
  return (
    <div className="space-y-2">
      {lessons.length > 0 ? (
        <ul className="space-y-1 text-sm">
          {lessons.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-2">
              <span>
                {l.position}. {l.title}
              </span>
              <LessonDay lessonId={l.id} day={l.openDay} lang={lang} />
              <LessonContent lesson={l} lang={lang} />
              <LessonQuizBox lesson={l} lang={lang} />
            </li>
          ))}
        </ul>
      ) : null}
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void act.run().catch(() => {});
        }}
      >
        <input
          className="input min-w-0 flex-1"
          value={title}
          maxLength={200}
          placeholder={t("lessonLabel")}
          onChange={(e) => setTitle(e.target.value)}
        />
        <button type="submit" className="btn-secondary" disabled={act.busy || !title.trim()}>
          {t("lessonAdd")}
        </button>
        {note ? <span className="text-sm text-muted">{note}</span> : null}
      </form>
    </div>
  );
}

/** Товар-подписка (123, модуль subscriptions): через сколько дней напомнить продлить. */
function RenewBox({ productId, lang }: { productId: string; lang: SellerLang }) {
  const t = panelT(lang);
  const [days, setDays] = useState("");
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void v4RenewDaysFn({ data: { productId } }).then((r) => {
      if (live) setDays(r.days == null ? "" : String(r.days));
    });
    return () => {
      live = false;
    };
  }, [productId]);
  const act = useAction(async () => {
    const raw = days.trim();
    const n = raw ? Number(raw) : null;
    if (n !== null && (!Number.isInteger(n) || n < 7 || n > 365)) {
      setNote(t("renewBad"));
      return;
    }
    const r = await v4SetRenewDaysFn({ data: { productId, days: n } });
    setNote(r.ok ? t("saved") : t("renewBad"));
  });
  return (
    <form
      className="space-y-2 border-t border-line pt-3"
      onSubmit={(e) => {
        e.preventDefault();
        void act.run().catch(() => {});
      }}
    >
      <p className="text-sm font-medium">{t("renewTitle")}</p>
      <p className="text-xs text-muted">{t("renewHint")}</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-sm">
          {t("renewDays")}
          <input
            className="input w-24"
            inputMode="numeric"
            value={days}
            onChange={(e) => setDays(e.target.value)}
          />
        </label>
        <button type="submit" className="btn-secondary" disabled={act.busy}>
          {t("save")}
        </button>
      </div>
      {note ? <span className="text-sm text-muted">{note}</span> : null}
      <ErrorBox error={act.error} />
    </form>
  );
}

/** Клуб (164): за сколько дней до конца срока напомнить продлить — одно на все клубы магазина. */
function ClubWarnBox({ lang }: { lang: SellerLang }) {
  const t = panelT(lang);
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void v4ClubWarnDaysFn().then((r) => {
      if (!live) return;
      setFirst(String(r.first));
      setSecond(r.second == null ? "" : String(r.second));
    });
    return () => {
      live = false;
    };
  }, []);
  const act = useAction(async () => {
    const f = Number(first.trim());
    const raw = second.trim();
    const s = raw ? Number(raw) : null;
    if (
      !Number.isInteger(f) ||
      f < 1 ||
      f > 30 ||
      (s !== null && (!Number.isInteger(s) || s < 1 || s >= f))
    ) {
      setNote(t("clubWarnBad"));
      return;
    }
    const r = await v4SetClubWarnDaysFn({ data: { first: f, second: s } });
    setNote(r.ok ? t("saved") : t("clubWarnBad"));
  });
  return (
    <form
      className="space-y-2 border-t border-line pt-3"
      onSubmit={(e) => {
        e.preventDefault();
        void act.run().catch(() => {});
      }}
    >
      <p className="text-sm font-medium">{t("clubWarnTitle")}</p>
      <p className="text-xs text-muted">{t("clubWarnHint")}</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-sm">
          {t("clubWarnFirst")}
          <input
            className="input w-24"
            inputMode="numeric"
            value={first}
            onChange={(e) => setFirst(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {t("clubWarnSecond")}
          <input
            className="input w-24"
            inputMode="numeric"
            value={second}
            onChange={(e) => setSecond(e.target.value)}
          />
        </label>
        <button type="submit" className="btn-secondary" disabled={act.busy}>
          {t("save")}
        </button>
      </div>
      {note ? <span className="text-sm text-muted">{note}</span> : null}
      <ErrorBox error={act.error} />
    </form>
  );
}

/** «Все языки» ×N (165): одно на магазин, как v3 «Все языки» до оформления. */
function AllLangsBox({ lang }: { lang: SellerLang }) {
  const t = panelT(lang);
  const [on, setOn] = useState<boolean | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void v4AllLangsOfferFn().then((r) => {
      if (live) setOn(r.on);
    });
    return () => {
      live = false;
    };
  }, []);
  const act = useAction(async (next: boolean) => {
    const r = await v4SetAllLangsOfferFn({ data: { on: next } });
    if (r.ok) setOn(next);
    setNote(r.ok ? t("saved") : null);
  });
  return (
    <div className="space-y-2 border-t border-line pt-3">
      <p className="text-sm font-medium">{t("allLangsTitle")}</p>
      <p className="text-xs text-muted">{t("allLangsHint")}</p>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={on === true}
          disabled={on === null || act.busy}
          onChange={(e) => void act.run(e.target.checked).catch(() => {})}
        />
        {t("allLangsOn")}
      </label>
      {note ? <span className="text-sm text-muted">{note}</span> : null}
      <ErrorBox error={act.error} />
    </div>
  );
}

/** Товар-набор (122, модуль bundles): составляющие и штуки; пустой состав — обычный товар. */
function BundleBox({
  productId,
  others,
  lang,
}: {
  productId: string;
  others: ListedProduct[];
  lang: SellerLang;
}) {
  const t = panelT(lang);
  const [rows, setRows] = useState<{ productId: string; qty: string }[]>([]);
  const [canMake, setCanMake] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void v4ProductBundleFn({ data: { productId } }).then((r) => {
      if (!live) return;
      setRows(r.items.map((i) => ({ productId: i.productId, qty: String(i.qty) })));
      setCanMake(r.onHand);
    });
    return () => {
      live = false;
    };
  }, [productId]);
  const act = useAction(async () => {
    const parts = rows
      .filter((r) => r.productId)
      .map((r) => ({ productId: r.productId, qty: Number(r.qty) }));
    if (parts.some((p) => !Number.isInteger(p.qty) || p.qty < 1 || p.qty > 99)) {
      setNote(t("bundleBad"));
      return;
    }
    const r = await v4SetProductBundleFn({ data: { productId, parts } });
    setNote(r.ok ? t("saved") : r.code === "nested" ? t("bundleNested") : t("bundleBad"));
    if (r.ok) setCanMake((await v4ProductBundleFn({ data: { productId } })).onHand);
  });
  if (others.length === 0) return null;
  return (
    <form
      className="space-y-2 border-t border-line pt-3"
      onSubmit={(e) => {
        e.preventDefault();
        void act.run().catch(() => {});
      }}
    >
      <p className="text-sm font-medium">{t("bundleTitle")}</p>
      <p className="text-xs text-muted">{t("bundleHint")}</p>
      {rows.map((row, i) => (
        <div key={i} className="flex flex-wrap gap-2">
          <select
            className="input"
            aria-label={`${t("bundlePart")} ${i + 1}`}
            value={row.productId}
            onChange={(e) => {
              const next = [...rows];
              next[i] = { ...row, productId: e.target.value };
              setRows(next);
            }}
          >
            <option value="">{t("linksNone")}</option>
            {others.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
          <input
            className="input w-20"
            inputMode="numeric"
            aria-label={`${t("bundleQty")} ${i + 1}`}
            value={row.qty}
            onChange={(e) => {
              const next = [...rows];
              next[i] = { ...row, qty: e.target.value };
              setRows(next);
            }}
          />
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        {rows.length < 20 ? (
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setRows([...rows, { productId: "", qty: "1" }])}
          >
            {t("bundleAdd")}
          </button>
        ) : null}
        <button type="submit" className="btn-secondary" disabled={act.busy}>
          {t("bundleSave")}
        </button>
      </div>
      {canMake != null ? (
        <p className="text-xs text-muted">
          {t("bundleCanMake")}: {canMake}
        </p>
      ) : null}
      {note ? <span className="text-sm text-muted">{note}</span> : null}
      <ErrorBox error={act.error} />
    </form>
  );
}

/** «С этим берут» (064): до трёх других живых товаров; сохранение заменяет список. */
function LinksBox({
  productId,
  others,
  lang,
}: {
  productId: string;
  others: ListedProduct[];
  lang: SellerLang;
}) {
  const t = panelT(lang);
  const [picked, setPicked] = useState<string[]>(["", "", ""]);
  const [connected, setConnected] = useState(true);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void v4ProductLinksFn({ data: { productId } }).then((r) => {
      if (!live) return;
      setConnected(r.connected);
      setPicked([0, 1, 2].map((i) => r.related[i]?.id ?? ""));
    });
    return () => {
      live = false;
    };
  }, [productId]);
  const act = useAction(async () => {
    const related = [...new Set(picked.filter(Boolean))];
    const r = await v4SetProductLinksFn({ data: { productId, related } });
    setNote(r.ok ? t("saved") : r.code);
  });
  if (!connected || others.length === 0) return null;
  return (
    <form
      className="space-y-2 border-t border-line pt-3"
      onSubmit={(e) => {
        e.preventDefault();
        void act.run().catch(() => {});
      }}
    >
      <p className="text-sm font-medium">{t("linksTitle")}</p>
      <p className="text-xs text-muted">{t("linksHint")}</p>
      <div className="flex flex-wrap gap-2">
        {picked.map((id, i) => (
          <select
            key={i}
            className="input"
            aria-label={`${t("linksTitle")} ${i + 1}`}
            value={id}
            onChange={(e) => {
              const next = [...picked];
              next[i] = e.target.value;
              setPicked(next);
            }}
          >
            <option value="">{t("linksNone")}</option>
            {others.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        ))}
      </div>
      <button type="submit" className="btn-secondary" disabled={act.busy}>
        {t("linksSave")}
      </button>
      {note ? <span className="ml-2 text-sm text-muted">{note}</span> : null}
      <ErrorBox error={act.error} />
    </form>
  );
}

const LANG_NAME: Record<TextLang, string> = {
  ru: "Русский",
  kk: "Қазақша",
  en: "English",
  uz: "O‘zbekcha",
};
type TextRow = { title: string; description: string };
const emptyRows = (): Record<TextLang, TextRow> => ({
  ru: { title: "", description: "" },
  kk: { title: "", description: "" },
  en: { title: "", description: "" },
  uz: { title: "", description: "" },
});

/** Перевод карточки (065): 4 языка, черновик ИИ по кнопке, сохраняет продавец. */
function TextsBox({ productId, lang }: { productId: string; lang: SellerLang }) {
  const t = panelT(lang);
  const [rows, setRows] = useState(emptyRows);
  const [connected, setConnected] = useState(true);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void v4ProductTextsFn({ data: { productId } }).then((r) => {
      if (!live) return;
      setConnected(r.connected);
      const next = emptyRows();
      for (const x of r.texts) next[x.lang] = { title: x.title, description: x.description ?? "" };
      setRows(next);
    });
    return () => {
      live = false;
    };
  }, [productId]);
  const save = useAction(async () => {
    for (const l of TEXT_LANGS) {
      const row = rows[l];
      const r = await v4SaveProductTextFn({
        data: {
          productId,
          lang: l,
          title: row.title.trim(),
          description: row.description.trim() || null,
        },
      });
      if (!r.ok) {
        setNote(`${LANG_NAME[l]}: ${r.code}`);
        return;
      }
    }
    setNote(t("saved"));
  });
  if (!connected) return null;
  return (
    <form
      className="space-y-2 border-t border-line pt-3"
      onSubmit={(e) => {
        e.preventDefault();
        void save.run().catch(() => {});
      }}
    >
      <p className="text-sm font-medium">{t("textsTitle")}</p>
      <p className="text-xs text-muted">{t("textsHint")}</p>
      {TEXT_LANGS.map((l) => (
        <div key={l} className="grid gap-1">
          <input
            className="input"
            value={rows[l].title}
            maxLength={200}
            aria-label={`${LANG_NAME[l]}: ${t("productTitle")}`}
            placeholder={`${LANG_NAME[l]}: ${t("productTitle")}`}
            onChange={(e) => setRows({ ...rows, [l]: { ...rows[l], title: e.target.value } })}
          />
          <textarea
            className="input min-h-12"
            value={rows[l].description}
            maxLength={4000}
            aria-label={`${LANG_NAME[l]}: ${t("productAbout")}`}
            placeholder={`${LANG_NAME[l]}: ${t("productAbout")}`}
            onChange={(e) => setRows({ ...rows, [l]: { ...rows[l], description: e.target.value } })}
          />
        </div>
      ))}
      <p className="text-sm text-muted">{t("textsDraftOff")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn-secondary" disabled={save.busy}>
          {t("textsSave")}
        </button>
        {note ? <span className="text-sm text-muted">{note}</span> : null}
      </div>
      <ErrorBox error={save.error} />
    </form>
  );
}

/** День открытия урока (066): от старта потока или от покупки; пусто или 0 — сразу. */
function LessonDay({
  lessonId,
  day,
  lang,
}: {
  lessonId: string;
  day: number | null;
  lang: SellerLang;
}) {
  const t = panelT(lang);
  const router = useRouter();
  const [value, setValue] = useState(day == null ? "" : String(day));
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    const n = value.trim() === "" ? null : Number(value);
    if (n !== null && (!Number.isInteger(n) || n < 0 || n > 365)) return;
    const r = await v4LessonDayFn({ data: { lessonId, day: n } });
    setNote(r.ok ? t("saved") : r.code);
    await router.invalidate();
  });
  return (
    <form
      className="flex items-center gap-1 text-xs"
      onSubmit={(e) => {
        e.preventDefault();
        void act.run().catch(() => {});
      }}
    >
      <label className="flex items-center gap-1 text-muted">
        {t("lessonDay")}
        <input
          className="input w-16"
          inputMode="numeric"
          value={value}
          placeholder="0"
          onChange={(e) => setValue(e.target.value)}
        />
      </label>
      <button type="submit" className="btn-secondary" disabled={act.busy}>
        {t("save")}
      </button>
      {note ? <span className="text-muted">{note}</span> : null}
    </form>
  );
}

/** Потоки курса (066): общая дата старта; купившие в набор начинают вместе. */
function StreamsBox({ productId, lang }: { productId: string; lang: SellerLang }) {
  const t = panelT(lang);
  const [streams, setStreams] = useState<CourseStream[]>([]);
  const [connected, setConnected] = useState(true);
  const [clubChat, setClubChat] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [start, setStart] = useState("");
  const [until, setUntil] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const reload = async () => {
    const r = await v4StreamsFn({ data: { productId } });
    setConnected(r.connected);
    setStreams(r.streams);
    setClubChat(r.clubChat);
  };
  useEffect(() => {
    let live = true;
    void v4StreamsFn({ data: { productId } }).then((r) => {
      if (!live) return;
      setConnected(r.connected);
      setStreams(r.streams);
      setClubChat(r.clubChat);
    });
    return () => {
      live = false;
    };
  }, [productId]);
  const add = useAction(async () => {
    if (!title.trim() || !start) return;
    const r = await v4AddStreamFn({
      data: {
        productId,
        title: title.trim(),
        startsAt: new Date(start).toISOString(),
        enrollUntil: until ? new Date(until).toISOString() : null,
      },
    });
    if (!r.ok) setNote(r.code);
    else {
      setTitle("");
      setStart("");
      setUntil("");
      setNote(t("saved"));
    }
    await reload();
  });
  const del = useAction(async (id: string) => {
    await v4DeleteStreamFn({ data: { id } });
    await reload();
  });
  if (!connected) return null;
  const when = (iso: string) => new Date(iso).toLocaleString(lang === "uz" ? "uz-UZ" : lang);
  return (
    <div className="space-y-2 border-t border-line pt-3">
      <p className="text-sm font-medium">{t("clubChatTitle")}</p>
      <p className="text-xs text-muted">{t("clubChatHint")}</p>
      <ChatField
        key={`club-${clubChat ?? ""}`}
        lang={lang}
        label={t("clubChatTitle")}
        value={clubChat}
        save={async (chatId) => (await v4ClubChatFn({ data: { productId, chatId } })).ok}
        onSaved={reload}
      />
      <ClubBotsNote
        key={`bots-${clubChat ?? ""}-${streams.map((s) => s.chatId ?? "").join(",")}`}
        productId={productId}
        lang={lang}
      />
      <p className="text-sm font-medium">{t("streamsTitle")}</p>
      <p className="text-xs text-muted">{t("streamsHint")}</p>
      {streams.length ? (
        <ul className="space-y-1 text-sm">
          {streams.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-2">
              <span>
                <b>{s.title}</b> · {t("streamStart")}: {when(s.startsAt)}
                {s.enrollUntil ? ` · ${t("streamUntil")}: ${when(s.enrollUntil)}` : ""} ·{" "}
                {t("streamStudents")}: {s.students}
              </span>
              <ChatField
                key={`chat-${s.id}-${s.chatId ?? ""}`}
                lang={lang}
                label={t("streamChat")}
                value={s.chatId}
                save={async (chatId) =>
                  (await v4StreamChatFn({ data: { streamId: s.id, chatId } })).ok
                }
                onSaved={reload}
              />
              <button
                type="button"
                className="btn-secondary"
                disabled={del.busy}
                onClick={() => void del.run(s.id).catch(() => {})}
              >
                {t("streamDelete")}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <form
        className="flex flex-wrap items-end gap-2 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          void add.run().catch(() => {});
        }}
      >
        <input
          className="input min-w-0 flex-1"
          value={title}
          maxLength={80}
          placeholder={t("streamName")}
          aria-label={t("streamName")}
          onChange={(e) => setTitle(e.target.value)}
        />
        <label className="flex flex-col gap-1">
          {t("streamStart")}
          <input
            className="input"
            type="datetime-local"
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1">
          {t("streamUntil")}
          <input
            className="input"
            type="datetime-local"
            value={until}
            onChange={(e) => setUntil(e.target.value)}
          />
        </label>
        <button
          type="submit"
          className="btn-secondary"
          disabled={add.busy || !title.trim() || !start}
        >
          {t("streamAdd")}
        </button>
        {note ? <span className="text-muted">{note}</span> : null}
      </form>
      <ErrorBox error={add.error ?? del.error} />
    </div>
  );
}

/** Местное «YYYY-MM-DDTHH:MM» для поля datetime-local из ISO. */
const localInput = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

type LiveDraft = {
  id: string;
  title: string;
  start: string;
  duration: string;
  link: string;
  recording: string;
  streamId: string;
};
const emptyLive = (): LiveDraft => ({
  id: crypto.randomUUID(),
  title: "",
  start: "",
  duration: "",
  link: "",
  recording: "",
  streamId: "",
});

/**
 * Эфиры курса (157): каждый эфир сохраняется своей кнопкой; правка — та же форма
 * с тем же id (повтор запроса безопасен).
 */
function LivesBox({ productId, lang }: { productId: string; lang: SellerLang }) {
  const t = panelT(lang);
  const [lives, setLives] = useState<CourseLive[]>([]);
  const [streams, setStreams] = useState<CourseStream[]>([]);
  const [connected, setConnected] = useState(true);
  const [draft, setDraft] = useState<LiveDraft>(emptyLive);
  const [note, setNote] = useState<string | null>(null);
  const reload = async () => {
    const [l, s] = await Promise.all([
      v4LivesFn({ data: { productId } }),
      v4StreamsFn({ data: { productId } }),
    ]);
    setConnected(l.connected);
    setLives(l.lives);
    setStreams(s.streams);
  };
  useEffect(() => {
    let alive = true;
    void Promise.all([
      v4LivesFn({ data: { productId } }),
      v4StreamsFn({ data: { productId } }),
    ]).then(([l, s]) => {
      if (!alive) return;
      setConnected(l.connected);
      setLives(l.lives);
      setStreams(s.streams);
    });
    return () => {
      alive = false;
    };
  }, [productId]);
  const save = useAction(async () => {
    if (!draft.title.trim() || !draft.start) return;
    const r = await v4SaveLiveFn({
      data: {
        productId,
        streamId: draft.streamId || null,
        id: draft.id,
        title: draft.title.trim(),
        startsAt: new Date(draft.start).toISOString(),
        durationMin: draft.duration ? Number(draft.duration) : null,
        link: draft.link.trim() || null,
        recording: draft.recording.trim() || null,
      },
    });
    if (!r.ok) setNote(t("liveErr"));
    else {
      setDraft(emptyLive());
      setNote(t("saved"));
    }
    await reload();
  });
  const del = useAction(async (id: string) => {
    await v4DeleteLiveFn({ data: { id } });
    if (draft.id === id) setDraft(emptyLive());
    await reload();
  });
  if (!connected) return null;
  const when = (iso: string) => new Date(iso).toLocaleString(lang === "uz" ? "uz-UZ" : lang);
  const editing = lives.some((l) => l.id === draft.id);
  const set = (k: keyof LiveDraft) => (e: { target: { value: string } }) =>
    setDraft((d) => ({ ...d, [k]: e.target.value }));
  return (
    <div className="space-y-2 border-t border-line pt-3">
      <p className="text-sm font-medium">{t("livesTitle")}</p>
      <p className="text-xs text-muted">{t("livesHint")}</p>
      {lives.length ? (
        <ul className="space-y-1 text-sm">
          {lives.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-2">
              <span>
                <b>{l.title}</b> · {when(l.startsAt)}
                {l.streamId
                  ? ` · ${streams.find((s) => s.id === l.streamId)?.title ?? t("liveStream")}`
                  : ""}
                {l.link ? "" : ` · ${t("liveNoLink")}`}
                {l.recording ? " · 🎬" : ""}
              </span>
              <button
                type="button"
                className="btn-secondary"
                onClick={() =>
                  setDraft({
                    id: l.id,
                    title: l.title,
                    start: localInput(l.startsAt),
                    duration: l.durationMin ? String(l.durationMin) : "",
                    link: l.link ?? "",
                    recording: l.recording ?? "",
                    streamId: l.streamId ?? "",
                  })
                }
              >
                {t("productEdit")}
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={del.busy}
                onClick={() => void del.run(l.id).catch(() => {})}
              >
                {t("streamDelete")}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <form
        className="flex flex-wrap items-end gap-2 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          void save.run().catch(() => {});
        }}
      >
        <input
          className="input min-w-0 flex-1"
          value={draft.title}
          maxLength={200}
          placeholder={t("liveName")}
          aria-label={t("liveName")}
          onChange={set("title")}
        />
        <label className="flex flex-col gap-1">
          {t("liveStart")}
          <input
            className="input"
            type="datetime-local"
            value={draft.start}
            onChange={set("start")}
          />
        </label>
        <label className="flex flex-col gap-1">
          {t("liveDuration")}
          <input
            className="input w-24"
            type="number"
            min={15}
            max={720}
            placeholder="180"
            value={draft.duration}
            onChange={set("duration")}
          />
        </label>
        {streams.length ? (
          <label className="flex flex-col gap-1">
            {t("liveStream")}
            <select className="input" value={draft.streamId} onChange={set("streamId")}>
              <option value="">{t("liveAllStudents")}</option>
              {streams.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <input
          className="input min-w-0 flex-1"
          value={draft.link}
          maxLength={500}
          placeholder={`${t("liveLink")} (https://…)`}
          aria-label={t("liveLink")}
          onChange={set("link")}
        />
        <input
          className="input min-w-0 flex-1"
          value={draft.recording}
          maxLength={500}
          placeholder={`${t("liveRecording")} (https://…)`}
          aria-label={t("liveRecording")}
          onChange={set("recording")}
        />
        <button
          type="submit"
          className="btn-secondary"
          disabled={save.busy || !draft.title.trim() || !draft.start}
        >
          {editing ? t("liveSave") : t("liveAdd")}
        </button>
        {note ? <span className="text-muted">{note}</span> : null}
      </form>
      <ErrorBox error={save.error ?? del.error} />
    </div>
  );
}

/** Поле чата (068): id «-100…» или @имя; пусто — убрать чат. */
function ChatField({
  lang,
  label,
  value,
  save,
  onSaved,
}: {
  lang: SellerLang;
  label: string;
  value: string | null;
  save: (chatId: string | null) => Promise<boolean>;
  onSaved: () => Promise<void>;
}) {
  const t = panelT(lang);
  const [chat, setChat] = useState(value ?? "");
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    const v = chat.trim();
    if (v && !CHAT_RE.test(v)) {
      setNote(t("badChat"));
      return;
    }
    const ok = await save(v || null);
    setNote(ok ? t("saved") : t("badChat"));
    if (ok) await onSaved();
  });
  return (
    <form
      className="flex flex-wrap items-center gap-2 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        void act.run().catch(() => {});
      }}
    >
      <input
        className="input w-48"
        value={chat}
        maxLength={40}
        placeholder="-100… / @name"
        aria-label={label}
        onChange={(e) => setChat(e.target.value)}
      />
      <button type="submit" className="btn-secondary" disabled={act.busy}>
        {t("clubChatSave")}
      </button>
      {note ? <span className="text-muted">{note}</span> : null}
      <ErrorBox error={act.error} />
    </form>
  );
}

/**
 * Боты чатов клуба (170): кто шлёт ссылки и исключает, админ ли он в чате.
 * Спрашивает Telegram при открытии; без чатов — ничего не показывает.
 */
function ClubBotsNote({ productId, lang }: { productId: string; lang: SellerLang }) {
  const t = panelT(lang);
  const [bots, setBots] = useState<Awaited<ReturnType<typeof v4ClubBotsFn>> | null>(null);
  useEffect(() => {
    let live = true;
    void v4ClubBotsFn({ data: { productId } })
      .then((r) => {
        if (live) setBots(r);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [productId]);
  if (!bots || !bots.chats.length) return null;
  const main = bots.main ?? t("clubBotMainName");
  const vip = bots.vip ? (bots.vip.bot ?? t("clubBotVipName")) : null;
  const lines: string[] = [];
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
  for (const c of bots.chats) {
    const fill = (k: Parameters<typeof t>[0], bot: string) =>
      cap(t(k).replace("{bot}", bot).replace("{chat}", c.chatId));
    if (c.main !== "admin" && c.vip !== "admin" && c.main !== "unknown" && c.vip !== "unknown") {
      lines.push(t("clubBotsNoAdmin").replace("{chat}", c.chatId));
      continue;
    }
    if (c.main === "not_admin") lines.push(fill("clubBotNotAdmin", main));
    if (c.main === "unknown") lines.push(fill("clubBotUnknown", main));
    if (vip && c.vip === "not_admin") lines.push(fill("clubBotNotAdmin", vip));
    if (vip && c.vip === "unknown") lines.push(fill("clubBotUnknown", vip));
  }
  return (
    <div className="space-y-1 text-xs text-muted">
      <p>{t("clubBotsMain").replace("{main}", main)}</p>
      {vip ? <p>{t("clubBotsVip").replace("{vip}", vip)}</p> : null}
      {lines.length ? (
        lines.map((l) => (
          <p key={l} className="text-danger">
            {l}
          </p>
        ))
      ) : (
        <p>{t("clubBotsOk")}</p>
      )}
    </div>
  );
}

/** Текст и ссылка урока (067): ученик видит их в кабинете, когда урок открылся. */
function LessonContent({ lesson, lang }: { lesson: LessonRow; lang: SellerLang }) {
  const t = panelT(lang);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState(lesson.body ?? "");
  const [link, setLink] = useState(lesson.link ?? "");
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    const r = await v4LessonContentFn({
      data: { lessonId: lesson.id, body: body.trim() || null, link: link.trim() || null },
    });
    setNote(r.ok ? t("saved") : r.code);
    await router.invalidate();
  });
  if (!open)
    return (
      <button type="button" className="btn-secondary text-xs" onClick={() => setOpen(true)}>
        {t("lessonContent")}
      </button>
    );
  return (
    <form
      className="grid w-full gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        void act.run().catch(() => {});
      }}
    >
      <textarea
        className="input min-h-16"
        value={body}
        maxLength={4000}
        aria-label={t("lessonBody")}
        placeholder={t("lessonBody")}
        onChange={(e) => setBody(e.target.value)}
      />
      <input
        className="input"
        value={link}
        maxLength={500}
        aria-label={t("lessonLink")}
        placeholder={t("lessonLink")}
        onChange={(e) => setLink(e.target.value)}
      />
      <div className="flex items-center gap-2">
        <button type="submit" className="btn-secondary" disabled={act.busy}>
          {t("save")}
        </button>
        {note ? <span className="text-xs text-muted">{note}</span> : null}
      </div>
      <ErrorBox error={act.error} />
    </form>
  );
}

/**
 * Тест к уроку (156), тот же редактор, что в курсе v3: ученик проходит тест в чате
 * бота, урок засчитывает только пройденный тест. Пустой тест — убрать.
 */
function LessonQuizBox({ lesson, lang }: { lesson: LessonRow; lang: SellerLang }) {
  const t = panelT(lang);
  const at = adminT(lang);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [quiz, setQuiz] = useState<LessonQuiz | undefined>(lesson.quiz ?? undefined);
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    const r = await v4LessonQuizFn({ data: { lessonId: lesson.id, quiz: quiz ?? null } });
    setNote(
      r.ok
        ? t("saved")
        : r.code === "bad_quiz"
          ? at("err.course.badQuiz", { lesson: lesson.position, question: r.question ?? 1 })
          : r.code,
    );
    await router.invalidate();
  });
  if (!open)
    return (
      <button type="button" className="btn-secondary text-xs" onClick={() => setOpen(true)}>
        🧪 {at("school.quizTitle")}
        {lesson.quiz ? ` · ${lesson.quiz.questions.length}` : ""}
      </button>
    );
  return (
    <form
      className="grid w-full gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        void act.run().catch(() => {});
      }}
    >
      <LessonQuizEditor
        lessonId={lesson.id}
        quiz={quiz}
        onChange={setQuiz}
        t={at}
        hint={at("school.quizHintV4")}
      />
      <div className="flex items-center gap-2">
        <button type="submit" className="btn-secondary" disabled={act.busy}>
          {t("save")}
        </button>
        {note ? <span className="text-xs text-muted">{note}</span> : null}
      </div>
      <ErrorBox error={act.error} />
    </form>
  );
}

/**
 * Фото товара (079): файл уходит прямо в хранилище по подписанной ссылке,
 * затем ключи пишутся товару. Новое фото добавляется в конец списка.
 */
function PhotosBox({ productId, lang }: { productId: string; lang: SellerLang }) {
  const t = panelT(lang);
  const router = useRouter();
  const [keys, setKeys] = useState<string[]>([]);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void v4ProductPhotosFn({ data: { productId } }).then((r) => {
      if (!live) return;
      setConnected(r.connected);
      setKeys(r.keys);
    });
    return () => {
      live = false;
    };
  }, [productId]);
  const save = async (next: string[]) => {
    const r = await v4SetProductPhotosFn({ data: { productId, keys: next } });
    if (r.ok) setKeys(next);
    setNote(r.ok ? t("saved") : r.code);
    await router.invalidate();
  };
  const act = useAction(async (file: File) => {
    const at = adminT(lang);
    const key = await uploadFile("image", file, at, (status) =>
      at("product.uploadFailed", { status }),
    );
    await save([...keys, key].slice(-10));
  });
  const clear = useAction(async () => save([]));
  // Пока старые фото не прочитаны, новое не пишем: оно заменило бы их.
  if (!connected) return null;
  return (
    <div className="space-y-2 border-t border-line pt-3">
      <p className="text-sm font-medium">{t("photosTitle")}</p>
      {keys.length ? (
        <p className="text-xs text-muted">{t("photosCount").replace("{n}", String(keys.length))}</p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <label className="btn-secondary cursor-pointer">
          {t("photosAdd")}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            disabled={act.busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void act.run(file).catch(() => {});
            }}
          />
        </label>
        <button
          type="button"
          className="btn-ghost text-sm"
          disabled={clear.busy}
          onClick={() => void clear.run().catch(() => {})}
        >
          {t("photosClear")}
        </button>
        {note ? <span className="text-sm text-muted">{note}</span> : null}
      </div>
      <ErrorBox error={act.error ?? clear.error} />
    </div>
  );
}

/**
 * Видео-кружок товара (139): квадратное mp4 до минуты. В Telegram приходит
 * под карточкой товара, когда покупатель её открывает.
 */
function CircleBox({ productId, lang }: { productId: string; lang: SellerLang }) {
  const t = panelT(lang);
  const [key, setKey] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void v4ProductCircleFn({ data: { productId } }).then((r) => {
      if (!live) return;
      setKey(r.key);
      setLoaded(true);
    });
    return () => {
      live = false;
    };
  }, [productId]);
  const save = async (next: string | null) => {
    const r = await v4SetProductCircleFn({ data: { productId, key: next } });
    if (r.ok) setKey(next);
    setNote(r.ok ? t("saved") : r.code);
  };
  const act = useAction(async (file: File) => {
    const at = adminT(lang);
    const uploaded = await uploadFile("circle", file, at, (status) =>
      at("product.uploadFailed", { status }),
    );
    await save(uploaded);
  });
  const clear = useAction(async () => save(null));
  if (!loaded) return null;
  return (
    <div className="space-y-2 border-t border-line pt-3">
      <p className="text-sm font-medium">{t("circleTitle")}</p>
      <p className="text-xs text-muted">{t(key ? "circleOn" : "circleHint")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="btn-secondary cursor-pointer">
          {t("circleAdd")}
          <input
            type="file"
            accept="video/mp4"
            className="sr-only"
            disabled={act.busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void act.run(file).catch(() => {});
            }}
          />
        </label>
        {key ? (
          <button
            type="button"
            className="btn-ghost text-sm"
            disabled={clear.busy}
            onClick={() => void clear.run().catch(() => {})}
          >
            {t("circleClear")}
          </button>
        ) : null}
        {note ? <span className="text-sm text-muted">{note}</span> : null}
      </div>
      <ErrorBox error={act.error ?? clear.error} />
    </div>
  );
}

/** Файлы цифрового товара (079): выдаются в кабинете покупателя по языку. */
function FilesBox({ productId, lang }: { productId: string; lang: SellerLang }) {
  const t = panelT(lang);
  const [files, setFiles] = useState<
    { id: string; language: TextLang | null; fileName: string; fileBytes: number | null }[]
  >([]);
  const [connected, setConnected] = useState(true);
  const [fileLang, setFileLang] = useState<TextLang | "">("");
  const [note, setNote] = useState<string | null>(null);
  const reload = async () => {
    const r = await v4ProductFilesFn({ data: { productId } });
    setConnected(r.connected);
    setFiles(r.files);
  };
  useEffect(() => {
    let live = true;
    void v4ProductFilesFn({ data: { productId } }).then((r) => {
      if (!live) return;
      setConnected(r.connected);
      setFiles(r.files);
    });
    return () => {
      live = false;
    };
  }, [productId]);
  const add = useAction(async (file: File) => {
    const at = adminT(lang);
    const key = await uploadFile("file", file, at, (status) =>
      at("product.uploadFailed", { status }),
    );
    const r = await v4AddProductFileFn({
      data: {
        productId,
        key,
        fileName: file.name.slice(0, 200) || "file",
        fileBytes: file.size,
        language: fileLang || null,
      },
    });
    setNote(r.ok ? t("saved") : r.code);
    await reload();
  });
  const remove = useAction(async (fileId: string) => {
    await v4RemoveProductFileFn({ data: { fileId } });
    await reload();
  });
  if (!connected) return null;
  return (
    <div className="space-y-2 border-t border-line pt-3">
      <p className="text-sm font-medium">{t("filesTitle")}</p>
      <p className="text-xs text-muted">{t("filesHint")}</p>
      {files.length === 0 ? (
        <p className="text-sm text-muted">{t("filesNone")}</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {files.map((f) => (
            <li key={f.id} className="flex items-center gap-2">
              <span>
                {f.fileName}
                {f.language ? ` · ${LANG_NAME[f.language]}` : ""}
              </span>
              <button
                type="button"
                className="btn-ghost text-xs"
                disabled={remove.busy}
                onClick={() => void remove.run(f.id).catch(() => {})}
              >
                {t("filesRemove")}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <select
          className="input"
          aria-label={t("filesAnyLang")}
          value={fileLang}
          onChange={(e) => setFileLang(e.target.value as TextLang | "")}
        >
          <option value="">{t("filesAnyLang")}</option>
          {TEXT_LANGS.map((l) => (
            <option key={l} value={l}>
              {LANG_NAME[l]}
            </option>
          ))}
        </select>
        <label className="btn-secondary cursor-pointer">
          {t("filesAdd")}
          <input
            type="file"
            className="sr-only"
            disabled={add.busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void add.run(file).catch(() => {});
            }}
          />
        </label>
        {note ? <span className="text-sm text-muted">{note}</span> : null}
      </div>
      <ErrorBox error={add.error ?? remove.error} />
    </div>
  );
}
