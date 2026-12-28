import { createFileRoute, redirect, useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { builderStateFn } from "@/app/admin/builder.functions";
import { QuestionsScreen, StartScreen, WorkingScreen } from "@/app/admin/builder/start";
import type { Screen } from "@/app/admin/builder/shared";
import { TABS, type Tab } from "@/app/admin/builder/tabs";
import { RunningBot, Workspace } from "@/app/admin/builder/workspace";
import { adminT } from "@/app/i18n/admin";
import { PageTitle } from "@/app/ui";

export const Route = createFileRoute("/admin/_authed/builder")({
  validateSearch: z.object({ tab: z.enum(TABS).optional() }),
  beforeLoad: ({ context }) => {
    // Раздел открывается магазину служебно (settings.builder_on); остальным его как будто нет.
    if (!context.shop.builder) throw redirect({ to: "/admin" });
  },
  loader: () => builderStateFn(),
  component: BuilderPage,
});

function BuilderPage() {
  const view = Route.useLoaderData();
  const { shop } = Route.useRouteContext();
  const search = Route.useSearch();
  const navigate = useNavigate();
  const router = useRouter();
  const t = adminT(shop.locale);
  const s: Screen = {
    t,
    locale: shop.locale,
    ai: view.ai,
    hear: view.hear,
    refresh: () => router.invalidate(),
  };
  // Владелец решил начать заново: показать первый экран, не трогая черновик, пока он не выберет.
  const [fresh, setFresh] = useState(false);
  const tab: Tab = search.tab ?? "scheme";
  const setTab = (next: Tab) => void navigate({ to: "/admin/builder", search: { tab: next } });
  const d = view.draft;

  let body;
  if (!d || fresh || d.phase === "failed" || (d.phase === "ready" && !d.spec))
    body = (
      <StartScreen
        // Новый бот начинается со схемы, даже если прежнего бросили на другой вкладке.
        s={{
          ...s,
          refresh: async () => {
            setTab("scheme");
            setFresh(false);
            await s.refresh();
          },
        }}
        view={view}
        {...(d?.spec && fresh ? { onBack: () => setFresh(false) } : {})}
      />
    );
  else if (d.phase === "questions")
    body = <QuestionsScreen s={s} view={view} draft={d} onRedescribe={() => setFresh(true)} />;
  else if (d.phase === "working") body = <WorkingScreen s={s} draft={d} />;
  else
    body = (
      <Workspace
        key={d.id}
        s={s}
        view={view}
        draft={d}
        tab={tab}
        setTab={setTab}
        onStartOver={() => setFresh(true)}
      />
    );

  return (
    <>
      <PageTitle title={t("builder.title")} subtitle={t("builder.subtitle")} />
      <RunningBot s={s} view={view} tab={tab} setTab={setTab}>
        {body}
      </RunningBot>
    </>
  );
}
