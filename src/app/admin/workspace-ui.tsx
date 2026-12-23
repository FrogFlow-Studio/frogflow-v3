import { Link, useRouter } from "@tanstack/react-router";
import { Badge, Card, ErrorBox, useAction } from "@/app/ui";
import { ChartCard, ChartLabelsProvider, DataTable } from "@/app/ui/charts";
import { isStale, isUrgent, LATE_AFTER_MS, phoneOf, waited } from "@/core/consultant/queue";
import type { AdminKey, AdminT } from "@/app/i18n/admin";
import type { consultantTasksFn } from "./pricelist.functions";
import { markConsultantTaskFn, setTaskRemindersFn } from "./pricelist.functions";
import type { consultantOverviewFn } from "./workspace.functions";
import { KNOWN_REASONS } from "./pricelist-cards";
import { UnknownStories } from "./workspace-stories";

/**
 * Общие куски рабочего места консультанта без продаж (BOVI): строка задачи
 * (на «Обзоре» и на «Задачах») и блок «Сегодня» на «Обзоре».
 */

export type WsTask = Awaited<ReturnType<typeof consultantTasksFn>>["tasks"][number];
export type WsOverview = Awaited<ReturnType<typeof consultantOverviewFn>>;

const CHANNEL_NAMES = { telegram: "Telegram", instagram: "Instagram", whatsapp: "WhatsApp" };

export function taskReason(t: AdminT, r: string): string {
  const key = `pricelist.tasks.reason.${r}` as AdminKey;
  return t(KNOWN_REASONS.includes(r) ? key : "pricelist.tasks.reason.other");
}

/** Чем закрыта задача — подпись под сделанной. */
export function taskVia(t: AdminT, task: Pick<WsTask, "doneVia">): string {
  return t(task.doneVia ? (`ws.tasks.via.${task.doneVia}` as AdminKey) : "ws.tasks.via.unknown");
}

/**
 * Куда ведёт «Открыть диалог»: в «Диалоги» панели, если модуль чата включён и
 * покупатель найден; иначе — наружу, по ссылке канала (ig.me, wa.me, t.me).
 */
export function taskDialog(
  task: Pick<WsTask, "telegramId" | "link">,
  chatOn: boolean,
): { inside: number } | { outside: string } | null {
  if (chatOn && task.telegramId != null) return { inside: task.telegramId };
  if (task.link) return { outside: task.link };
  return null;
}

/** «12 мин», «5 ч», «3 дн» — сколько ждёт, на языке панели. */
export function waitText(t: AdminT, at: string, now: Date): string {
  const w = waited(at, now);
  return t(`ws.wait.${w.unit}` as AdminKey, { n: w.n });
}

/**
 * Строка очереди: слева — сколько покупатель ждёт (по этому числу решают, кому
 * ответить первым), дальше — кто, чего хочет, телефон ссылкой и два действия.
 */
export function TaskItem({
  task,
  t,
  now,
  date,
  chatOn,
  canEdit,
  busy,
  onMark,
}: {
  task: WsTask;
  t: AdminT;
  /** Время сервера (ISO): от него считается ожидание. */
  now: string;
  date: (iso: string) => string;
  chatOn: boolean;
  canEdit: boolean;
  busy: boolean;
  onMark: (id: string, done: boolean) => void;
}) {
  const where = taskDialog(task, chatOn);
  const at = new Date(now);
  const stale = isStale(task, at);
  const late = !task.done && !stale && at.getTime() - Date.parse(task.at) >= LATE_AFTER_MS;
  // Главная кнопка — у того, кому ещё не поздно ответить.
  const open = task.done || stale ? "btn-secondary" : "btn-primary";
  const phone = phoneOf(task.contact);
  return (
    <li
      className="grid gap-x-5 gap-y-2 px-4 py-4 text-sm sm:grid-cols-[4.5rem_minmax(0,1fr)_auto]"
      data-testid="ws-task"
    >
      <div className="flex items-baseline justify-between gap-2 sm:block">
        {task.done ? (
          <span className="text-xs text-muted">{date(task.at)}</span>
        ) : (
          <time
            dateTime={task.at}
            title={date(task.at)}
            className={`text-lg leading-6 font-semibold whitespace-nowrap tabular-nums ${late ? "text-danger" : stale ? "text-muted" : ""}`}
          >
            <span className="sr-only">{t("ws.wait.label")} </span>
            {waitText(t, task.at, at)}
          </time>
        )}
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-semibold break-words">
            {task.name ?? task.contact ?? task.userKey}
          </span>
          <Badge tone={!task.done && isUrgent(task) ? "warn" : "neutral"}>
            {taskReason(t, task.reason)}
          </Badge>
          {task.channel && (
            <span className="text-xs text-muted">{CHANNEL_NAMES[task.channel]}</span>
          )}
        </div>
        {task.text && <p className="mt-1 max-w-prose whitespace-pre-wrap">{task.text}</p>}
        {task.products && task.products.length > 0 && (
          <ul className="mt-1 text-muted">
            {task.products.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        )}
        {task.contact && (task.name || phone) && (
          <p className="mt-1">
            {phone ? (
              <a href={`tel:${phone}`} className="font-medium underline underline-offset-2">
                {task.contact}
              </a>
            ) : (
              <span className="text-muted">{task.contact}</span>
            )}
          </p>
        )}
        {task.done && (
          <p className="mt-1 text-xs text-muted">
            {taskVia(t, task)}
            {task.doneAt ? `, ${date(task.doneAt)}` : ""}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-start gap-2 sm:flex-nowrap">
        {where && "inside" in where && (
          <Link to="/admin/chat" search={{ c: where.inside }} className={open}>
            {t("ws.tasks.openDialog")}
          </Link>
        )}
        {where && "outside" in where && (
          <a className={open} href={where.outside} target="_blank" rel="noreferrer">
            {task.channel
              ? t("ws.tasks.openExternal", { channel: CHANNEL_NAMES[task.channel] })
              : t("ws.tasks.openDialog")}
          </a>
        )}
        {canEdit && (
          <button
            className={task.done ? "btn-ghost" : "btn-secondary"}
            disabled={busy}
            onClick={() => onMark(task.id, !task.done)}
          >
            {task.done ? t("ws.tasks.undo") : t("ws.tasks.markDone")}
          </button>
        )}
      </div>
    </li>
  );
}

/** Подпись предупреждения «Что проверить». */
function alertText(
  t: AdminT,
  a: WsOverview["alerts"][number],
  date: (iso: string) => string,
): { title: string; text: string } {
  switch (a.key) {
    case "paused":
      return { title: t("ws.alert.paused.title"), text: t("ws.alert.paused.text") };
    case "remindersOff":
      return { title: t("ws.alert.remindersOff.title"), text: t("ws.alert.remindersOff.text") };
    case "disabled":
      return { title: t("ws.alert.disabled.title"), text: t("ws.alert.disabled.text") };
    case "pricelistNone":
      return { title: t("ws.alert.pricelistNone.title"), text: t("ws.alert.pricelistNone.text") };
    case "pricelistStale":
      return {
        title: t("ws.alert.pricelistStale.title", { n: a.days }),
        text: t("ws.alert.pricelistStale.text"),
      };
    case "sheetFailing":
      return { title: t("ws.alert.sheetFailing.title"), text: t("ws.alert.sheetFailing.text") };
    case "rateNone":
      return { title: t("ws.alert.rateNone.title"), text: t("pricelist.rate.none") };
    case "rateStale":
      return { title: t("ws.alert.rateStale.title"), text: t("pricelist.rate.stale") };
    case "limitNear":
      return {
        title: t("ws.alert.limitNear.title"),
        text: t("ws.alert.limitNear.text", { usd: a.usd.toFixed(2), limit: a.limit.toFixed(2) }),
      };
    case "limitReached":
      return {
        title: t("ws.alert.limitReached.title"),
        text: t("ws.alert.limitReached.text", { limit: a.limit.toFixed(2) }),
      };
    case "modelFailing":
      return {
        title: t("ws.alert.modelFailing.title"),
        text: t("ws.alert.modelFailing.text", { date: date(a.at), error: a.error }),
      };
    case "chatOff":
      return { title: t("ws.alert.chatOff.title"), text: t("ws.alert.chatOff.text") };
    case "untaggedArticles":
      return { title: t("ws.alert.untagged.title", { n: a.n }), text: t("ws.alert.untagged.text") };
  }
}

const ALERT_ACTION: Record<string, AdminKey> = {
  "/admin/support": "ws.alert.action.support",
  "/admin/pricelist": "ws.alert.action.pricelist",
  "/admin/consultant": "ws.alert.action.settings",
  "/admin/modules": "ws.alert.action.modules",
  "/admin/knowledge": "ws.alert.action.knowledge",
};

/** Из-за этого бот молчит или отвечает хуже прямо сейчас: наверху, а не в боковой колонке. */
const BLOCKING = new Set<WsOverview["alerts"][number]["key"]>([
  "paused",
  "disabled",
  "pricelistNone",
  "limitReached",
  "modelFailing",
]);

/** Главное на «Обзоре» одной фразой: сколько покупателей ждут и кто дольше всех. */
export function overviewHeadline(
  t: AdminT,
  data: Pick<WsOverview, "tasks" | "now">,
): { title: string; subtitle: string } | null {
  if (!data.tasks) return null;
  const { waiting, longest } = data.tasks;
  if (!waiting || !longest)
    return { title: t("ws.head.none"), subtitle: t("ws.head.noneSubtitle") };
  const wait = waitText(t, longest.at, new Date(data.now));
  return waiting === 1
    ? { title: t("ws.head.one"), subtitle: t("ws.head.oneSubtitle", { name: longest.name, wait }) }
    : {
        title: t("ws.head.many", { n: waiting }),
        subtitle: t("ws.head.manySubtitle", { name: longest.name, wait }),
      };
}

function AlertList({
  alerts,
  t,
  date,
  modulesLink,
  canEdit,
}: {
  alerts: WsOverview["alerts"];
  t: AdminT;
  date: (iso: string) => string;
  modulesLink: boolean;
  canEdit: boolean;
}) {
  const router = useRouter();
  const remind = useAction(async () => {
    await setTaskRemindersFn({ data: { on: true } });
    await router.invalidate();
  });
  return (
    <ul className="divide-y divide-line" data-testid="ws-alerts">
      {alerts.map((a) => {
        const { title, text } = alertText(t, a, date);
        const action = a.to === "/admin/modules" && !modulesLink ? null : ALERT_ACTION[a.to];
        return (
          <li key={a.key} className="py-3 text-sm first:pt-0 last:pb-0">
            <div className="font-medium">{title}</div>
            <p className="mt-0.5 text-muted">{text}</p>
            {a.key === "remindersOff" && canEdit ? (
              <>
                <button
                  className="btn-secondary mt-2"
                  disabled={remind.busy}
                  onClick={() => void remind.run().catch(() => {})}
                >
                  {t("ws.alert.remindersOff.action")}
                </button>
                <ErrorBox error={remind.error} />
              </>
            ) : (
              action && (
                <Link to={a.to} className="mt-1 inline-block py-1 underline underline-offset-2">
                  {t(action)}
                </Link>
              )
            )}
          </li>
        );
      })}
    </ul>
  );
}

const dateOf = (loc: string) => (iso: string) =>
  new Date(iso).toLocaleString(loc, { dateStyle: "medium", timeStyle: "short" });
const dayOf = (loc: string) => (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString(loc, {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });

/**
 * «Обзор» рабочего места, главная колонка: что мешает боту, очередь покупателей,
 * публикации без товара, неделя. Данные — `consultantOverviewFn`.
 */
export function WorkspaceOverview({
  data,
  t,
  loc,
  chatOn,
  canEditTasks,
  modulesLink,
}: {
  data: WsOverview;
  t: AdminT;
  loc: string;
  chatOn: boolean;
  canEditTasks: boolean;
  /** «Модули» видит только владелец и администратор: остальным — без кнопки. */
  modulesLink: boolean;
}) {
  const router = useRouter();
  const date = dateOf(loc);
  const mark = useAction(async (id: string, done: boolean) => {
    await markConsultantTaskFn({ data: { id, done } });
    await router.invalidate();
  });
  const blocking = data.alerts.filter((a) => BLOCKING.has(a.key));
  const tasks = data.tasks;
  return (
    <div className="mb-6 space-y-6" data-testid="ws-overview">
      {blocking.length > 0 && (
        <section
          aria-label={t("ws.alerts.blocking")}
          className="rounded-lg border border-warn/50 bg-warn/10 p-4"
        >
          <AlertList
            alerts={blocking}
            t={t}
            date={date}
            modulesLink={modulesLink}
            canEdit={canEditTasks}
          />
        </section>
      )}

      {tasks && (tasks.waiting > 0 || tasks.stale > 0) && (
        <section className="card" aria-label={t("ws.waiting.title")}>
          {tasks.top.length > 0 && (
            <ul className="divide-y divide-line">
              {tasks.top.map((task) => (
                <TaskItem
                  key={task.id}
                  task={task}
                  t={t}
                  now={data.now}
                  date={date}
                  chatOn={chatOn}
                  canEdit={canEditTasks}
                  busy={mark.busy}
                  onMark={(id, done) => void mark.run(id, done).catch(() => {})}
                />
              ))}
            </ul>
          )}
          <div
            className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm ${tasks.top.length ? "border-t border-line" : ""}`}
          >
            <span className="mr-auto text-muted">
              {tasks.waiting > tasks.top.length &&
                `${t("ws.waiting.more", { n: tasks.waiting - tasks.top.length })} `}
              {tasks.stale > 0 && t("ws.waiting.stale", { n: tasks.stale })}
            </span>
            <Link to="/admin/tasks" className="py-1 underline underline-offset-2">
              {t("ws.waiting.all")}
            </Link>
          </div>
          <ErrorBox error={mark.error} />
        </section>
      )}

      <UnknownStories stories={data.unknownStories} t={t} loc={loc} canEdit={canEditTasks} />
      <WeekCard data={data} t={t} day={dayOf(loc)} />
    </div>
  );
}

/** «Обзор», узкая колонка: день в цифрах и что проверить без спешки. */
export function WorkspaceAside({
  data,
  t,
  loc,
  canEdit,
  modulesLink,
}: {
  data: WsOverview;
  t: AdminT;
  loc: string;
  canEdit: boolean;
  modulesLink: boolean;
}) {
  const rest = data.alerts.filter((a) => !BLOCKING.has(a.key));
  const paused = data.alerts.some((a) => a.key === "paused");
  const on = data.enabled && !paused;
  const yesterday = data.week.at(-2);
  const rows: [AdminKey, string | number, string | null][] = [
    [
      "ws.stat.dialogs",
      data.today.dialogs,
      yesterday ? t("ws.stat.dialogsHint", { n: yesterday.dialogs }) : null,
    ],
    [
      "ws.stat.replies",
      data.today.replies,
      data.today.silent ? t("ws.stat.repliesHint", { n: data.today.silent }) : null,
    ],
    ["ws.stat.handoffs", data.today.handoffs, null],
    [
      "ws.stat.spend",
      `$${data.spend.usd.toFixed(2)}`,
      t("ws.stat.spendHint", { limit: data.spend.limitUsd.toFixed(2) }),
    ],
  ];
  return (
    <>
      <Card
        title={t("ws.today.title")}
        className="mb-6"
        actions={
          <Badge tone={on ? "ok" : "warn"}>
            {paused ? t("ws.today.paused") : on ? t("ws.today.on") : t("ws.today.off")}
          </Badge>
        }
      >
        <dl className="space-y-3 text-sm" data-testid="ws-today">
          {rows.map(([label, value, hint]) => (
            <div key={label} className="flex items-baseline justify-between gap-4">
              <dt>
                {t(label)}
                {hint && <span className="block text-xs text-muted">{hint}</span>}
              </dt>
              <dd className="text-base font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </Card>
      {rest.length > 0 && (
        <Card title={t("ws.alerts.title")} className="mb-6">
          <AlertList
            alerts={rest}
            t={t}
            date={dateOf(loc)}
            modulesLink={modulesLink}
            canEdit={canEdit}
          />
        </Card>
      )}
    </>
  );
}

/** Неделя: сколько ответил бот и какую часть передал людям; рядом — таблицей. */
function WeekCard({ data, t, day }: { data: WsOverview; t: AdminT; day: (d: string) => string }) {
  const total = data.weekTotal;
  const usd = (n: number) => `$${n.toFixed(2)}`;
  const max = Math.max(1, ...data.week.map((d) => d.replies));
  const legend = (color: string, text: string) => (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: color }} />
      {text}
    </span>
  );
  return (
    <ChartLabelsProvider
      value={{
        table: t("analytics.chart.table"),
        chart: t("analytics.chart.chart"),
        empty: t("analytics.chart.empty"),
        daily: t("ws.week.title"),
      }}
    >
      <ChartCard
        title={t("ws.week.title")}
        chart={
          <div data-testid="ws-week-chart">
            <ul className="flex h-36 items-end gap-2 sm:gap-4">
              {data.week.map((d) => (
                <li
                  key={d.date}
                  className="flex h-full min-w-0 flex-1 flex-col justify-end text-center text-xs"
                  title={`${day(d.date)}: ${t("ws.week.replies")} ${d.replies}, ${t("ws.week.handoffs")} ${d.handoffs}`}
                >
                  <span className="mb-1 tabular-nums">{d.replies}</span>
                  <span
                    aria-hidden
                    className="mx-auto flex w-full max-w-12 flex-col gap-0.5"
                    style={{ height: `${(d.replies / max) * 68}%` }}
                  >
                    {d.handoffs > 0 && (
                      <span
                        className="rounded-t-[4px]"
                        style={{ flex: d.handoffs, background: "var(--chart-2)" }}
                      />
                    )}
                    {d.replies > d.handoffs && (
                      <span
                        className={d.handoffs ? "" : "rounded-t-[4px]"}
                        style={{ flex: d.replies - d.handoffs, background: "var(--chart-1)" }}
                      />
                    )}
                  </span>
                  <span className="truncate border-t border-line pt-1 text-muted">
                    {day(d.date).split(",")[0]}
                  </span>
                  <span className="sr-only">
                    {t("ws.week.handoffs")}: {d.handoffs}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
              {legend(
                "var(--chart-1)",
                t("ws.week.legend.bot", { n: total.replies - total.handoffs }),
              )}
              {legend("var(--chart-2)", t("ws.week.legend.handoff", { n: total.handoffs }))}
            </p>
          </div>
        }
        table={
          <div data-testid="ws-week">
            <DataTable
              head={[
                t("ws.week.date"),
                t("ws.stat.dialogs"),
                t("ws.week.replies"),
                t("ws.week.handoffs"),
                t("ws.week.silent"),
                t("ws.week.spend"),
              ]}
              rows={[
                ...[...data.week]
                  .reverse()
                  .map((d) => [
                    day(d.date),
                    d.dialogs,
                    d.replies,
                    d.handoffs,
                    d.silent,
                    usd(d.usd),
                  ]),
                [
                  t("ws.week.total"),
                  total.dialogs,
                  total.replies,
                  total.handoffs,
                  total.silent,
                  usd(total.usd),
                ],
              ]}
            />
          </div>
        }
      />
    </ChartLabelsProvider>
  );
}
