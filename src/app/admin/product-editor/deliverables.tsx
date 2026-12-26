import type { Dispatch, ReactNode, SetStateAction } from "react";
import { HelpTip } from "@/app/admin/help-panel";
import type { AdminT } from "@/app/i18n/admin";
import { Badge, Card } from "@/app/ui";
import { MATERIAL_NOTE_MAX, sameVariant } from "@/core/catalog/material-meta";
import { localeNames, type Locale } from "@/core/i18n/locale";
import type { Mat, Variant } from "./parts";

/**
 * «Что получит покупатель»: варианты товара и файлы по языкам в одном месте.
 * Блок — вариант (название и цена) или «для всех вариантов», внутри — строка на
 * каждый язык со своими файлами. Без вариантов — один блок с языками.
 */
export function DeliverablesCard({
  variants,
  setVariants,
  materials,
  setMaterials,
  languages,
  onUpload,
  busy,
  footer,
  allowVariants = true,
  t,
}: {
  variants: Variant[];
  setVariants: Dispatch<SetStateAction<Variant[]>>;
  materials: Mat[];
  setMaterials: Dispatch<SetStateAction<Mat[]>>;
  /** Языки, на которые можно загрузить файл (модуль «Языки» добавляет en и uz). */
  languages: readonly Locale[];
  onUpload: (files: FileList | null, lang: Locale, variant: string | null) => void;
  busy: boolean;
  footer?: ReactNode;
  /** false — без вариантов (старые файлы курса): один блок, кнопки «+ Вариант» нет. */
  allowVariants?: boolean;
  t: AdminT;
}) {
  const shown = allowVariants ? variants : [];
  const named = shown.filter((v) => v.name.trim());
  const hasVariants = named.length > 0;
  // Файл без варианта (или любой, пока вариантов нет) — общий.
  const isCommon = (m: Mat) =>
    !hasVariants || !m.variant?.trim() || !named.some((v) => sameVariant(v.name, m.variant));
  const commonFiles = materials.filter(isCommon);
  // Языки, на которых уже лежит хоть один файл, видны всегда, даже без модуля.
  const langs = [
    ...languages,
    ...[...new Set(materials.map((m) => m.language))].filter((l) => !languages.includes(l)),
  ];

  const removeFile = (filePath: string) =>
    setMaterials((x) => x.filter((m) => m.filePath !== filePath));
  const setNote = (filePath: string, note: string) =>
    setMaterials((x) => x.map((m) => (m.filePath === filePath ? { ...m, note } : m)));

  const rows = (files: Mat[], variant: string | null, canUpload: boolean) => (
    <ul className="divide-y divide-line">
      {langs.map((l) => {
        const own = files.filter((m) => m.language === l);
        return (
          <li key={l} className="flex flex-col gap-2 py-2 sm:flex-row sm:items-start">
            <span className="w-28 shrink-0 pt-1.5 text-sm font-medium">{localeNames[l]}</span>
            <div className="min-w-0 flex-1 space-y-2">
              {own.length === 0 && (
                <p className="pt-1.5 text-xs text-muted">{t("product.deliverNoFile")}</p>
              )}
              {own.map((m) => (
                <div key={m.filePath} className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 max-w-full truncate text-sm sm:max-w-[16rem]">
                    {m.fileName ?? m.filePath.split("/").pop()}
                  </span>
                  <input
                    className="input min-w-0 flex-1 basis-48 text-sm"
                    placeholder={t("product.fileNote")}
                    aria-label={t("product.fileNoteLabel")}
                    maxLength={MATERIAL_NOTE_MAX}
                    value={m.note ?? ""}
                    onChange={(e) => setNote(m.filePath, e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn-ghost"
                    aria-label={t("product.fileRemove")}
                    onClick={() => removeFile(m.filePath)}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
            {canUpload && (
              <label
                className={`btn-secondary shrink-0 cursor-pointer text-xs ${busy ? "pointer-events-none opacity-50" : ""}`}
              >
                {t("product.deliverAddFile")}
                <input
                  type="file"
                  multiple
                  className="hidden"
                  disabled={busy}
                  onChange={(e) => {
                    onUpload(e.target.files, l, variant);
                    e.target.value = "";
                  }}
                />
              </label>
            )}
          </li>
        );
      })}
    </ul>
  );

  const nothingAtAll = materials.length === 0;

  return (
    <Card
      title={t("product.card.deliver")}
      help={<HelpTip article="products" anchor="files" />}
      actions={
        nothingAtAll ? (
          <Badge tone="danger">{t("product.needFile")}</Badge>
        ) : (
          <Badge tone="ok">{materials.length}</Badge>
        )
      }
    >
      <p className="mb-3 text-sm text-muted">
        {t(hasVariants ? "product.deliverHintVariants" : "product.deliverHint")}
      </p>
      <div className="space-y-3">
        <section className="rounded-lg border border-line p-3">
          {hasVariants && (
            <h3 className="mb-1 text-sm font-semibold">{t("product.fileVariantAll")}</h3>
          )}
          {rows(commonFiles, null, true)}
        </section>
        {shown.map((v, i) => {
          const name = v.name.trim();
          const own = name
            ? materials.filter((m) => !isCommon(m) && sameVariant(m.variant, v.name))
            : [];
          const empty = name !== "" && own.length === 0 && commonFiles.length === 0;
          return (
            <section
              key={i}
              data-testid="deliver-variant"
              className={`rounded-lg border p-3 ${empty ? "border-danger/60" : "border-line"}`}
            >
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <input
                  className="input flex-1 font-medium"
                  placeholder={t("product.variantName")}
                  aria-label={t("product.variantName")}
                  value={v.name}
                  onChange={(e) => {
                    const next = e.target.value;
                    // Файлы варианта идут за ним при переименовании.
                    setMaterials((x) =>
                      x.map((m) =>
                        name && sameVariant(m.variant, v.name) ? { ...m, variant: next } : m,
                      ),
                    );
                    setVariants((x) => x.map((y, j) => (j === i ? { ...y, name: next } : y)));
                  }}
                />
                <div className="flex items-center gap-2">
                  <input
                    className="input w-28 sm:w-32"
                    type="number"
                    min={0}
                    step="0.01"
                    placeholder="0"
                    aria-label={t("product.variantPrice")}
                    value={v.price}
                    onChange={(e) =>
                      setVariants((x) =>
                        x.map((y, j) => (j === i ? { ...y, price: Number(e.target.value) } : y)),
                      )
                    }
                  />
                  <button
                    type="button"
                    className="btn-ghost"
                    aria-label={t("product.variantRemove")}
                    onClick={() => {
                      if (
                        own.length > 0 &&
                        !confirm(t("product.variantDeleteFiles", { name, n: own.length }))
                      )
                        return;
                      if (own.length > 0) setMaterials((x) => x.filter((m) => !own.includes(m)));
                      setVariants((x) => x.filter((_, j) => j !== i));
                    }}
                  >
                    ✕
                  </button>
                </div>
              </div>
              {empty && (
                <p className="mt-2 text-xs text-danger">
                  {t("product.variantNoFiles", { names: name })}
                </p>
              )}
              {name ? (
                rows(own, name, true)
              ) : (
                <p className="mt-2 text-xs text-muted">{t("product.deliverNameFirst")}</p>
              )}
            </section>
          );
        })}
        {allowVariants && (
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setVariants((x) => [...x, { name: "", price: 0 }])}
          >
            {t("product.addVariant")}
          </button>
        )}
      </div>
      {footer}
    </Card>
  );
}
