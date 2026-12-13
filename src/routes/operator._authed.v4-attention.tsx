import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { v4AttentionCloseFn, v4AttentionFn } from "@/app/operator/v4-attention.functions";
import { v4LookFn } from "@/app/operator/v4-desk.functions";
import { V4OperatorAssistantBox } from "@/app/operator/v4-assistant-box";
import { Badge, Card, Empty, PageTitle } from "@/app/ui";
import {
  caseButtons,
  channelLine,
  deliveryLine,
  healthLinks,
  isMoneyCase,
  MONEY_STAYS,
  preflightLine,
  silenceLine,
  unbookedLine,
  walletLine,
} from "@/v4/screens/operator-desk";
import type { Light } from "@/v4/screens/screens";

/**
 * «Внимание (v4)»: сигналы всех магазинов схемы v4. «Открыть магазин»
 * ведёт в карточку клиента. «Закрыть» закрывает дело и оплату не пишет.
 * Книга — на экране выручки. Карточка клиента — на странице клиента.
 */
export const Route = createFileRoute("/operator/_authed/v4-attention")({
  loader: () => v4AttentionFn(),
  component: V4AttentionPage,
});

const DOT: Record<Light, string> = { red: "🔴", yellow: "🟡", green: "🟢" };
const TONE: Record<Light, "danger" | "warn" | "ok"> = {
  red: "danger",
  yellow: "warn",
  green: "ok",
};

function Look({ botId }: { botId: string }) {
  const [href, setHref] = useState<string | null>(null);
  if (href)
    return (
      <Link to="/operator/clients/$botId" params={{ botId }}>
        Карточка оператора
      </Link>
    );
  return (
    <button
      type="button"
      className="text-muted"
      onClick={() => {
        void v4LookFn({ data: { botId } }).then((r) => setHref(r.href));
      }}
    >
      Записать в журнал и открыть карточку
    </button>
  );
}

function CloseCase({ botId, caseId }: { botId: string; caseId: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      className="text-muted"
      onClick={() => {
        void v4AttentionCloseFn({ data: { botId, caseId } }).then(() => router.invalidate());
      }}
    >
      {caseButtons().close}
    </button>
  );
}

function V4AttentionPage() {
  const view = Route.useLoaderData();
  const fmt = (d: Date) =>
    new Date(d).toLocaleString("ru", { dateStyle: "short", timeStyle: "short" });
  if (view.state === "not_connected")
    return (
      <>
        <PageTitle title="Пульт" />
        <Empty>
          Схема v4 не открыта в Supabase (Settings → API → Exposed schemas). Клиенты работают на v3,
          как раньше.
        </Empty>
      </>
    );
  const name = (id: string) => view.names[id] ?? id.slice(0, 8);
  const buttons = caseButtons();
  const signals: {
    key: string;
    line: string;
    botId: string;
    caseId?: string;
    kind?: string | null;
  }[] = [
    ...view.desk.unbooked.map((c) => ({
      key: `u-${c.id}`,
      line: unbookedLine(c.orderNo ?? null, name(c.botId), c.buyerName),
      botId: c.botId,
      kind: c.kind,
    })),
    ...view.desk.silence.map((c) => ({
      key: `s-${c.id}`,
      line: silenceLine(name(c.botId), c.buyerName),
      botId: c.botId,
      caseId: c.id,
    })),
    ...view.desk.walletEmpty.map((w) => ({
      key: `w-${w.botId}`,
      line: walletLine(name(w.botId)),
      botId: w.botId,
    })),
    ...view.desk.channel.map((c) => ({
      key: `c-${c.id}`,
      line: channelLine(name(c.botId)),
      botId: c.botId,
      caseId: c.id,
    })),
    ...view.desk.preflight.map((s) => ({
      key: `p-${s.botId}`,
      line: preflightLine(s.blockers ?? []),
      botId: s.botId,
    })),
    ...view.desk.delivery.map((c) => ({
      key: `d-${c.id}`,
      line: deliveryLine(c.orderNo ?? null),
      botId: c.botId,
      caseId: c.id,
    })),
  ];
  return (
    <>
      <PageTitle
        title="Пульт"
        subtitle="Сигналы — сверху. Денежное дело кнопкой «Закрыть» не гасится. Ниже — открытые дела светофора со ссылкой на магазин."
      />
      <div className="mb-4">
        <V4OperatorAssistantBox />
      </div>
      <Card title="Сигналы">
        {signals.length === 0 ? (
          <Empty>Сигналов нет.</Empty>
        ) : (
          <ul className="space-y-2 text-sm">
            {signals.map((signal) => (
              <li key={signal.key} className="flex flex-wrap items-center gap-2">
                <span>{signal.line}</span>
                <Link to="/operator/clients/$botId" params={{ botId: signal.botId }}>
                  {buttons.openShop}
                </Link>
                {isMoneyCase(signal.kind) ? (
                  <span className="text-muted">{MONEY_STAYS}</span>
                ) : signal.caseId ? (
                  <CloseCase botId={signal.botId} caseId={signal.caseId} />
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {healthLinks(view.desk.channel.length > 0).map((to) => (
          <div key={to} className="mt-2 text-sm">
            <Link to={to}>{to === "/operator/health" ? "Здоровье платформы" : "Кроны"}</Link>
          </div>
        ))}
      </Card>
      <div className="mt-4">
        <Card title="Дела оператора">
          {view.screen.cases.length === 0 ? (
            <Empty>Дел нет.</Empty>
          ) : (
            <ul className="space-y-2 text-sm">
              {view.screen.cases.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-2">
                  <span>{DOT[c.light]}</span>
                  <b>{name(c.botId)}</b>
                  <span>{c.title}</span>
                  {c.orderNo != null ? <span className="text-muted">№{c.orderNo}</span> : null}
                  <span className="text-muted">с {fmt(c.openedAt)}</span>
                  <Link to="/operator/clients/$botId" params={{ botId: c.botId }}>
                    {buttons.openShop}
                  </Link>
                  {isMoneyCase(c.kind) ? <span className="text-muted">{MONEY_STAYS}</span> : null}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <div className="mt-4">
        <Card title="Магазины">
          {view.screen.shops.length === 0 ? (
            <Empty>В v4 пока нет ни одного магазина.</Empty>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted">
                  <th>Магазин</th>
                  <th>Открытых дел</th>
                  <th>Заказов за 2 дня</th>
                  <th>ИИ осталось</th>
                </tr>
              </thead>
              <tbody>
                {view.screen.shops.map((s) => {
                  const check = view.checks[s.botId];
                  return (
                    <tr key={s.botId}>
                      <td>
                        <Badge tone={TONE[s.light]}>{DOT[s.light]}</Badge>{" "}
                        {s.light === "red"
                          ? `Что горит: ${name(s.botId)}`
                          : s.light === "yellow"
                            ? `${name(s.botId)}: жёлтый сигнал, это не «горит»`
                            : `${name(s.botId)}: всё хорошо`}
                        <Look botId={s.botId} />
                        {check ? (
                          <div className="text-muted">
                            {check.blockers.length === 0
                              ? "Блокеров нет. Флаг обслуживания отсюда не ставится."
                              : check.blockers.join(", ")}
                            {check.warnings.length ? ` · ${check.warnings.join(", ")}` : ""}
                            {" · "}
                            ИИ ${(check.spentMicroUsd / 1_000_000).toFixed(2)}, оплаченных{" "}
                            {check.ordersPaid}
                          </div>
                        ) : null}
                      </td>
                      <td>{s.openCases}</td>
                      <td>{s.orders2d}</td>
                      <td>${(s.aiRoomMicroUsd / 1_000_000).toFixed(2)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </>
  );
}
