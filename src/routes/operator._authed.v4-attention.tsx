import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { v4AttentionCloseFn, v4AttentionFn } from "@/app/operator/v4-attention.functions";
import { v4LookFn } from "@/app/operator/v4-desk.functions";
import { V4OperatorAssistantBox } from "@/app/operator/v4-assistant-box";
import { Badge, Empty } from "@/app/ui";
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
 * Стол v4: доска магазинов и колонка сигналов. «Открыть магазин» ведёт в
 * карточку оператора. Денежное дело со стола не закрывается.
 */
export const Route = createFileRoute("/operator/_authed/v4-attention")({
  loader: () => v4AttentionFn(),
  component: V4AttentionPage,
});

const TONE: Record<Light, "danger" | "warn" | "ok"> = {
  red: "danger",
  yellow: "warn",
  green: "ok",
};
const LIGHT_WORD: Record<Light, string> = {
  red: "горит",
  yellow: "жёлтый",
  green: "спокойно",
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
      className="btn-secondary text-xs"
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
      className="btn-ghost text-xs"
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
        <header className="operator-desk-head">
          <div>
            <h1>Стол</h1>
          </div>
        </header>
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
  const red = view.screen.shops.filter((s) => s.light === "red").length;
  const yellow = view.screen.shops.filter((s) => s.light === "yellow").length;
  return (
    <div className="operator-desk">
      <header className="operator-desk-head">
        <div>
          <h1>Стол</h1>
          <p>Жёлтый — не «горит». Денежное дело со стола не закрывается.</p>
        </div>
        <p className="text-sm text-muted">
          {view.screen.shops.length} магазинов · красных {red} · жёлтых {yellow}
        </p>
      </header>
      <div className="operator-desk-grid">
        <div className="operator-stack">
          <section>
            <div className="operator-section-heading">
              <h2>Магазины</h2>
            </div>
            {view.screen.shops.length === 0 ? (
              <Empty>В v4 пока нет ни одного магазина.</Empty>
            ) : (
              <table className="table operator-blotter">
                <thead>
                  <tr>
                    <th>Магазин</th>
                    <th>Свет</th>
                    <th className="text-right">Дела</th>
                    <th className="text-right">Заказы, 2 дня</th>
                    <th className="text-right">ИИ</th>
                    <th>Проверка</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {view.screen.shops.map((s) => {
                    const check = view.checks[s.botId];
                    return (
                      <tr key={s.botId}>
                        <td>{name(s.botId)}</td>
                        <td>
                          <Badge tone={TONE[s.light]}>{LIGHT_WORD[s.light]}</Badge>
                        </td>
                        <td className="text-right">{s.openCases}</td>
                        <td className="text-right">{s.orders2d}</td>
                        <td className="text-right">${(s.aiRoomMicroUsd / 1_000_000).toFixed(2)}</td>
                        <td className="text-xs text-muted">
                          {check
                            ? `${
                                check.blockers.length === 0
                                  ? "Блокеров нет. Флаг отсюда не ставится."
                                  : preflightLine(check.blockers)
                              }${check.warnings.length ? ` · ${check.warnings.join(", ")}` : ""} · расход $${(check.spentMicroUsd / 1_000_000).toFixed(2)}, оплаченных ${check.ordersPaid}`
                            : "—"}
                        </td>
                        <td>
                          <Look botId={s.botId} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>
          <section>
            <div className="operator-section-heading">
              <h2>Дела светофора</h2>
            </div>
            {view.screen.cases.length === 0 ? (
              <Empty>Дел нет.</Empty>
            ) : (
              <table className="table operator-blotter">
                <thead>
                  <tr>
                    <th>Свет</th>
                    <th>Магазин</th>
                    <th>Дело</th>
                    <th>С</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {view.screen.cases.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <Badge tone={TONE[c.light]}>{LIGHT_WORD[c.light]}</Badge>
                      </td>
                      <td>{name(c.botId)}</td>
                      <td>
                        {c.title}
                        {c.orderNo != null ? ` · №${c.orderNo}` : ""}
                      </td>
                      <td>{fmt(c.openedAt)}</td>
                      <td>
                        <Link to="/operator/clients/$botId" params={{ botId: c.botId }}>
                          {buttons.openShop}
                        </Link>
                        {isMoneyCase(c.kind) ? (
                          <span className="ml-2 text-xs text-muted">{MONEY_STAYS}</span>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
        <div className="operator-stack">
          <V4OperatorAssistantBox />
          <section>
            <div className="operator-section-heading">
              <h2>Сигналы</h2>
            </div>
            {signals.length === 0 ? (
              <Empty>Сигналов нет.</Empty>
            ) : (
              <div className="operator-signal-list">
                {signals.map((signal) => {
                  const money = isMoneyCase(signal.kind);
                  return (
                    <article
                      key={signal.key}
                      className={`operator-signal-row${money ? " is-money" : ""}`}
                    >
                      <p className="text-sm">{signal.line}</p>
                      <div className="operator-row-actions">
                        <Link to="/operator/clients/$botId" params={{ botId: signal.botId }}>
                          {buttons.openShop}
                        </Link>
                        {money ? (
                          <span className="text-muted text-xs">{MONEY_STAYS}</span>
                        ) : signal.caseId ? (
                          <CloseCase botId={signal.botId} caseId={signal.caseId} />
                        ) : null}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
            {healthLinks(view.desk.channel.length > 0).map((to) => (
              <div key={to} className="mt-2 text-sm">
                <Link to={to}>{to === "/operator/health" ? "Здоровье платформы" : "Кроны"}</Link>
              </div>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}
