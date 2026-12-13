import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { Card, useAction } from "@/app/ui";
import { canEdit, type AdminRole } from "@/core/auth/roles";
import type { BirthdayGreeting } from "@/v4/core/birthday";
import { panelT } from "@/v4/screens/panel-texts";
import type { SellerLang } from "@/v4/screens/screens";
import { v4SaveBirthdayFn } from "./v4-birthday.functions";

/** Карточка «Поздравить с днём рождения» (143) на странице «Покупатели (v4)». */
export function BirthdayCard({
  initial,
  locale,
  role,
}: {
  initial: BirthdayGreeting;
  locale: SellerLang;
  role: AdminRole;
}) {
  const t = panelT(locale);
  const router = useRouter();
  const editable = canEdit(role);
  const [enabled, setEnabled] = useState(initial.enabled);
  const [text, setText] = useState(initial.text);
  const [promo, setPromo] = useState(initial.promo);
  const [note, setNote] = useState<string | null>(null);
  const act = useAction(async () => {
    if (!text.trim() || text.trim().length > 2000 || promo.trim().length > 40) {
      setNote(t("bdBad"));
      return;
    }
    const r = await v4SaveBirthdayFn({ data: { enabled, text, promo } });
    setNote(r.ok ? t("wbSaved") : t("bdBad"));
    if (r.ok) await router.invalidate();
  });
  return (
    <div className="mb-4">
      <Card title={t("bdTitle")}>
        <p className="mb-2 text-sm text-gray-600">{t("bdHint")}</p>
        <form
          className="grid gap-2 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            void act.run().catch(() => setNote(t("bdBad")));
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
              maxLength={2000}
              disabled={!editable}
              value={text}
              onChange={(e) => setText(e.target.value)}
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
