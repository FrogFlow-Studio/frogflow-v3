import { useState } from "react";
import { v4OrderDocFn, v4OrderLegalFn, v4SaveOrderLegalFn } from "@/app/admin/v4-docs.functions";
import { useAction } from "@/app/ui";
import { panelT } from "@/v4/screens/panel-texts";
import type { SellerLang } from "@/v4/screens/screens";

type Legal = Awaited<ReturnType<typeof v4OrderLegalFn>>;

/**
 * Счёт и акт для покупателя-организации (136): реквизиты покупателя на заказе
 * и PDF на языке панели. Открывается по клику — реквизиты читаются тогда же.
 */
export function V4DocsForm({
  orderId,
  lang,
  canEdit,
}: {
  orderId: string;
  lang: SellerLang;
  canEdit: boolean;
}) {
  const t = panelT(lang);
  const [info, setInfo] = useState<Legal | undefined>(undefined);
  const [company, setCompany] = useState("");
  const [taxId, setTaxId] = useState("");
  const [address, setAddress] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const load = useAction(async () => {
    const r = await v4OrderLegalFn({ data: { orderId } });
    setInfo(r);
    setCompany(r?.legal?.company ?? "");
    setTaxId(r?.legal?.taxId ?? "");
    setAddress(r?.legal?.address ?? "");
  });
  const save = useAction(async () => {
    const r = await v4SaveOrderLegalFn({
      data: { orderId, company, taxId, address, rev: info?.legal?.rev ?? null },
    });
    if (!r.ok) return setNote(r.code);
    if (r.value === "stale") return setNote(t("dcStale"));
    setNote(t("dcSaved"));
    await load.run();
  });
  const download = useAction(async (kind: "invoice" | "act") => {
    const r = await v4OrderDocFn({ data: { orderId, kind, lang } });
    if (!r.ok) return setNote(r.code === "no_legal" ? t("dcNoLegal") : r.code);
    const bytes = Uint8Array.from(atob(r.base64), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = r.filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  });
  return (
    <details
      onToggle={(e) => {
        if ((e.currentTarget as HTMLDetailsElement).open && info === undefined)
          void load.run().catch(() => {});
      }}
    >
      <summary className="cursor-pointer text-sm">{t("dcTitle")}</summary>
      {info === undefined ? (
        <p className="text-sm text-muted">…</p>
      ) : (
        <form
          className="mt-2 flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setNote(null);
            void save.run().catch(() => {});
          }}
        >
          <p className="text-sm text-muted">{t("dcHint")}</p>
          <input
            className="input"
            aria-label={t("dcCompany")}
            placeholder={t("dcCompany")}
            value={company}
            maxLength={300}
            disabled={!canEdit}
            onChange={(e) => setCompany(e.target.value)}
          />
          <input
            className="input max-w-xs"
            aria-label={t("dcTaxId")}
            placeholder={t("dcTaxId")}
            value={taxId}
            maxLength={32}
            disabled={!canEdit}
            onChange={(e) => setTaxId(e.target.value)}
          />
          <input
            className="input"
            aria-label={t("dcAddress")}
            placeholder={t("dcAddress")}
            value={address}
            maxLength={500}
            disabled={!canEdit}
            onChange={(e) => setAddress(e.target.value)}
          />
          <div className="flex flex-wrap items-center gap-2">
            {canEdit ? (
              <button
                type="submit"
                className="btn-secondary"
                disabled={save.busy || !company.trim()}
              >
                {t("dcSave")}
              </button>
            ) : null}
            <button
              type="button"
              className="btn-secondary"
              disabled={download.busy || !info?.legal}
              onClick={() => void download.run("invoice").catch(() => {})}
            >
              {t("dcInvoice")}
            </button>
            {info?.canAct ? (
              <button
                type="button"
                className="btn-secondary"
                disabled={download.busy || !info.legal}
                onClick={() => void download.run("act").catch(() => {})}
              >
                {t("dcAct")}
              </button>
            ) : (
              <span className="text-sm text-muted">{t("dcActLater")}</span>
            )}
            {note ? (
              <span className="text-muted" role="status">
                {note}
              </span>
            ) : null}
          </div>
        </form>
      )}
    </details>
  );
}
