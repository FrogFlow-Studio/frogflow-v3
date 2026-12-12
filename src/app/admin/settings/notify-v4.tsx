import { useEffect, useState } from "react";
import { Card, ErrorBox, useAction } from "@/app/ui";
import { v4NotifyPrefsFn, v4NotifyPrefsReadFn } from "@/app/admin/v4-notify-prefs.functions";
import { adminT } from "@/app/i18n/admin";
import { roleAllows } from "@/core/auth/roles";
import { HelpTip } from "@/app/admin/help-panel";
import { settingsRoute } from "./route";

const KINDS = ["receipts", "questions", "orders", "stock"] as const;
type Prefs = Record<(typeof KINDS)[number], boolean>;

/**
 * Уведомления продавцу магазина на v4: четыре галочки (чеки, вопросы, заказы,
 * остатки). Снятая галочка не пускает сообщение (`notify_allowed`). Менеджер и
 * выше меняют, остальные видят.
 */
export function V4NotifyCard() {
  const { shop } = settingsRoute.useRouteContext();
  const t = adminT(shop.locale);
  const [p, setP] = useState<Prefs | null>(null);
  const [saved, setSaved] = useState(false);
  const load = useAction(async () => setP(await v4NotifyPrefsReadFn()));
  useEffect(() => {
    void load.run().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const canEdit = roleAllows(shop.role, "manager");
  const save = useAction(async () => {
    if (!p) return;
    const r = await v4NotifyPrefsFn({ data: p });
    setSaved(r.ok);
  });
  if (!p)
    return (
      <Card title={t("settings.notify.title")}>
        {load.error ? <ErrorBox error={load.error} /> : "…"}
      </Card>
    );
  return (
    <Card title={t("settings.notify.title")} className="lg:col-span-2">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setSaved(false);
          void save.run().catch(() => {});
        }}
      >
        <p className="text-sm text-muted">
          {t("settings.notify.v4.intro")} <HelpTip article="settings-bots" anchor="notify-v4" />
        </p>
        {KINDS.map((k) => (
          <label key={k} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={p[k]}
              disabled={!canEdit}
              onChange={(e) => {
                setSaved(false);
                setP({ ...p, [k]: e.target.checked });
              }}
            />
            {t(`settings.notify.v4.${k}`)}
          </label>
        ))}
        {canEdit && (
          <div className="flex items-center gap-3">
            <button className="btn-primary" disabled={save.busy}>
              {t("common.save")}
            </button>
            {saved && <span className="text-sm text-ok">{t("settings.saved")}</span>}
          </div>
        )}
        <ErrorBox error={save.error} />
      </form>
    </Card>
  );
}
