import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { v4ProductLinksFn, v4SetProductLinksFn } from "@/app/admin/v4-links.functions";
import {
  v4ProductTextsFn,
  v4SaveProductTextFn,
  v4TranslateProductFn,
} from "@/app/admin/v4-texts.functions";
import {
  v4AddLessonFn,
  v4SaveProductFn,
  v4StockFn,
  v4StocktakeFn,
} from "@/app/admin/v4-today.functions";
import { ErrorBox, useAction } from "@/app/ui";
import { panelT } from "@/v4/screens/panel-texts";
import { warehouseLine } from "@/v4/screens/school-stock";
import type { SellerLang } from "@/v4/screens/screens";
import type { LessonRow, ListedProduct } from "@/v4/core/platform";
import { TEXT_LANGS, type TextLang } from "@/v4/seller/product-texts";

function minorOf(raw: string): number | null {
  const n = Number(raw.replace(",", "."));
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}

/** Товары v4: создать, править, склад и уроки клуба (страница «Каталог (v4)»). */
export function V4ProductDesk({
  products,
  lessons,
  lang,
}: {
  products: ListedProduct[];
  lessons: LessonRow[];
  lang: SellerLang;
}) {
  const t = panelT(lang);
  const router = useRouter();
  const [productId, setProductId] = useState<string | null>(null);
  const current = products.find((p) => p.id === productId) ?? null;
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<"file" | "club">("file");
  const [price, setPrice] = useState("");
  const [about, setAbout] = useState("");
  const [track, setTrack] = useState(false);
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
        trackStock: track,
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
      }
    }
    await router.invalidate();
  });
  function edit(p: ListedProduct) {
    setProductId(p.id);
    setTitle(p.title);
    setKind(p.kind === "club" ? "club" : "file");
    setPrice((p.priceMinor / 100).toFixed(2));
    setAbout(p.description ?? "");
    setTrack(p.trackStock);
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
            }}
          >
            {t("productNew")}
          </button>
        </div>
      ) : null}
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
            onChange={(e) => setKind(e.target.value === "club" ? "club" : "file")}
          >
            <option value="file">{t("kindFile")}</option>
            <option value="club">{t("kindClub")}</option>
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
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={track} onChange={(e) => setTrack(e.target.checked)} />
          {t("productTrack")}
        </label>
        <button type="submit" className="btn-primary w-fit" disabled={act.busy || !title.trim()}>
          {t("save")}
        </button>
        {note ? <span className="text-sm text-muted">{note}</span> : null}
        <ErrorBox error={act.error} />
      </form>
      {current ? (
        <LinksBox
          key={current.id}
          productId={current.id}
          others={products.filter((p) => p.id !== current.id && p.status === "active")}
          lang={lang}
        />
      ) : null}
      {current ? <TextsBox key={`t-${current.id}`} productId={current.id} lang={lang} /> : null}
      {current?.trackStock ? <StockBox productId={current.id} lang={lang} /> : null}
      {current?.kind === "club" ? (
        <LessonBox
          lang={lang}
          productId={current.id}
          lessons={lessons.filter((l) => l.productId === current.id)}
        />
      ) : null}
    </div>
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
            <li key={l.id}>
              {l.position}. {l.title}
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
  const draft = useAction(async () => {
    const r = await v4TranslateProductFn({ data: { productId } });
    if (!r.ok) {
      setNote(r.code === "parked" ? t("textsDraftOff") : r.code);
      return;
    }
    const next = emptyRows();
    for (const x of r.drafts) next[x.lang] = { title: x.title, description: x.description ?? "" };
    setRows(next);
    setNote(t("textsDraftReady"));
  });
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
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn-secondary"
          disabled={draft.busy}
          onClick={() => void draft.run().catch(() => {})}
        >
          {t("textsDraft")}
        </button>
        <button type="submit" className="btn-secondary" disabled={save.busy}>
          {t("textsSave")}
        </button>
        {note ? <span className="text-sm text-muted">{note}</span> : null}
      </div>
      <ErrorBox error={draft.error ?? save.error} />
    </form>
  );
}
