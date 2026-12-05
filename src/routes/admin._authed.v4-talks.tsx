import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { V4CaseRow } from "@/app/admin/v4-case-row";
import {
  v4AddQuickReplyFn,
  v4DeleteQuickReplyFn,
  v4QuickRepliesFn,
} from "@/app/admin/v4-quick.functions";
import { v4LostReasonsFn, v4LostReportFn } from "@/app/admin/v4-lost.functions";
import { v4ReplySpeedFn } from "@/app/admin/v4-speed.functions";
import { v4TodayFn } from "@/app/admin/v4-today.functions";
import { intlLocale } from "@/app/i18n/admin";
import { Card, Empty, ErrorBox, PageTitle, useAction } from "@/app/ui";
import { canEdit, roleAllows } from "@/core/auth/roles";
import { panelT } from "@/v4/screens/panel-texts";
import type { LostReport } from "@/v4/seller/lost-sales";
import type { QuickReply } from "@/v4/seller/quick-replies";
import { secondsText, type ReplySpeed } from "@/v4/seller/reply-speed";
import { aiTalks } from "@/v4/screens/talk-filters";

/**
 * «Разговоры (v4)» — раздел новой панели: дела, где покупатель ждёт ответа
 * продавца (кнопка «Ответить»). Ответ — та же серверная функция, что на
 * «Сегодня» (v4ReplyFn): уходит покупателю в его канал, дело закрывается.
 */
export const Route = createFileRoute("/admin/_authed/v4-talks")({
  loader: async ({ context }) => {
    const [view, quick, speed, lost] = await Promise.all([
      v4TodayFn({ data: { lang: context.shop.locale } }),
      v4QuickRepliesFn(),
      v4ReplySpeedFn(),
      v4LostReportFn(),
    ]);
    return { view, quick, speed, lost };
  },
  component: V4TalksPage,
});

function V4TalksPage() {
  const { view, quick, speed, lost } = Route.useLoaderData();
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const [filter, setFilter] = useState<"waiting" | "mine" | "ai">("waiting");
  if (view.state !== "ready")
    return (
      <>
        <PageTitle title={t("talksTitle")} subtitle={t("talksSubtitle")} />
        <Empty>{t(view.state === "not_connected" ? "notConnected" : "noShop")}</Empty>
      </>
    );
  const talks = view.screen.cards.filter(
    (c) => c.primary.action === "reply_buyer" || c.secondary.action === "reply_buyer",
  );
  const ai = aiTalks([], false);
  const shown = filter === "ai" ? [] : talks;
  return (
    <>
      <PageTitle title={t("talksTitle")} subtitle={t("talksSubtitle")} />
      <div className="mb-3 flex flex-wrap gap-2">
        <button
          type="button"
          className={filter === "waiting" ? "btn-primary" : "btn-secondary"}
          onClick={() => setFilter("waiting")}
        >
          {t("talksWaiting")}
        </button>
        <button
          type="button"
          className={filter === "mine" ? "btn-primary" : "btn-secondary"}
          onClick={() => setFilter("mine")}
        >
          {t("talksMine")}
        </button>
        <button
          type="button"
          className={filter === "ai" ? "btn-primary" : "btn-secondary"}
          onClick={() => setFilter("ai")}
        >
          {t("talksAi")}
        </button>
      </div>
      <div className="space-y-3">
        {filter === "ai" && ai.modelOff ? <Empty>{t("talksAiOff")}</Empty> : null}
        {shown.length === 0 && filter !== "ai" ? (
          <Empty>{t("talksEmpty")}</Empty>
        ) : (
          shown.map((c) => (
            <V4CaseRow
              key={c.id}
              card={c}
              shop={shop}
              quick={quick.replies}
              products={view.products
                .filter((p) => p.status === "active")
                .map((p) => ({ id: p.id, title: p.title }))}
            />
          ))
        )}
      </div>
      {speed ? <SpeedCard speed={speed} /> : null}
      {lost.connected ? <LostCard report={lost.report} /> : null}
      {quick.connected ? <QuickCard replies={quick.replies} /> : null}
    </>
  );
}

/** Скорость ответа бота за 7 дней (062): медиана и 90-й процентиль. */
function SpeedCard({ speed }: { speed: ReplySpeed }) {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const loc = intlLocale(shop.locale);
  return (
    <div className="mt-4">
      <Card title={t("speedTitle")}>
        <p className="text-sm">
          {speed.replies === 0 || speed.medianMs === null || speed.p90Ms === null
            ? t("speedNone")
            : t("speedLine")
                .replace("{n}", String(speed.replies))
                .replace("{median}", secondsText(speed.medianMs, loc))
                .replace("{p90}", secondsText(speed.p90Ms, loc))
                .replace("{slow}", String(speed.over10s))}
        </p>
        <p className="mt-1 text-sm text-muted">{t("speedHint")}</p>
      </Card>
    </div>
  );
}

/** «Почему не купили» (070): до трёх причин недели с советом; разбор — с баланса ИИ. */
function LostCard({ report }: { report: LostReport | null }) {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const router = useRouter();
  const lang = (["ru", "kk", "en", "uz"] as const).find((l) => l === shop.locale) ?? "ru";
  const canRun = roleAllows(shop.role, "admin");
  const [note, setNote] = useState<string | null>(null);
  const run = useAction(async () => {
    const r = await v4LostReasonsFn({ data: { lang } });
    if (r.ok) {
      setNote(null);
      await router.invalidate();
    } else
      setNote(
        r.code === "parked"
          ? t("lostAiOff")
          : r.code === "no_talks"
            ? t("lostNoTalks")
            : r.code === "wallet_empty"
              ? t("lostWallet")
              : r.code,
      );
  });
  return (
    <div className="mt-4">
      <Card title={t("lostTitle")}>
        <p className="text-sm text-muted">{t("lostHint")}</p>
        {report ? (
          <>
            <p className="mt-2 text-sm">
              {t("lostWeek")
                .replace(
                  "{week}",
                  new Date(report.weekStart).toLocaleDateString(intlLocale(shop.locale)),
                )
                .replace("{n}", String(report.talks))}
            </p>
            {report.reasons.length ? (
              <ol className="mt-1 list-decimal pl-5 text-sm">
                {report.reasons.map((r, n) => (
                  <li key={n}>
                    {r.reason}
                    {r.fix ? (
                      <span className="text-muted">
                        {" "}
                        — {t("lostFix")}: {r.fix}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-1 text-sm text-muted">{t("lostNone")}</p>
            )}
          </>
        ) : null}
        {canRun ? (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn-secondary"
              disabled={run.busy}
              onClick={() => void run.run().catch(() => {})}
            >
              {t("lostRun")}
            </button>
            {note ? <span className="text-sm text-muted">{note}</span> : null}
          </div>
        ) : null}
        <ErrorBox error={run.error} />
      </Card>
    </div>
  );
}

function QuickCard({ replies }: { replies: QuickReply[] }) {
  const { shop } = Route.useRouteContext();
  const t = panelT(shop.locale);
  const router = useRouter();
  const canWrite = canEdit(shop.role);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const add = useAction(async () => {
    const r = await v4AddQuickReplyFn({ data: { title, body } });
    if (!r.ok) return setNote(t(r.code === "full" ? "quickFull" : "quickBody"));
    setTitle("");
    setBody("");
    setNote(t("saved"));
    await router.invalidate();
  });
  const del = useAction(async (id: string) => {
    await v4DeleteQuickReplyFn({ data: { id } });
    await router.invalidate();
  });
  return (
    <div className="mt-6">
      <Card title={t("quickTitle")}>
        <p className="mb-3 text-sm text-muted">{t("quickHint")}</p>
        {replies.length === 0 ? (
          <p className="text-sm text-muted">{t("quickNone")}</p>
        ) : (
          <ul className="space-y-2">
            {replies.map((q) => (
              <li key={q.id} className="flex items-start justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <div className="font-medium">{q.title}</div>
                  <div className="whitespace-pre-line text-muted">{q.body}</div>
                </div>
                {canWrite ? (
                  <button
                    type="button"
                    className="btn-ghost shrink-0"
                    disabled={del.busy}
                    onClick={() => void del.run(q.id).catch(() => {})}
                  >
                    {t("quickDelete")}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {canWrite ? (
          <form
            className="mt-4 space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!title.trim() || !body.trim()) return;
              void add.run().catch(() => {});
            }}
          >
            <label className="block text-sm">
              <span className="mb-1 block font-medium">{t("quickName")}</span>
              <input
                className="input w-full"
                maxLength={60}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium">{t("quickBody")}</span>
              <textarea
                className="input w-full"
                rows={3}
                maxLength={2000}
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </label>
            <button
              type="submit"
              className="btn-secondary"
              disabled={add.busy || !title.trim() || !body.trim()}
            >
              {t("quickAdd")}
            </button>
            {note ? <span className="ml-2 text-sm text-muted">{note}</span> : null}
          </form>
        ) : null}
        <ErrorBox error={add.error ?? del.error} />
      </Card>
    </div>
  );
}
