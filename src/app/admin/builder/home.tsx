import { Link } from "@tanstack/react-router";
import type { builderStateFn, builderTablesFn } from "@/app/admin/builder.functions";
import type { AdminT } from "@/app/i18n/admin";
import { Badge, Card } from "@/app/ui";
import type { Locale } from "@/core/i18n/locale";
import { tableTitle } from "./labels";

export type BuilderHome = {
  state: Awaited<ReturnType<typeof builderStateFn>>;
  tables: Awaited<ReturnType<typeof builderTablesFn>>;
};

/** Что дальше на странице «Свой бот»: описать, дособрать или открыть готового. */
export function builderStatus(state: BuilderHome["state"]): "live" | "ready" | "draft" | "none" {
  if (state.liveVersion !== null) return "live";
  const d = state.draft;
  if (!d) return "none";
  return d.phase === "ready" && d.spec ? "ready" : "draft";
}

/**
 * «Обзор» магазина, заведённого регистрацией «Свой бот» (Яков 25.12): запущен ли бот, подключён
 * ли Telegram, сколько людей писали и что бот собрал. Шагов настройки магазина здесь нет.
 */
export function BuilderOverview({
  home,
  t,
  locale,
  admin,
}: {
  home: BuilderHome;
  t: AdminT;
  locale: Locale;
  /** Может открыть настройки, где подключают Telegram-бота. */
  admin: boolean;
}) {
  const { state, tables } = home;
  const status = builderStatus(state);
  const filled = tables.tables.filter((x) => x.count > 0);
  return (
    <div className="grid max-w-3xl gap-4">
      <Card title={t("builder.home.title")}>
        <dl className="divide-y divide-line border-y border-line text-sm">
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt>
              {status === "live"
                ? t("builder.home.live", { n: state.liveVersion ?? 0 })
                : t("builder.home.notLive")}
            </dt>
            <dd>
              <Badge tone={status === "live" ? "ok" : "neutral"}>
                {status === "none"
                  ? t("builder.home.noDraft")
                  : status === "draft"
                    ? t("builder.home.draft")
                    : status === "ready"
                      ? t("builder.home.notLive")
                      : `v${state.liveVersion}`}
              </Badge>
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt>
              {state.telegram
                ? t("builder.home.telegram", { bot: state.telegram })
                : t("builder.home.noTelegram")}
            </dt>
            <dd>
              {state.telegram === null && admin && (
                <Link to="/admin/settings" className="underline">
                  {t("builder.home.connect")}
                </Link>
              )}
            </dd>
          </div>
          <div className="py-2.5">{t("builder.home.people", { n: tables.people })}</div>
        </dl>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link to="/admin/builder" className="btn-primary">
            {status === "none" ? t("builder.home.start") : t("builder.home.open")}
          </Link>
          {status !== "none" && (
            <Link to="/admin/builder" search={{ tab: "data" }} className="btn-secondary">
              {t("builder.home.data")}
            </Link>
          )}
        </div>
      </Card>
      {status !== "none" && (
        <Card title={t("builder.home.tables")}>
          {filled.length === 0 ? (
            <p className="text-sm text-muted">{t("builder.home.empty")}</p>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {filled.map((x) => (
                <li key={x.key} className="flex items-center justify-between gap-3 py-2">
                  <span>{tableTitle(t, x.key, x.label, locale)}</span>
                  <Badge tone="accent">{x.count}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
