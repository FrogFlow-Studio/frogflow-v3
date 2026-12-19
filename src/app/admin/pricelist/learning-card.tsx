import { useEffect, useState } from "react";
import {
  consultantLearningFn,
  decideConsultantExampleFn,
  savePlaybooksFn,
  setConsultantLearningFn,
} from "../pricelist.functions";
import { Badge, Card, ErrorBox, Field, useAction } from "@/app/ui";
import { type AdminKey } from "@/app/i18n/admin";
import { type CardProps } from "./shared";

/**
 * «Обучение консультанта» (этап 6 переделки): ответы менеджеров на одобрение,
 * галочка недельного разбора и свои тексты сценариев продаж. Список читается
 * отдельным вызовом — в парах слова покупателей, роли «просмотр» он закрыт.
 */
export function LearningCard({ t, canEdit }: Omit<CardProps, "onDone" | "data">) {
  type Learning = Awaited<ReturnType<typeof consultantLearningFn>>;
  const [data, setData] = useState<Learning | null>(null);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  // resetTexts: тексты карточек с сервера — только при открытии и после сохранения,
  // чтобы одобрение пары не стёрло несохранённую правку.
  const load = useAction(async (resetTexts = false) => {
    const d = await consultantLearningFn();
    setData(d);
    if (resetTexts) setTexts(Object.fromEntries(d.playbooks.map((p) => [p.id, p.text])));
  });
  useEffect(() => {
    if (canEdit) void load.run(true).catch(() => {});
    // Один раз при открытии страницы.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canEdit]);
  const toggle = useAction(async (on: boolean) => {
    await setConsultantLearningFn({ data: { on } });
    await load.run();
  });
  const decide = useAction(async (id: string, action: "approve" | "unapprove" | "delete") => {
    await decideConsultantExampleFn({ data: { id, action } });
    await load.run();
  });
  const save = useAction(async () => {
    setSaved(false);
    await savePlaybooksFn({ data: { playbooks: texts } });
    setSaved(true);
    await load.run(true);
  });
  if (!canEdit) return null;
  const approved = data?.examples.filter((e) => e.approved).length ?? 0;
  return (
    <Card title={t("pricelist.learn.title")}>
      <p className="mb-3 text-sm text-muted">{t("pricelist.learn.hint")}</p>
      {data && (
        <div className="space-y-4">
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={data.on}
              disabled={toggle.busy}
              onChange={(e) => void toggle.run(e.target.checked).catch(() => {})}
            />
            <span>
              {t("pricelist.learn.weekly")}
              <span className="block text-xs text-muted">{t("pricelist.learn.weeklyHint")}</span>
            </span>
          </label>
          {data.examples.length === 0 ? (
            <p className="text-sm">{t("pricelist.learn.empty")}</p>
          ) : (
            <>
              <p className="text-sm">
                {t("pricelist.learn.count", { approved, total: data.examples.length })}
              </p>
              <ul className="max-h-96 space-y-2 overflow-y-auto">
                {data.examples.map((e) => (
                  <li key={e.id} className="rounded-md border border-line p-3 text-sm">
                    <p>
                      <span className="text-muted">{t("pricelist.learn.customer")}: </span>
                      {e.q}
                    </p>
                    <p className="mt-1">
                      <span className="text-muted">{t("pricelist.learn.manager")}: </span>
                      {e.a}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {e.approved && <Badge tone="accent">{t("pricelist.learn.approved")}</Badge>}
                      <button
                        className="btn-secondary"
                        disabled={decide.busy}
                        onClick={() =>
                          void decide
                            .run(e.id, e.approved ? "unapprove" : "approve")
                            .catch(() => {})
                        }
                      >
                        {e.approved ? t("pricelist.learn.unapprove") : t("pricelist.learn.approve")}
                      </button>
                      <button
                        className="btn-secondary"
                        disabled={decide.busy}
                        onClick={() => void decide.run(e.id, "delete").catch(() => {})}
                      >
                        {t("pricelist.learn.delete")}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div>
            <h3 className="mb-1 font-medium">{t("pricelist.learn.playbooks")}</h3>
            <p className="mb-3 text-sm text-muted">{t("pricelist.learn.playbooksHint")}</p>
            <div className="space-y-3">
              {data.playbooks.map((p) => (
                <Field
                  key={p.id}
                  label={`${t(`pricelist.learn.pb.${p.id}` as AdminKey)}${
                    p.custom ? ` · ${t("pricelist.learn.custom")}` : ""
                  }`}
                >
                  <textarea
                    className="input min-h-20 text-sm"
                    maxLength={1500}
                    value={texts[p.id] ?? ""}
                    onChange={(e) => setTexts((x) => ({ ...x, [p.id]: e.target.value }))}
                  />
                </Field>
              ))}
            </div>
            <div className="mt-3 flex items-center gap-3">
              <button
                className="btn-primary"
                disabled={save.busy}
                onClick={() => void save.run().catch(() => {})}
              >
                {t("pricelist.learn.save")}
              </button>
              {saved && <span className="text-sm text-ok">{t("pricelist.learn.saved")}</span>}
            </div>
          </div>
        </div>
      )}
      <ErrorBox error={load.error ?? toggle.error ?? decide.error ?? save.error} />
    </Card>
  );
}
