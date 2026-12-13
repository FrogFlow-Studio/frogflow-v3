import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { Card, useAction } from "@/app/ui";
import { canEdit, type AdminRole } from "@/core/auth/roles";
import type { SimilarMaterials } from "@/v4/core/similar";
import { panelT } from "@/v4/screens/panel-texts";
import type { SellerLang } from "@/v4/screens/screens";
import { v4SaveSimilarFn } from "./v4-similar.functions";

/** Карточка «Похожие материалы» (145) на странице «Покупатели (v4)». */
export function SimilarCard({
  initial,
  locale,
  role,
}: {
  initial: SimilarMaterials;
  locale: SellerLang;
  role: AdminRole;
}) {
  const t = panelT(locale);
  const router = useRouter();
  const editable = canEdit(role);
  const [enabled, setEnabled] = useState(initial.enabled);
  const [text, setText] = useState(initial.text);
  const [days, setDays] = useState(String(initial.days));
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    const d = Number(days);
    if (!text.trim() || text.trim().length > 1000 || !Number.isInteger(d) || d < 1 || d > 60) {
      setNote(t("smBad"));
      return;
    }
    const r = await v4SaveSimilarFn({ data: { enabled, days: d, text } });
    setNote(r.ok ? t("wbSaved") : t("smBad"));
    if (r.ok) await router.invalidate();
  });
  return (
    <div className="mb-4">
      <Card title={t("smTitle")}>
        <p className="mb-2 text-sm text-gray-600">{t("smHint")}</p>
        <form
          className="grid gap-2 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            void act.run().catch(() => setNote(t("smBad")));
          }}
        >
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              disabled={!editable}
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
            />
            {t("wbOn")}
          </label>
          <label className="flex flex-col gap-1">
            {t("bdText")}
            <textarea
              className="input"
              rows={2}
              maxLength={1000}
              disabled={!editable}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1">
            {t("smDays")}
            <input
              className="input w-24"
              type="number"
              min={1}
              max={60}
              disabled={!editable}
              value={days}
              onChange={(e) => setDays(e.target.value)}
            />
          </label>
          <div className="flex items-center gap-2">
            {editable ? (
              <button type="submit" className="btn-primary" disabled={act.busy}>
                {t("wbSave")}
              </button>
            ) : null}
            {note ? <span>{note}</span> : null}
          </div>
        </form>
      </Card>
    </div>
  );
}
