import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { Card, useAction } from "@/app/ui";
import { canEdit, type AdminRole } from "@/core/auth/roles";
import type { WinbackConfig } from "@/v4/core/winback";
import { panelT } from "@/v4/screens/panel-texts";
import type { SellerLang } from "@/v4/screens/screens";
import { v4SaveWinbackFn } from "./v4-winback.functions";

/** Карточка «Вернуть ушедших» (125) на странице «Покупатели (v4)». */
export function WinbackCard({
  initial,
  locale,
  role,
}: {
  initial: WinbackConfig;
  locale: SellerLang;
  role: AdminRole;
}) {
  const t = panelT(locale);
  const router = useRouter();
  const editable = canEdit(role);
  const [enabled, setEnabled] = useState(initial.enabled);
  const [days1, setDays1] = useState(String(initial.days1));
  const [text1, setText1] = useState(initial.text1);
  const [days2, setDays2] = useState(initial.days2 == null ? "" : String(initial.days2));
  const [text2, setText2] = useState(initial.text2);
  const [promo, setPromo] = useState(initial.promo);
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    const d1 = Number(days1);
    const d2 = days2.trim() === "" ? null : Number(days2);
    const ok =
      Number.isInteger(d1) &&
      d1 >= 3 &&
      d1 <= 365 &&
      (d2 === null || (Number.isInteger(d2) && d2 > d1 && d2 <= 365)) &&
      text1.trim() !== "" &&
      text2.trim() !== "" &&
      promo.trim().length <= 40;
    if (!ok) {
      setNote(t("wbBad"));
      return;
    }
    const r = await v4SaveWinbackFn({
      data: { enabled, days1: d1, text1, days2: d2, text2, promo },
    });
    setNote(r.ok ? t("wbSaved") : t("wbBad"));
    if (r.ok) await router.invalidate();
  });
  return (
    <div className="mb-4">
      <Card title={t("wbTitle")}>
        <p className="mb-2 text-sm text-gray-600">{t("wbHint")}</p>
        <form
          className="grid gap-2 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            void act.run().catch(() => setNote(t("wbBad")));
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
            {t("wbDays1")}
            <input
              className="input w-24"
              inputMode="numeric"
              disabled={!editable}
              value={days1}
              onChange={(e) => setDays1(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1">
            {t("wbText1")}
            <textarea
              className="input"
              rows={2}
              maxLength={1000}
              disabled={!editable}
              value={text1}
              onChange={(e) => setText1(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1">
            {t("wbDays2")}
            <input
              className="input w-24"
              inputMode="numeric"
              disabled={!editable}
              value={days2}
              onChange={(e) => setDays2(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1">
            {t("wbText2")}
            <textarea
              className="input"
              rows={2}
              maxLength={1000}
              disabled={!editable}
              value={text2}
              onChange={(e) => setText2(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1">
            {t("wbPromo")}
            <input
              className="input w-40"
              maxLength={40}
              disabled={!editable}
              value={promo}
              onChange={(e) => setPromo(e.target.value)}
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
