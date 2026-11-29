import { EngageBlock } from "@/app/admin/engage-block";
import { SimilarCard } from "@/app/admin/similar-card";
import { AutoStatsBlock } from "@/app/admin/auto-stats";
import { GiveawaysCard } from "@/app/admin/giveaways-card";
import { createFileRoute, useRouter, redirect } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { v4BroadcastFn, v4FunnelsFn } from "@/app/admin/v4-funnels.functions";
import { broadcastsFn } from "@/app/admin/broadcasts.functions";
import { adminT, intlLocale } from "@/app/i18n/admin";
import { Card, Empty, PageTitle, useAction } from "@/app/ui";
import { type Channel } from "@/app/admin/broadcasts/shared";
import { Composer, WhatsAppComposer } from "@/app/admin/broadcasts/composer";
import { TemplatesCard, ExcludedPhonesCard } from "@/app/admin/broadcasts/templates";
import {
  MarketingCapCard,
  CartReminderCard,
  WinbackCard,
  FunnelCard,
  BirthdayCard,
} from "@/app/admin/broadcasts/auto-cards";
import { History } from "@/app/admin/broadcasts/history";
import { funnelEmpty, funnelRunText, funnelStepLabel, type StepKind } from "@/v4/channels/funnel";

/** Рассылки продавца: страница; части формы, история и автосообщения — в app/admin/broadcasts/. */

export const Route = createFileRoute("/admin/_authed/broadcasts")({
  // Готовый сегмент из аналитики (?segment=inactive&days=60): подставляется в форму, не отправляется.
  validateSearch: (s: Record<string, unknown>) => ({
    segment: s.segment === "inactive" ? ("inactive" as const) : undefined,
    days: Number.isInteger(Number(s.days)) && Number(s.days) > 0 ? Number(s.days) : undefined,
    // «Дослать не купившим» из истории: id рассылки, у которой берём не заказавших.
    followup:
      typeof s.followup === "string" && /^[0-9a-f-]{36}$/i.test(s.followup)
        ? s.followup
        : undefined,
  }),
  beforeLoad: ({ context }) => {
    if (!context.shop.modules.broadcasts && !context.shop.modules.wa_broadcasts)
      throw redirect({ to: "/admin/locked/$module", params: { module: "broadcasts" } });
  },
  loader: () => broadcastsFn(),
  component: BroadcastsPage,
});

function BroadcastsPage() {
  const data = Route.useLoaderData();
  const { shop } = Route.useRouteContext();
  const t = adminT(shop.locale);
  const router = useRouter();
  const [channel, setChannel] = useState<Channel>(data.telegramModule ? "telegram" : "whatsapp");
  // Запланированная на будущее рассылка форму не блокирует и опрос не включает.
  const activeIn = (c: Channel) =>
    data.broadcasts.some((b) => {
      if (b.channel !== c || (b.status !== "queued" && b.status !== "sending")) return false;
      const at = (b.audience_filter as { send_at?: string } | null)?.send_at;
      return b.status === "sending" || !at || Date.parse(at) <= Date.now();
    });
  const anyActive = activeIn("telegram") || activeIn("whatsapp");

  // Пока рассылка идёт — обновляем список раз в 5 секунд.
  useEffect(() => {
    if (!anyActive) return;
    const t = setInterval(() => void router.invalidate(), 5000);
    return () => clearInterval(t);
  }, [anyActive, router]);

  const both = data.telegramModule && data.whatsapp;
  // Консультант без продаж (BOVI): корзины, покупок и «вернуть покупателя» у него нет.
  const sells = shop.sells !== false;
  return (
    <>
      <PageTitle
        title={t("broadcasts.title")}
        subtitle={
          channel === "telegram"
            ? t("broadcasts.subtitle.telegram")
            : t("broadcasts.subtitle.whatsapp")
        }
      />
      {both && (
        <div className="mb-4 flex gap-2">
          {(["telegram", "whatsapp"] as const).map((c) => (
            <button
              key={c}
              type="button"
              className={channel === c ? "btn-primary text-sm" : "btn-secondary text-sm"}
              onClick={() => setChannel(c)}
            >
              {c === "telegram" ? "Telegram" : "WhatsApp"}
            </button>
          ))}
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        {channel === "telegram" && data.telegramModule ? (
          <Composer data={data} botId={shop.botId} disabled={activeIn("telegram")} />
        ) : data.whatsapp ? (
          <div className="space-y-4">
            <WhatsAppComposer data={data} wa={data.whatsapp} disabled={activeIn("whatsapp")} />
            <TemplatesCard wa={data.whatsapp} />
            <ExcludedPhonesCard phones={data.whatsapp.excludedPhones} />
          </div>
        ) : (
          <Card title={t("broadcasts.title")}>
            <Empty>{t("broadcasts.moduleOff")}</Empty>
          </Card>
        )}
        <div className="space-y-4">
          {((sells && (shop.modules.cart_reminder || shop.modules.winback)) ||
            shop.modules.funnel) && <MarketingCapCard cap={data.marketingCap} />}
          {sells && shop.modules.cart_reminder && (
            <CartReminderCard hours={data.cartReminderHours} stats={data.autoStats?.cart} />
          )}
          {sells && shop.modules.winback && <WinbackCard stats={data.autoStats?.winback} />}
          {sells && shop.modules.waitlist && (
            <Card title={t("autostats.waitlistTitle")}>
              <AutoStatsBlock t={t} stats={data.autoStats?.waitlist} />
            </Card>
          )}
          {sells && shop.modules.winback && <SimilarCard t={t} stats={data.autoStats?.similar} />}
          {sells && (shop.modules.quiz || shop.modules.upsell) && (
            <Card title={t("engage.title")}>
              <EngageBlock
                t={t}
                stats={data.engage ?? undefined}
                quiz={Boolean(shop.modules.quiz)}
                upsell={Boolean(shop.modules.upsell)}
              />
            </Card>
          )}
          <div id="funnels">
            {shop.platform === "v4" && (
              <V4FunnelList
                title={t("nav.funnels")}
                hint={t("nav.funnelsHint")}
                lang={shop.locale}
              />
            )}
            {shop.modules.funnel && <FunnelCard />}
          </div>
          {shop.modules.funnel && <BirthdayCard />}
          {shop.modules.giveaways && <GiveawaysCard t={t} locale={intlLocale(shop.locale)} />}
          <History
            broadcasts={data.broadcasts}
            total={data.broadcastsTotal}
            onlyChannel={both ? channel : null}
            showChannel={!both}
          />
        </div>
      </div>
    </>
  );
}

function V4FunnelList({ title, hint, lang }: { title: string; hint: string; lang: string }) {
  const [list, setList] = useState<Awaited<ReturnType<typeof v4FunnelsFn>> | null>(null);
  useEffect(() => {
    void v4FunnelsFn().then(setList);
  }, []);
  const ready = list?.state === "ready" ? list.funnels : null;
  return (
    <Card title={title}>
      <p className="text-sm text-muted">{hint}</p>
      {ready && ready.length === 0 && <p className="mt-2 text-sm">{funnelEmpty(lang)}</p>}
      {ready?.map((f) => (
        <div key={f.id} className="mt-2 text-sm">
          <p>
            {f.name} · {f.trigger}
            {f.steps.length > 0
              ? ` · ${f.steps.map((s) => funnelStepLabel(s as StepKind, lang)).join(" → ")}`
              : ""}
          </p>
          {f.trigger.startsWith("broadcast") ? <BroadcastRun funnelId={f.id} lang={lang} /> : null}
        </div>
      ))}
    </Card>
  );
}

function BroadcastRun({ funnelId, lang }: { funnelId: string; lang: string }) {
  const copy = funnelRunText(lang);
  const [chatId, setChatId] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const runId = useRef(crypto.randomUUID());
  const act = useAction(async () => {
    const r = await v4BroadcastFn({
      data: {
        funnelId,
        runId: runId.current,
        chatId,
        lang: lang === "kk" || lang === "en" || lang === "uz" ? lang : "ru",
      },
    });
    if (r.ok && !r.repeat) runId.current = crypto.randomUUID();
    setNote(r.ok ? (r.repeat ? copy.again : copy.sent) : "not_found");
  });
  return (
    <form
      className="mt-1 flex flex-wrap gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (chatId.trim()) void act.run().catch(() => {});
      }}
    >
      <input
        value={chatId}
        maxLength={64}
        placeholder={copy.chat}
        onChange={(e) => setChatId(e.target.value)}
        className="min-w-0 flex-1 rounded border px-2 py-1"
      />
      <button type="submit" className="btn-secondary" disabled={act.busy || !chatId.trim()}>
        {copy.run}
      </button>
      {note ? <span className="text-muted">{note}</span> : null}
    </form>
  );
}
