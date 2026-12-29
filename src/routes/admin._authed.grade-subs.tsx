import { Link, createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  createGradeProductsFn,
  fixGradeLinksFn,
  gradeBroadcastFn,
  gradeSubsFn,
  gradeWeekFn,
  grantGradeWeeksFn,
  moveGradeItemFn,
  revokeGradeGrantFn,
  saveGradeSubsFn,
  saveGradeWeekFn,
  testGradeWeekFn,
  toggleGradeWeekOpenFn,
  updateGradePricesFn,
} from "@/app/admin/grade-subs.functions";
import { uploadFile } from "@/app/admin/upload-client";
import { adminT, intlLocale, type AdminT } from "@/app/i18n/admin";
import { formatMoneyUi } from "@/core/money/money";
import { Badge, Card, Empty, ErrorBox, Field, PageTitle, Switch, useAction } from "@/app/ui";
import {
  PERIODS,
  shiftIsoDay,
  WEEK_DAYS,
  type GradeClass,
  type GradeConfig,
  type OpenDaysBefore,
  type Period,
  type Quarter,
  type WeekDay,
} from "@/core/grade-subs/model";

/**
 * «Классы и недели» — персональный модуль подписок по классам (AATeach):
 * сетка «предмет × неделя» с файлами, настройка четвертей, классов и товаров,
 * список подписчиков. Открыт только магазину с settings.grade_subs.
 */
export const Route = createFileRoute("/admin/_authed/grade-subs")({
  beforeLoad: ({ context }) => {
    if (!context.shop.gradeSubs) throw redirect({ to: "/admin" });
  },
  loader: () => gradeSubsFn(),
  component: GradeSubsPage,
});

type Data = Awaited<ReturnType<typeof gradeSubsFn>>;
type WeekRow = Data["weeks"][number];
type Tab = "materials" | "setup" | "subscribers";

function GradeSubsPage() {
  const data = Route.useLoaderData();
  const { shop } = Route.useRouteContext();
  const t = adminT(shop.locale);
  const [tab, setTab] = useState<Tab>(
    data.cfg.classes.length && data.cfg.quarters.length ? "materials" : "setup",
  );
  const tabs: Array<[Tab, string]> = [
    ["materials", t("gradeSubs.tabMaterials")],
    ["setup", t("gradeSubs.tabSetup")],
    ["subscribers", t("gradeSubs.tabSubscribers", { n: data.subscribers.length })],
  ];
  return (
    <>
      <PageTitle title={t("gradeSubs.title")} subtitle={t("gradeSubs.subtitle")} />
      <Launch data={data} t={t} onOpenSetup={() => setTab("setup")} />
      <div role="tablist" className="mb-4 flex flex-wrap gap-1 border-b border-line">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${
              tab === id ? "border-accent font-semibold text-fg" : "border-transparent text-muted"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "materials" && <Materials data={data} t={t} locale={intlLocale(shop.locale)} />}
      {tab === "setup" && <Setup data={data} t={t} />}
      {tab === "subscribers" && <Subscribers data={data} t={t} locale={intlLocale(shop.locale)} />}
    </>
  );
}

/** «18–22 янв.»: пн–пт недели в поясе магазина. */
function weekDates(w: WeekRow, locale: string): string {
  const from = new Date(`${w.day}T12:00:00Z`);
  const to = new Date(from.getTime() + 4 * 86_400_000);
  const d = (x: Date, o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...o }).format(x);
  return from.getUTCMonth() === to.getUTCMonth()
    ? `${d(from, { day: "numeric" })}–${d(to, { day: "numeric", month: "short" })}`
    : `${d(from, { day: "numeric", month: "short" })} – ${d(to, { day: "numeric", month: "short" })}`;
}

function Chips<T extends string>({
  items,
  value,
  onChange,
  label,
}: {
  items: Array<{ id: T; title: string }>;
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label={label}>
      <span className="mr-1 text-xs text-muted">{label}</span>
      {items.map((x) => (
        <button
          key={x.id}
          type="button"
          role="radio"
          aria-checked={value === x.id}
          onClick={() => onChange(x.id)}
          className={`rounded-full border px-3 py-1 text-sm ${
            value === x.id ? "border-accent bg-accent/10 font-medium text-accent" : "border-line"
          }`}
        >
          {x.title}
        </button>
      ))}
    </div>
  );
}

function Materials({ data, t, locale }: { data: Data; t: AdminT; locale: string }) {
  const { cfg, weeks, now } = data;
  const current = weeks.find((w) => w.startsAt <= now && now < w.endsAt);
  const [classId, setClassId] = useState(cfg.classes[0]?.id ?? "");
  const [quarterId, setQuarterId] = useState(
    current?.quarterId ??
      cfg.quarters.find((q) => weeks.some((w) => w.quarterId === q.id && w.endsAt > now))?.id ??
      cfg.quarters[0]?.id ??
      "",
  );
  const [cell, setCell] = useState<{ subjectId: string; week: WeekRow } | null>(null);
  const [counts, setCounts] = useState(data.counts);
  const [dayCounts, setDayCounts] = useState(data.dayCounts);
  const [hasSample, setHasSample] = useState(data.hasSample);
  const [openedKeys, setOpenedKeys] = useState<string[]>(data.cfg.openedNow ?? []);
  const openedSet = new Set(openedKeys);
  const dirty = useRef(false);
  if (!cfg.classes.length || !cfg.quarters.length)
    return <Empty>{t("gradeSubs.emptySetup")}</Empty>;
  const cls = cfg.classes.find((c) => c.id === classId) ?? cfg.classes[0]!;
  const qWeeks = weeks.filter((w) => w.quarterId === quarterId);
  const cellKey = (subjectId: string, w: WeekRow) => `${cls.id}:${subjectId}:${w.key}`;
  const countOf = (subjectId: string, w: WeekRow) => counts[cellKey(subjectId, w)] ?? 0;
  const daysOf = (subjectId: string, w: WeekRow) => dayCounts[cellKey(subjectId, w)] ?? 0;
  const sampleOf = (subjectId: string, w: WeekRow) => Boolean(hasSample[cellKey(subjectId, w)]);
  const weekEmpty = (w: WeekRow) => cls.subjects.every((s) => countOf(s.id, w) === 0);
  // Предупреждение: неделя уже открыта или откроется в ближайшие 3 дня, а файлов нет.
  const warn = qWeeks.find(
    (w) => !w.holiday && w.endsAt > now && w.startsAt - now < 3 * 86_400_000 && weekEmpty(w),
  );
  const open = (subjectId: string, w: WeekRow) => setCell({ subjectId, week: w });
  const isPast = (w: WeekRow) => w.endsAt <= now;
  const cellLabel = (subject: string, w: WeekRow, n: number) =>
    n
      ? t("gradeSubs.cellCount", { subject, n: w.no, count: n })
      : t("gradeSubs.cellEmpty", { subject, n: w.no });
  const cellClass = (n: number, w: WeekRow, picked: boolean) =>
    `rounded-md border text-sm tabular-nums transition-colors ${
      picked
        ? "border-accent ring-2 ring-accent/30"
        : n
          ? "border-ok/30 bg-ok/10 text-ok hover:bg-ok/15"
          : isPast(w)
            ? "border-dashed border-line/70 text-muted/60 hover:border-line"
            : "border-dashed border-line text-muted hover:border-accent hover:text-accent"
    }`;
  // Шаг на соседнюю учебную неделю того же предмета (каникулы пропускаем).
  const teach = qWeeks.filter((w) => !w.holiday);
  const step = (dir: -1 | 1) => {
    if (!cell) return;
    const i = teach.findIndex((w) => w.key === cell.week.key);
    const next = teach[i + dir];
    if (!next) return;
    dirty.current = false;
    setCell({ subjectId: cell.subjectId, week: next });
  };
  const at = cell ? teach.findIndex((w) => w.key === cell.week.key) : -1;
  const close = () => {
    if (!dirty.current || window.confirm(t("gradeSubs.unsaved"))) {
      dirty.current = false;
      setCell(null);
    }
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2">
        <Chips
          label={t("gradeSubs.class")}
          items={cfg.classes}
          value={cls.id}
          onChange={(v) => (setClassId(v), setCell(null))}
        />
        {cfg.quarters.length > 1 && (
          <Chips
            label={t("gradeSubs.quarter")}
            items={cfg.quarters}
            value={quarterId}
            onChange={(v) => (setQuarterId(v), setCell(null))}
          />
        )}
      </div>
      {warn && cls.subjects.length > 0 && (
        <div className="flex flex-col gap-2 rounded-lg border border-line border-l-4 border-l-warn bg-surface px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
          <span>
            {t("gradeSubs.weekEmptyWarn", { n: warn.no, dates: weekDates(warn, locale) })}
          </span>
          <button
            type="button"
            className="btn-secondary shrink-0 text-xs"
            onClick={() => open(cls.subjects[0]!.id, warn)}
          >
            {t("gradeSubs.fillWeek", { n: warn.no })}
          </button>
        </div>
      )}
      {cls.subjects.length === 0 ? (
        <Empty>{t("gradeSubs.noSubjects")}</Empty>
      ) : (
        <>
          <div className="card hidden overflow-x-auto sm:block">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr>
                  <th className="sticky left-0 z-10 bg-surface px-3 py-2 text-left font-medium">
                    {t("gradeSubs.subject")}
                  </th>
                  {qWeeks.map((w) => {
                    const isNow = current?.key === w.key;
                    return (
                      <th
                        key={w.key}
                        scope="col"
                        aria-current={isNow ? "date" : undefined}
                        className={`min-w-20 px-2 py-2 text-center font-medium ${
                          isNow ? "bg-accent/10" : ""
                        } ${w.holiday || isPast(w) ? "text-muted" : ""}`}
                      >
                        <div>{w.no}</div>
                        <div className="text-[11px] font-normal text-muted">
                          {w.holiday ? t("gradeSubs.holiday") : weekDates(w, locale)}
                        </div>
                        {isNow && <Badge tone="accent">{t("gradeSubs.now")}</Badge>}
                        {!isNow && !w.holiday && w.startsAt > now && openedSet.has(w.key) && (
                          <Badge tone="ok">{t("gradeSubs.openedEarlyBadge")}</Badge>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {cls.subjects.map((s) => (
                  <tr key={s.id} className="border-t border-line">
                    <th
                      scope="row"
                      className="sticky left-0 z-10 bg-surface px-3 py-2 text-left font-normal"
                    >
                      {s.title}
                    </th>
                    {qWeeks.map((w) => {
                      const isNow = current?.key === w.key;
                      if (w.holiday)
                        return (
                          <td key={w.key} className="bg-line/30 text-center text-muted">
                            ·
                          </td>
                        );
                      const n = countOf(s.id, w);
                      const dc = daysOf(s.id, w);
                      const sm = sampleOf(s.id, w);
                      const picked = cell?.subjectId === s.id && cell.week.key === w.key;
                      return (
                        <td
                          key={w.key}
                          className={`p-1 text-center ${isNow ? "bg-accent/10" : ""}`}
                        >
                          <button
                            type="button"
                            onClick={() => open(s.id, w)}
                            aria-label={cellLabel(s.title, w, n)}
                            className={`flex h-9 w-full flex-col items-center justify-center leading-tight ${cellClass(n, w, picked)}`}
                          >
                            <span>
                              {n || "+"}
                              {sm && <span className="ml-0.5 text-[11px]">🎁</span>}
                            </span>
                            {dc > 0 && (
                              <span className="text-[10px] font-normal opacity-80">
                                {t("gradeSubs.daysShort", { n: dc })}
                              </span>
                            )}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* Телефон: та же сетка списком по неделям, без прокрутки вбок. */}
          <ol className="space-y-3 sm:hidden">
            {qWeeks.map((w) => {
              const isNow = current?.key === w.key;
              return (
                <li
                  key={w.key}
                  className={`card p-3 ${isNow ? "border-accent/50" : ""} ${
                    isPast(w) && !isNow ? "opacity-75" : ""
                  }`}
                >
                  <div className="mb-2 flex items-center gap-2 text-sm">
                    <span className="font-semibold">{t("gradeSubs.week", { n: w.no })}</span>
                    <span className="text-muted">
                      {w.holiday ? t("gradeSubs.holiday") : weekDates(w, locale)}
                    </span>
                    {isNow && <Badge tone="accent">{t("gradeSubs.now")}</Badge>}
                    {!isNow && !w.holiday && w.startsAt > now && openedSet.has(w.key) && (
                      <Badge tone="ok">{t("gradeSubs.openedEarlyBadge")}</Badge>
                    )}
                  </div>
                  {!w.holiday && (
                    <ul className="space-y-1.5">
                      {cls.subjects.map((s) => {
                        const n = countOf(s.id, w);
                        const dc = daysOf(s.id, w);
                        const sm = sampleOf(s.id, w);
                        return (
                          <li key={s.id}>
                            <button
                              type="button"
                              onClick={() => open(s.id, w)}
                              aria-label={cellLabel(s.title, w, n)}
                              className={`flex min-h-11 w-full items-center justify-between px-3 ${cellClass(n, w, false)}`}
                            >
                              <span className="text-fg">
                                {s.title}
                                {sm && <span className="ml-1">🎁</span>}
                              </span>
                              <span>
                                {n
                                  ? dc > 0
                                    ? `${t("gradeSubs.filesN", { n })} · ${t("gradeSubs.daysShort", { n: dc })}`
                                    : t("gradeSubs.filesN", { n })
                                  : t("gradeSubs.add")}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ol>
        </>
      )}
      {cell && (
        <SidePanel
          title={t("gradeSubs.editTitle", {
            subject: cls.subjects.find((s) => s.id === cell.subjectId)?.title ?? "",
            n: cell.week.no,
            dates: weekDates(cell.week, locale),
          })}
          closeLabel={t("gradeSubs.close")}
          onClose={close}
        >
          <WeekEditor
            key={`${cls.id}:${cell.subjectId}:${cell.week.key}`}
            t={t}
            locale={locale}
            classId={cls.id}
            subject={cls.subjects.find((s) => s.id === cell.subjectId)!}
            week={cell.week}
            now={now}
            openedNow={openedSet.has(cell.week.key)}
            onOpenedChange={setOpenedKeys}
            onSaved={({ count, days, sample }) => {
              const k = `${cls.id}:${cell.subjectId}:${cell.week.key}`;
              setCounts((c) => ({ ...c, [k]: count }));
              setDayCounts((d) => ({ ...d, [k]: days }));
              setHasSample((s) => ({ ...s, [k]: sample }));
            }}
            onDirty={(v) => (dirty.current = v)}
            prev={at > 0 ? () => step(-1) : undefined}
            next={at >= 0 && at < teach.length - 1 ? () => step(1) : undefined}
          />
        </SidePanel>
      )}
    </div>
  );
}

/**
 * Боковая панель поверх страницы (нативный <dialog>): справа на компьютере,
 * на весь экран на телефоне. Esc и клик по фону закрывают.
 */
function SidePanel({
  title,
  closeLabel,
  onClose,
  children,
}: {
  title: string;
  closeLabel: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => (e.preventDefault(), onClose())}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="m-0 ml-auto h-dvh max-h-dvh w-full max-w-full bg-transparent p-0 backdrop:bg-black/40 sm:max-w-xl"
    >
      <div className="flex h-full flex-col bg-surface text-fg shadow-xl sm:border-l sm:border-line">
        <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <h2 className="text-base font-semibold">{title}</h2>
          <button type="button" className="btn-ghost text-sm" onClick={onClose}>
            {closeLabel}
          </button>
        </header>
        <div className="flex-1 overflow-y-auto p-4">{children}</div>
      </div>
    </dialog>
  );
}

type FileRow = { path: string; name: string; size: number | null; day?: WeekDay; sample?: boolean };
type LinkRow = { title: string; url: string; day?: WeekDay; sample?: boolean };
type DayTab = 0 | WeekDay;

/** «11 янв.»: календарная дата дня внутри учебной недели (1 = Пн … 5 = Пт). */
function dayShortDate(weekStartDay: string, day: WeekDay, locale: string): string {
  const iso = shiftIsoDay(weekStartDay, day - 1);
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${iso}T12:00:00Z`));
}

function WeekEditor({
  t,
  locale,
  classId,
  subject,
  week,
  now,
  openedNow,
  onOpenedChange,
  onSaved,
  onDirty,
  prev,
  next,
}: {
  t: AdminT;
  locale: string;
  classId: string;
  subject: { id: string; title: string };
  week: WeekRow;
  now: number;
  openedNow: boolean;
  onOpenedChange: (keys: string[]) => void;
  onSaved: (meta: { count: number; days: number; sample: boolean }) => void;
  onDirty: (dirty: boolean) => void;
  prev?: () => void;
  next?: () => void;
}) {
  const router = useRouter();
  const at = { classId, subjectId: subject.id, weekKey: week.key };
  const [files, setFiles] = useState<FileRow[] | null>(null);
  const [links, setLinks] = useState<LinkRow[]>([]);
  const [activeDay, setActiveDay] = useState<DayTab>(0);
  const [progress, setProgress] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [dirty, setDirtyState] = useState(false);
  const [testNote, setTestNote] = useState<string | null>(null);
  const toggleOpen = useAction(async (open: boolean) => {
    const r = await toggleGradeWeekOpenFn({ data: { weekKey: week.key, open } });
    onOpenedChange(r.openedNow);
    await router.invalidate();
  });
  const setDirty = (v: boolean) => (setDirtyState(v), onDirty(v));
  const leave = (go?: () => void) => () => {
    if (go && (!dirty || window.confirm(t("gradeSubs.unsaved")))) go();
  };
  const load = useAction(async () => {
    const m = await gradeWeekFn({ data: at });
    setFiles(m.files);
    setLinks(m.links);
    // Если «Вся неделя» пустая, а файлы разложены по дням (Пн–Пт), сразу открываем первый заполненный день.
    const hasGeneral = m.files.some((f) => f.day == null) || m.links.some((l) => l.day == null);
    if (!hasGeneral) {
      const firstDay = WEEK_DAYS.find(
        (d) => m.files.some((f) => f.day === d) || m.links.some((l) => l.day === d),
      );
      if (firstDay) setActiveDay(firstDay);
    }
  });
  useEffect(() => {
    void load.run().catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const upload = useAction(async (list: FileList) => {
    const added: FileRow[] = [];
    const tagDay = activeDay === 0 ? undefined : activeDay;
    for (const file of Array.from(list)) {
      setProgress(t("gradeSubs.uploading", { name: file.name }));
      const path = await uploadFile("file", file, t, (status) =>
        t("gradeSubs.uploadFailed", { status }),
      );
      added.push({ path, name: file.name, size: file.size, ...(tagDay ? { day: tagDay } : {}) });
    }
    setProgress(null);
    setFiles((f) => [...(f ?? []), ...added]);
    setSaved(false);
    setDirty(true);
  });
  const save = useAction(async () => {
    const m = await saveGradeWeekFn({
      data: {
        ...at,
        files: files ?? [],
        links: links.filter((l) => l.title.trim() || l.url.trim()),
      },
    });
    setFiles(m.files);
    setLinks(m.links);
    setSaved(true);
    setDirty(false);
    const days = new Set<WeekDay>();
    for (const f of m.files) if (f.day != null) days.add(f.day);
    for (const l of m.links) if (l.day != null) days.add(l.day);
    const sample = m.files.some((f) => f.sample === true) || m.links.some((l) => l.sample === true);
    onSaved({ count: m.files.length + m.links.length, days: days.size, sample });
  });
  const testSend = useAction(async () => {
    setTestNote(null);
    if (dirty) await save.run();
    const r = await testGradeWeekFn({
      data: { ...at, day: activeDay },
    });
    setTestNote(t(r.target === "you" ? "gradeSubs.testSentYou" : "gradeSubs.testSentChat"));
  });
  const dayCount = (d: DayTab) => {
    const match = (x?: WeekDay) => (d === 0 ? x == null : x === d);
    return (
      (files ?? []).filter((f) => match(f.day)).length + links.filter((l) => match(l.day)).length
    );
  };
  const visibleFiles = (files ?? [])
    .map((f, idx) => ({ f, idx }))
    .filter(({ f }) => (activeDay === 0 ? f.day == null : f.day === activeDay));
  const visibleLinks = links
    .map((l, idx) => ({ l, idx }))
    .filter(({ l }) => (activeDay === 0 ? l.day == null : l.day === activeDay));
  const dayOptions: Array<{ value: string; label: string }> = [
    { value: "0", label: t("gradeSubs.dayAll") },
    ...WEEK_DAYS.map((d) => ({
      value: String(d),
      label: `${t(`gradeSubs.day.${d}`)} · ${dayShortDate(week.day, d, locale)}`,
    })),
  ];
  return (
    <div className="space-y-4">
      <ErrorBox
        error={load.error ?? upload.error ?? save.error ?? testSend.error ?? toggleOpen.error}
      />
      {week.startsAt > now && !week.holiday && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2.5 text-xs">
          <span className="text-muted">
            {openedNow ? t("gradeSubs.openedEarlyHint") : t("gradeSubs.openNowHint")}
          </span>
          <button
            type="button"
            className={openedNow ? "btn-ghost text-xs" : "btn-secondary text-xs"}
            disabled={toggleOpen.busy}
            onClick={() => void toggleOpen.run(!openedNow).catch(() => {})}
          >
            {openedNow ? t("gradeSubs.openBySchedule") : t("gradeSubs.openNow")}
          </button>
        </div>
      )}
      {files === null ? (
        <div className="h-16 animate-pulse rounded-md bg-line/40" />
      ) : (
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            void save.run().catch(() => {});
          }}
        >
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">{t("gradeSubs.dayPicker")}</h3>
            <p className="text-xs text-muted">{t("gradeSubs.dayPickerHint")}</p>
            <div
              role="group"
              aria-label={t("gradeSubs.dayPicker")}
              className="flex flex-wrap gap-1.5"
            >
              {([0, ...WEEK_DAYS] as DayTab[]).map((d) => {
                const cnt = dayCount(d);
                const label =
                  d === 0
                    ? t("gradeSubs.dayAll")
                    : `${t(`gradeSubs.day.${d}`)} · ${dayShortDate(week.day, d, locale)}`;
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={activeDay === d}
                    onClick={() => setActiveDay(d)}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                      activeDay === d
                        ? "border-accent bg-accent/15 text-accent"
                        : "border-line bg-surface text-fg hover:bg-surface-2"
                    }`}
                  >
                    {label}
                    {cnt > 0 && <span className="ml-1.5 opacity-75">({cnt})</span>}
                  </button>
                );
              })}
            </div>
          </section>
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">{t("gradeSubs.files")}</h3>
            <p className="text-xs text-muted">{t("gradeSubs.filesHint")}</p>
            <ul className="space-y-1">
              {visibleFiles.map(({ f, idx }) => (
                <li
                  key={`${f.path}-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line px-3 py-2 text-sm"
                >
                  <span className="min-w-0 flex-1 truncate">{f.name}</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-pressed={Boolean(f.sample)}
                      title={t("gradeSubs.sampleHint")}
                      className={`rounded border px-2 py-0.5 text-xs transition-colors ${
                        f.sample
                          ? "border-accent bg-accent/15 font-medium text-accent"
                          : "border-line text-muted hover:text-fg"
                      }`}
                      onClick={() => {
                        setFiles(
                          files.map((x, j) =>
                            j === idx
                              ? x.sample
                                ? {
                                    path: x.path,
                                    name: x.name,
                                    size: x.size,
                                    ...(x.day ? { day: x.day } : {}),
                                  }
                                : { ...x, sample: true }
                              : x,
                          ),
                        );
                        setSaved(false);
                        setDirty(true);
                      }}
                    >
                      🎁
                    </button>
                    <select
                      className="input h-7 w-auto py-0 text-xs"
                      aria-label={t("gradeSubs.dayMove")}
                      value={String(f.day ?? 0)}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        const nextDay = v >= 1 && v <= 5 ? (v as WeekDay) : undefined;
                        setFiles(
                          files.map((x, j) =>
                            j === idx
                              ? nextDay
                                ? { ...x, day: nextDay }
                                : {
                                    path: x.path,
                                    name: x.name,
                                    size: x.size,
                                    ...(x.sample ? { sample: true } : {}),
                                  }
                              : x,
                          ),
                        );
                        setSaved(false);
                        setDirty(true);
                      }}
                    >
                      {dayOptions.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn-ghost text-xs text-danger"
                      aria-label={t("gradeSubs.removeOf", { name: f.name })}
                      onClick={() => (
                        setFiles(files.filter((_, j) => j !== idx)),
                        (setSaved(false), setDirty(true))
                      )}
                    >
                      {t("gradeSubs.remove")}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            <label className="btn-secondary inline-flex cursor-pointer">
              {upload.busy ? progress : t("gradeSubs.upload")}
              <input
                type="file"
                multiple
                className="sr-only"
                disabled={upload.busy}
                onChange={(e) => {
                  const list = e.target.files;
                  if (list?.length) void upload.run(list).catch(() => setProgress(null));
                  e.target.value = "";
                }}
              />
            </label>
          </section>
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">{t("gradeSubs.links")}</h3>
            <p className="text-xs text-muted">{t("gradeSubs.linksHint")}</p>
            {visibleLinks.map(({ l, idx }) => (
              <div key={idx} className="grid gap-2 sm:grid-cols-[1fr_1.4fr_auto_auto_auto]">
                <input
                  className="input"
                  aria-label={t("gradeSubs.linkTitle")}
                  placeholder={t("gradeSubs.linkTitle")}
                  maxLength={80}
                  value={l.title}
                  onChange={(e) => (
                    setLinks(
                      links.map((x, j) => (j === idx ? { ...x, title: e.target.value } : x)),
                    ),
                    setSaved(false),
                    setDirty(true)
                  )}
                />
                <input
                  className="input"
                  type="url"
                  aria-label={t("gradeSubs.linkUrl")}
                  placeholder="https://"
                  value={l.url}
                  onChange={(e) => (
                    setLinks(links.map((x, j) => (j === idx ? { ...x, url: e.target.value } : x))),
                    setSaved(false),
                    setDirty(true)
                  )}
                />
                <button
                  type="button"
                  aria-pressed={Boolean(l.sample)}
                  title={t("gradeSubs.sampleHint")}
                  className={`rounded border px-2 py-1 text-xs transition-colors ${
                    l.sample
                      ? "border-accent bg-accent/15 font-medium text-accent"
                      : "border-line text-muted hover:text-fg"
                  }`}
                  onClick={() => {
                    setLinks(
                      links.map((x, j) =>
                        j === idx
                          ? x.sample
                            ? { title: x.title, url: x.url, ...(x.day ? { day: x.day } : {}) }
                            : { ...x, sample: true }
                          : x,
                      ),
                    );
                    setSaved(false);
                    setDirty(true);
                  }}
                >
                  🎁
                </button>
                <select
                  className="input w-auto text-xs"
                  aria-label={t("gradeSubs.dayMove")}
                  value={String(l.day ?? 0)}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    const nextDay = v >= 1 && v <= 5 ? (v as WeekDay) : undefined;
                    setLinks(
                      links.map((x, j) =>
                        j === idx
                          ? nextDay
                            ? { ...x, day: nextDay }
                            : {
                                title: x.title,
                                url: x.url,
                                ...(x.sample ? { sample: true } : {}),
                              }
                          : x,
                      ),
                    );
                    setSaved(false);
                    setDirty(true);
                  }}
                >
                  {dayOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn-ghost text-xs text-danger"
                  onClick={() => (
                    setLinks(links.filter((_, j) => j !== idx)),
                    (setSaved(false), setDirty(true))
                  )}
                >
                  {t("gradeSubs.remove")}
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn-ghost text-sm"
              onClick={() => (
                setLinks([
                  ...links,
                  { title: "", url: "", ...(activeDay !== 0 ? { day: activeDay } : {}) },
                ]),
                setDirty(true)
              )}
            >
              {t("gradeSubs.addLink")}
            </button>
          </section>
          <div className="sticky bottom-0 -mx-4 flex flex-col gap-2 border-t border-line bg-surface px-4 py-3 sm:flex-row sm:items-center sm:gap-3">
            <span className="flex flex-wrap items-center gap-2">
              <button className="btn-primary" disabled={save.busy || upload.busy}>
                {t("gradeSubs.save")}
              </button>
              <button
                type="button"
                className="btn-secondary text-xs"
                disabled={
                  testSend.busy ||
                  save.busy ||
                  upload.busy ||
                  (activeDay === 0
                    ? (files?.length ?? 0) + links.length === 0
                    : dayCount(activeDay) === 0)
                }
                onClick={() => void testSend.run().catch(() => {})}
              >
                {testSend.busy ? t("gradeSubs.testSending") : t("gradeSubs.testSend")}
              </button>
              {saved && !testNote && (
                <span className="text-sm text-ok">{t("gradeSubs.saved")}</span>
              )}
              {testNote && <span className="text-xs text-ok">{testNote}</span>}
              {dirty && !saved && (
                <span className="text-xs text-muted">{t("gradeSubs.notSaved")}</span>
              )}
            </span>
            <span className="grid grid-cols-2 gap-1 sm:ml-auto sm:flex">
              <button
                type="button"
                className="btn-ghost text-sm"
                disabled={!prev}
                onClick={leave(prev)}
              >
                {t("gradeSubs.prevWeek")}
              </button>
              <button
                type="button"
                className="btn-ghost text-sm"
                disabled={!next}
                onClick={leave(next)}
              >
                {t("gradeSubs.nextWeek")}
              </button>
            </span>
          </div>
        </form>
      )}
    </div>
  );
}

/** Сводка свёрнутого класса: «предметов: 3, неделя 2 000 ₸, месяц 7 000 ₸». */
function classSummary(c: GradeClass, products: Data["products"], t: AdminT): string {
  const parts = [t("gradeSubs.subjectsN", { n: c.subjects.length })];
  for (const p of PERIODS) {
    const pr = products.find((x) => x.id === c.products[p]);
    if (pr)
      parts.push(`${t(`gradeSubs.periodShort.${p}`)} ${formatMoneyUi(pr.price, pr.currency)}`);
  }
  return parts.join(", ");
}

/** Новый короткий id: префикс и первый свободный номер (идёт в callback_data бота). */
function nextId(prefix: string, taken: readonly string[]): string {
  for (let n = 1; ; n++) if (!taken.includes(`${prefix}${n}`)) return `${prefix}${n}`;
}

type QuarterDraft = Omit<Quarter, "holidays"> & { holidays: string };

function Setup({ data, t }: { data: Data; t: AdminT }) {
  const router = useRouter();
  const [openTime, setOpenTime] = useState(data.cfg.openTime);
  const [openDaysBefore, setOpenDaysBefore] = useState<OpenDaysBefore>(
    data.cfg.openDaysBefore ?? 0,
  );
  const [protect, setProtect] = useState(data.cfg.protect);
  const [watermark, setWatermark] = useState(Boolean(data.cfg.watermark));
  const [quarters, setQuarters] = useState<QuarterDraft[]>(
    data.cfg.quarters.map((q) => ({ ...q, holidays: q.holidays.join(", ") })),
  );
  const [classes, setClasses] = useState<GradeClass[]>(data.cfg.classes);
  const [saved, setSaved] = useState(false);
  const [dirty, setDirty] = useState(false);
  const touch = () => (setSaved(false), setDirty(true));
  const setQ = (i: number, patch: Partial<QuarterDraft>) => (
    setQuarters((x) => x.map((q, j) => (j === i ? { ...q, ...patch } : q))),
    touch()
  );
  const setC = (i: number, patch: Partial<GradeClass>) => (
    setClasses((x) => x.map((c, j) => (j === i ? { ...c, ...patch } : c))),
    touch()
  );
  const save = useAction(async () => {
    const config: GradeConfig = {
      openTime,
      openDaysBefore,
      quarters: quarters.map((q) => ({
        ...q,
        weeks: Number(q.weeks),
        holidays: q.holidays
          .split(/[,;\s]+/)
          .map((x) => Number(x))
          .filter((n) => Number.isInteger(n) && n > 0),
      })),
      classes,
      openedNow: data.cfg.openedNow,
      protect,
      watermark,
    };
    await saveGradeSubsFn({ data: { config } });
    setSaved(true);
    setDirty(false);
    await router.invalidate();
  });
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save.run().catch(() => {});
      }}
    >
      <Card title={t("gradeSubs.weekCard")}>
        <div className="p-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={t("gradeSubs.openTime")}
              hint={t("gradeSubs.openTimeHint", { tz: data.timezone })}
            >
              <input
                className="input w-32"
                type="time"
                required
                value={openTime}
                onChange={(e) => (setOpenTime(e.target.value), touch())}
              />
            </Field>
            <Field label={t("gradeSubs.openDaysBefore")} hint={t("gradeSubs.openDaysBeforeHint")}>
              <select
                className="input max-w-xs"
                value={String(openDaysBefore)}
                onChange={(e) => (
                  setOpenDaysBefore(Number(e.target.value) as OpenDaysBefore),
                  touch()
                )}
              >
                <option value="0">{t("gradeSubs.openDaysBefore.0")}</option>
                <option value="1">{t("gradeSubs.openDaysBefore.1")}</option>
                <option value="2">{t("gradeSubs.openDaysBefore.2")}</option>
              </select>
            </Field>
          </div>
          <label className="mt-4 flex items-start gap-2 text-sm">
            <Switch
              checked={protect}
              onChange={(v) => (setProtect(v), touch())}
              label={t("gradeSubs.protect")}
            />
            <span>
              {t("gradeSubs.protect")}
              <span className="block text-xs text-muted">{t("gradeSubs.protectHint")}</span>
            </span>
          </label>
          <label className="mt-3 flex items-start gap-2 text-sm">
            <Switch
              checked={watermark}
              onChange={(v) => (setWatermark(v), touch())}
              label={t("gradeSubs.watermark")}
            />
            <span>
              {t("gradeSubs.watermark")}
              <span className="block text-xs text-muted">{t("gradeSubs.watermarkHint")}</span>
            </span>
          </label>
        </div>
      </Card>
      <Card title={t("gradeSubs.quarters")}>
        <div className="space-y-4 p-4">
          <p className="text-xs text-muted">{t("gradeSubs.quartersHint")}</p>
          {quarters.map((q, i) => (
            <div
              key={q.id}
              className="grid gap-3 rounded-lg border border-line p-3 sm:grid-cols-[2fr_1.4fr_0.8fr_1.4fr_auto] sm:items-end"
            >
              <Field label={t("gradeSubs.quarterTitle")}>
                <input
                  className="input"
                  required
                  maxLength={60}
                  value={q.title}
                  onChange={(e) => setQ(i, { title: e.target.value })}
                />
              </Field>
              <Field label={t("gradeSubs.quarterStart")}>
                <input
                  className="input"
                  type="date"
                  required
                  value={q.start}
                  onChange={(e) => setQ(i, { start: e.target.value })}
                />
              </Field>
              <Field label={t("gradeSubs.quarterWeeks")}>
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={16}
                  required
                  value={q.weeks}
                  onChange={(e) => setQ(i, { weeks: Number(e.target.value) })}
                />
              </Field>
              <Field
                label={t("gradeSubs.quarterHolidays")}
                hint={t("gradeSubs.quarterHolidaysHint")}
              >
                <input
                  className="input"
                  inputMode="numeric"
                  value={q.holidays}
                  onChange={(e) => setQ(i, { holidays: e.target.value })}
                />
              </Field>
              <button
                type="button"
                className="btn-ghost text-xs text-danger"
                onClick={() => (setQuarters(quarters.filter((_, j) => j !== i)), touch())}
              >
                {t("gradeSubs.removeQuarter")}
              </button>
            </div>
          ))}
          <button
            type="button"
            className="btn-secondary"
            disabled={quarters.length >= 8}
            onClick={() => (
              setQuarters([
                ...quarters,
                {
                  id: nextId(
                    "q",
                    quarters.map((q) => q.id),
                  ),
                  title: "",
                  start: "",
                  weeks: 9,
                  holidays: "",
                },
              ]),
              touch()
            )}
          >
            {t("gradeSubs.addQuarter")}
          </button>
        </div>
      </Card>
      <Card title={t("gradeSubs.classes")}>
        <div className="space-y-4 p-4">
          <p className="text-xs text-muted">{t("gradeSubs.classesHint")}</p>
          {classes.map((c, i) => (
            <details
              key={c.id}
              open={!c.title || classes.length === 1 || undefined}
              className="group rounded-lg border border-line"
            >
              <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-3 py-3 [&::-webkit-details-marker]:hidden">
                <span aria-hidden className="text-muted transition-transform group-open:rotate-90">
                  ›
                </span>
                <span className="font-semibold">{c.title || t("gradeSubs.newClass")}</span>
                <Badge tone={c.open ? "ok" : "neutral"}>
                  {c.open ? t("gradeSubs.classOpen") : t("gradeSubs.soonBadge")}
                </Badge>
                <span className="text-xs text-muted">{classSummary(c, data.products, t)}</span>
              </summary>
              <div className="space-y-3 border-t border-line p-3">
                <div className="flex flex-wrap items-end gap-3">
                  <div className="min-w-48 flex-1">
                    <Field label={t("gradeSubs.classTitle")}>
                      <input
                        className="input"
                        required
                        maxLength={60}
                        value={c.title}
                        onChange={(e) => setC(i, { title: e.target.value })}
                      />
                    </Field>
                  </div>
                  <label className="flex items-center gap-2 pb-2 text-sm">
                    <Switch
                      checked={c.open}
                      onChange={(v) => setC(i, { open: v })}
                      label={t("gradeSubs.classOpen")}
                    />
                    <span>
                      {t("gradeSubs.classOpen")}
                      <span className="block text-xs text-muted">
                        {t("gradeSubs.classOpenHint")}
                      </span>
                    </span>
                  </label>
                </div>
                <div>
                  <div className="label">{t("gradeSubs.subjects")}</div>
                  <div className="space-y-2">
                    {c.subjects.map((s, k) => (
                      <div key={s.id} className="flex gap-2">
                        <input
                          className="input"
                          required
                          maxLength={60}
                          aria-label={t("gradeSubs.subjectTitle")}
                          value={s.title}
                          onChange={(e) =>
                            setC(i, {
                              subjects: c.subjects.map((x, j) =>
                                j === k ? { ...x, title: e.target.value } : x,
                              ),
                            })
                          }
                        />
                        <button
                          type="button"
                          className="btn-ghost text-xs text-danger"
                          aria-label={t("gradeSubs.removeOf", { name: s.title })}
                          onClick={() =>
                            setC(i, { subjects: c.subjects.filter((_, j) => j !== k) })
                          }
                        >
                          {t("gradeSubs.remove")}
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      className="btn-ghost text-sm"
                      disabled={c.subjects.length >= 20}
                      onClick={() =>
                        setC(i, {
                          subjects: [
                            ...c.subjects,
                            {
                              id: nextId(
                                "s",
                                c.subjects.map((s) => s.id),
                              ),
                              title: "",
                            },
                          ],
                        })
                      }
                    >
                      {t("gradeSubs.addSubject")}
                    </button>
                  </div>
                </div>
                <div>
                  <div className="label">{t("gradeSubs.products")}</div>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {PERIODS.map((p) => (
                      <Field key={p} label={t(`gradeSubs.period.${p}`)}>
                        <select
                          className="input"
                          value={c.products[p] ?? ""}
                          onChange={(e) =>
                            setC(i, {
                              products: { ...c.products, [p]: e.target.value || undefined },
                            })
                          }
                        >
                          <option value="">{t("gradeSubs.noProduct")}</option>
                          {data.products.map((pr) => (
                            <option key={pr.id} value={pr.id}>
                              {pr.name} · {formatMoneyUi(pr.price, pr.currency)}
                            </option>
                          ))}
                        </select>
                      </Field>
                    ))}
                  </div>
                  {PERIODS.some((p) => c.products[p]) && (
                    <EditPrices cls={c} products={data.products} t={t} />
                  )}
                  {PERIODS.some((p) => !c.products[p]) && (
                    <CreateProducts
                      cls={c}
                      saved={data.cfg.classes.some((x) => x.id === c.id)}
                      t={t}
                      onCreated={(cfg) => {
                        const fresh = cfg.classes.find((x) => x.id === c.id);
                        if (fresh) setC(i, { products: fresh.products });
                      }}
                    />
                  )}
                </div>
                <button
                  type="button"
                  className="btn-ghost text-xs text-danger"
                  onClick={() => (setClasses(classes.filter((_, j) => j !== i)), touch())}
                >
                  {t("gradeSubs.removeClass")}
                </button>
              </div>
            </details>
          ))}
          <button
            type="button"
            className="btn-secondary"
            disabled={classes.length >= 12}
            onClick={() => (
              setClasses([
                ...classes,
                {
                  id: nextId(
                    "c",
                    classes.map((c) => c.id),
                  ),
                  title: "",
                  subjects: [],
                  products: {},
                  open: true,
                },
              ]),
              touch()
            )}
          >
            {t("gradeSubs.addClass")}
          </button>
          <p className="text-xs text-muted">{t("gradeSubs.removeWarn")}</p>
        </div>
      </Card>
      <ErrorBox error={save.error} />
      <div className="sticky bottom-14 z-20 -mx-4 flex flex-wrap items-center gap-3 border-t border-line bg-bg px-4 py-3 max-md:pr-16 md:bottom-0">
        <button className="btn-primary" disabled={save.busy}>
          {t("gradeSubs.save")}
        </button>
        {saved ? (
          <span className="text-sm text-ok">{t("gradeSubs.saved")}</span>
        ) : (
          dirty && <span className="text-xs text-muted">{t("gradeSubs.notSaved")}</span>
        )}
      </div>
    </form>
  );
}

/** Что осталось до продаж: бот, четверть, открытый класс, товары, ссылки на бота. */
function Launch({ data, t, onOpenSetup }: { data: Data; t: AdminT; onOpenSetup: () => void }) {
  const router = useRouter();
  const { setup, cfg } = data;
  const [fixed, setFixed] = useState<number | null>(null);
  const fix = useAction(async () => {
    const r = await fixGradeLinksFn();
    setFixed(r.fixed);
    await router.invalidate();
  });
  const titleOf = (id: string) => cfg.classes.find((c) => c.id === id)?.title ?? id;
  const goSetup = (
    <button type="button" className="btn-secondary text-xs" onClick={onOpenSetup}>
      {t("gradeSubs.tabSetup")}
    </button>
  );
  const steps: Array<{ ok: boolean; text: string; action?: React.ReactNode }> = [
    {
      ok: setup.tokenOk,
      text:
        setup.tokenOk && setup.bot
          ? t("gradeSubs.launch.botOk", { bot: setup.bot })
          : t("gradeSubs.launch.bot"),
      action: setup.tokenOk ? undefined : (
        <Link to="/admin/settings" hash="telegram" className="btn-secondary text-xs">
          {t("gradeSubs.goChannels")}
        </Link>
      ),
    },
    {
      ok: setup.payOk,
      text: t(setup.payOk ? "gradeSubs.launch.payOk" : "gradeSubs.launch.pay"),
      action: setup.payOk ? undefined : (
        <Link to="/admin/settings" hash="payment-methods" className="btn-secondary text-xs">
          {t("gradeSubs.goPayments")}
        </Link>
      ),
    },
    {
      ok: setup.quarters,
      text: t("gradeSubs.launch.quarters"),
      action: setup.quarters ? undefined : goSetup,
    },
    {
      ok: setup.classOpen,
      text: t("gradeSubs.launch.open"),
      action: setup.classOpen ? undefined : goSetup,
    },
    ...setup.noProducts.map((id) => ({
      ok: false,
      text: t("gradeSubs.launch.products", { cls: titleOf(id) }),
      action: goSetup,
    })),
  ];
  if (setup.badLinks.length)
    steps.push({
      ok: false,
      text: t("gradeSubs.launch.links", { n: setup.badLinks.length }),
      action: setup.tokenOk ? (
        <button
          type="button"
          className="btn-primary text-xs"
          disabled={fix.busy}
          onClick={() => void fix.run().catch(() => {})}
        >
          {t("gradeSubs.launch.fixLinks")}
        </button>
      ) : undefined,
    });
  const todo = steps.filter((x) => !x.ok);
  const done = steps.length - todo.length;
  if (!todo.length)
    return fixed != null ? (
      <p className="mb-4 text-sm text-ok">{t("gradeSubs.launch.fixed", { n: fixed })}</p>
    ) : null;
  return (
    <section
      aria-label={t("gradeSubs.launch.title")}
      className="mb-5 rounded-xl border border-warn/40 bg-warn/10 p-4"
    >
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-sm font-semibold">{t("gradeSubs.launch.title")}</h2>
        <span className="text-xs text-muted">
          {t("gradeSubs.launch.progress", { done, total: steps.length })}
        </span>
      </div>
      <div
        className="mb-3 h-1.5 overflow-hidden rounded-full bg-line/60"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={steps.length}
        aria-valuenow={done}
        aria-label={t("gradeSubs.launch.progress", { done, total: steps.length })}
      >
        <div
          className="h-full rounded-full bg-accent"
          style={{ width: `${Math.round((done / steps.length) * 100)}%` }}
        />
      </div>
      <ul className="space-y-2 text-sm">
        {todo.map((x) => (
          <li
            key={x.text}
            className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
          >
            <span className="flex items-start gap-2">
              <span aria-hidden className="mt-0.5 text-warn">
                ●
              </span>
              <span>{x.text}</span>
            </span>
            {x.action && <span className="shrink-0 pl-5 sm:pl-0">{x.action}</span>}
          </li>
        ))}
      </ul>
      <ErrorBox error={fix.error} />
    </section>
  );
}

/** Правка цен привязанных товаров класса прямо в «Настройке», без перехода в «Товары». */
function EditPrices({
  cls,
  products,
  t,
}: {
  cls: GradeClass;
  products: Data["products"];
  t: AdminT;
}) {
  const router = useRouter();
  const linked = PERIODS.filter((p) => Boolean(cls.products[p]));
  const [prices, setPrices] = useState<Partial<Record<Period, string>>>(() => {
    const init: Partial<Record<Period, string>> = {};
    for (const p of linked) {
      const pr = products.find((x) => x.id === cls.products[p]);
      if (pr) init[p] = String(Math.round(pr.price));
    }
    return init;
  });
  const [saved, setSaved] = useState(false);
  const save = useAction(async () => {
    setSaved(false);
    const out: Partial<Record<Period, number>> = {};
    for (const p of linked) if (prices[p]) out[p] = Number(prices[p]);
    await updateGradePricesFn({ data: { classId: cls.id, prices: out } });
    setSaved(true);
    await router.invalidate();
  });
  return (
    <div className="mt-3 rounded-lg bg-surface-2 p-3">
      <div className="flex flex-wrap items-end gap-2">
        {linked.map((p) => (
          <label key={p} className="text-xs">
            <span className="mb-1 block text-muted">
              {t("gradeSubs.price", { period: t(`gradeSubs.period.${p}`) })}
            </span>
            <input
              className="input w-28"
              type="number"
              inputMode="numeric"
              min={1}
              value={prices[p] ?? ""}
              onChange={(e) => (setSaved(false), setPrices({ ...prices, [p]: e.target.value }))}
            />
          </label>
        ))}
        <button
          type="button"
          className="btn-secondary"
          disabled={save.busy || linked.every((p) => !prices[p])}
          onClick={() => void save.run().catch(() => {})}
        >
          {t("gradeSubs.updatePrices")}
        </button>
        {saved && <span className="text-xs text-ok">{t("gradeSubs.pricesUpdated")}</span>}
      </div>
      <ErrorBox error={save.error} />
    </div>
  );
}

/** Цены недели, месяца и четверти → три товара класса одной кнопкой. */
function CreateProducts({
  cls,
  saved,
  t,
  onCreated,
}: {
  cls: GradeClass;
  saved: boolean;
  t: AdminT;
  onCreated: (cfg: GradeConfig) => void;
}) {
  const router = useRouter();
  const missing = PERIODS.filter((p) => !cls.products[p]);
  const [prices, setPrices] = useState<Partial<Record<Period, string>>>({});
  const [done, setDone] = useState(false);
  const create = useAction(async () => {
    const out: Partial<Record<Period, number>> = {};
    for (const p of missing) if (prices[p]) out[p] = Number(prices[p]);
    const r = await createGradeProductsFn({ data: { classId: cls.id, prices: out } });
    onCreated(r.config);
    setDone(true);
    await router.invalidate();
  });
  if (!saved) return <p className="mt-2 text-xs text-muted">{t("gradeSubs.saveClassFirst")}</p>;
  return (
    <div className="mt-3 rounded-lg bg-surface-2 p-3">
      <div className="flex flex-wrap items-end gap-2">
        {missing.map((p) => (
          <label key={p} className="text-xs">
            <span className="mb-1 block text-muted">
              {t("gradeSubs.price", { period: t(`gradeSubs.period.${p}`) })}
            </span>
            <input
              className="input w-28"
              type="number"
              inputMode="numeric"
              min={1}
              value={prices[p] ?? ""}
              onChange={(e) => setPrices({ ...prices, [p]: e.target.value })}
            />
          </label>
        ))}
        <button
          type="button"
          className="btn-secondary"
          disabled={create.busy || missing.every((p) => !prices[p])}
          onClick={() => void create.run().catch(() => {})}
        >
          {t("gradeSubs.createProducts")}
        </button>
      </div>
      <p className="mt-2 text-xs text-muted">{t("gradeSubs.createProductsHint")}</p>
      {done && <p className="mt-1 text-xs text-ok">{t("gradeSubs.productsCreated")}</p>}
      <ErrorBox error={create.error} />
    </div>
  );
}

type Sub = Data["subscribers"][number];

function Subscribers({ data, t, locale }: { data: Data; t: AdminT; locale: string }) {
  // Один класс — сразу он (и форма сообщения его подписчикам), несколько — «все».
  const [classId, setClassId] = useState<string>(
    data.cfg.classes.length === 1 ? data.cfg.classes[0]!.id : "all",
  );
  const titleOf = new Map(data.cfg.classes.map((c) => [c.id, c.title]));
  const day = (ms: number) =>
    new Intl.DateTimeFormat(locale, {
      timeZone: data.timezone,
      day: "numeric",
      month: "long",
    }).format(new Date(ms));
  const list = data.subscribers.filter((s) => classId === "all" || s.classId === classId);
  const stats = data.stats.filter((s) => classId === "all" || s.classId === classId);
  const sum = (k: "active" | "ending" | "ended" | "blocked") => stats.reduce((a, s) => a + s[k], 0);
  return (
    <div className="space-y-4">
      {data.cfg.classes.length > 1 && (
        <Chips
          label={t("gradeSubs.class")}
          items={[{ id: "all", title: t("gradeSubs.allClasses") }, ...data.cfg.classes]}
          value={classId}
          onChange={setClassId}
        />
      )}
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(["active", "ending", "ended", "blocked"] as const).map((k) => (
          <div key={k} className="card px-4 py-3">
            <dt className="text-xs text-muted">{t(`gradeSubs.stats.${k}`)}</dt>
            <dd className="text-2xl font-semibold tabular-nums">{sum(k)}</dd>
          </div>
        ))}
      </dl>
      {list.length === 0 ? (
        <Empty>{t("gradeSubs.subscribersEmpty")}</Empty>
      ) : (
        <ul className="card divide-y divide-line">
          {list.map((s) => (
            <SubscriberRow
              key={`${s.telegramId}:${s.classId}`}
              s={s}
              data={data}
              t={t}
              day={day}
              classTitle={titleOf.get(s.classId) ?? s.classId}
            />
          ))}
        </ul>
      )}
      {classId !== "all" && <Broadcast data={data} classId={classId} t={t} />}
    </div>
  );
}

function SubscriberRow({
  s,
  data,
  t,
  day,
  classTitle,
}: {
  s: Sub;
  data: Data;
  t: AdminT;
  day: (ms: number) => string;
  classTitle: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<null | "grant" | "move" | { revoke: string }>(null);
  const [weeks, setWeeks] = useState(1);
  const [reason, setReason] = useState("");
  const [to, setTo] = useState("");
  const [itemId, setItemId] = useState("");
  const [expanded, setExpanded] = useState(false);
  const active = s.until != null && s.until > data.now;
  const orders = s.history.filter((h) => h.kind === "order");
  const act = useAction(async () => {
    if (open === "grant")
      await grantGradeWeeksFn({
        data: { telegramId: s.telegramId, classId: s.classId, weeks, reason },
      });
    else if (open === "move")
      await moveGradeItemFn({
        data: { telegramId: s.telegramId, itemId: itemId || orders.at(-1)!.itemId, to, reason },
      });
    else if (open)
      await revokeGradeGrantFn({
        data: { telegramId: s.telegramId, grantId: open.revoke, reason },
      });
    setOpen(null);
    setReason("");
    await router.invalidate();
  });
  const others = data.cfg.classes.filter((c) => c.id !== s.classId);
  const periodName = (p: string) => t(`gradeSubs.period.${p as Period}`);
  return (
    <li className="px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium">
          {s.name}
          {s.username && <span className="ml-1 font-normal text-muted">@{s.username}</span>}
        </span>
        <span className="text-muted">{classTitle}</span>
        <span className="text-muted">{t("gradeSubs.paidWeeks", { n: s.paidWeeks })}</span>
        <span>
          {/* Последний день доступа — накануне открытия следующей недели. */}
          {s.until != null &&
            (active
              ? t("gradeSubs.untilDay", { d: day(s.until - 86_400_000) })
              : day(s.until - 86_400_000))}{" "}
          <Badge tone={active ? "ok" : "neutral"}>
            {active ? t("gradeSubs.active") : t("gradeSubs.ended")}
          </Badge>
        </span>
        {s.blocked && <Badge tone="warn">{t("gradeSubs.blocked")}</Badge>}
        <button
          type="button"
          className="btn-ghost ml-auto text-xs"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {t("gradeSubs.history")}
        </button>
      </div>
      {expanded && (
        <div className="mt-3 space-y-3 rounded-lg bg-surface-2 p-3">
          <ul className="space-y-1.5 text-xs">
            {s.history.map((h) =>
              h.kind === "order" ? (
                <li key={h.itemId}>
                  {t("gradeSubs.entry.order", {
                    id: h.orderId,
                    period: periodName(h.period),
                    date: day(h.at),
                    n: h.weeks,
                  })}
                  {h.movedFrom && (
                    <span className="text-muted">
                      {" "}
                      ·{" "}
                      {t("gradeSubs.entry.moved", {
                        cls:
                          data.cfg.classes.find((c) => c.id === h.movedFrom)?.title ?? h.movedFrom,
                      })}
                      {h.reason && ` · ${t("gradeSubs.entry.reason", { reason: h.reason })}`}
                    </span>
                  )}
                </li>
              ) : (
                <li key={h.grantId}>
                  {t("gradeSubs.entry.grant", { date: day(h.at), n: h.weeks, by: h.by })}
                  {h.reason && (
                    <span className="text-muted">
                      {" "}
                      · {t("gradeSubs.entry.reason", { reason: h.reason })}
                    </span>
                  )}{" "}
                  <button
                    type="button"
                    className="text-danger underline"
                    onClick={() => setOpen({ revoke: h.grantId })}
                  >
                    {t("gradeSubs.revoke")}
                  </button>
                </li>
              ),
            )}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-secondary text-xs"
              onClick={() => setOpen("grant")}
            >
              {t("gradeSubs.grant")}
            </button>
            {orders.length > 0 && others.length > 0 && (
              <button
                type="button"
                className="btn-secondary text-xs"
                onClick={() => (setOpen("move"), setTo(others[0]!.id))}
              >
                {t("gradeSubs.move")}
              </button>
            )}
          </div>
          {open && (
            <form
              className="space-y-3 rounded-lg border border-line bg-surface p-3"
              onSubmit={(e) => {
                e.preventDefault();
                void act.run().catch(() => {});
              }}
            >
              {open === "grant" && (
                <Field label={t("gradeSubs.grantWeeks")} hint={t("gradeSubs.grantHint")}>
                  <input
                    className="input w-24"
                    type="number"
                    min={1}
                    max={16}
                    required
                    value={weeks}
                    onChange={(e) => setWeeks(Number(e.target.value))}
                  />
                </Field>
              )}
              {open === "move" && (
                <div className="grid gap-3 sm:grid-cols-2">
                  {orders.length > 1 && (
                    <Field label={t("gradeSubs.history")}>
                      <select
                        className="input"
                        value={itemId || orders.at(-1)!.itemId}
                        onChange={(e) => setItemId(e.target.value)}
                      >
                        {orders.map((o) => (
                          <option key={o.itemId} value={o.itemId}>
                            {t("gradeSubs.entry.order", {
                              id: o.orderId,
                              period: periodName(o.period),
                              date: day(o.at),
                              n: o.weeks,
                            })}
                          </option>
                        ))}
                      </select>
                    </Field>
                  )}
                  <Field label={t("gradeSubs.moveTo")}>
                    <select className="input" value={to} onChange={(e) => setTo(e.target.value)}>
                      {others.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.title}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
              )}
              <Field label={t("gradeSubs.reason")} hint={t("gradeSubs.reasonHint")}>
                <input
                  className="input"
                  required
                  maxLength={200}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </Field>
              <ErrorBox error={act.error} />
              <div className="flex gap-2">
                <button className="btn-primary text-sm" disabled={act.busy}>
                  {open === "grant"
                    ? t("gradeSubs.grantDo")
                    : open === "move"
                      ? t("gradeSubs.moveDo")
                      : t("gradeSubs.revoke")}
                </button>
                <button type="button" className="btn-ghost text-sm" onClick={() => setOpen(null)}>
                  {t("gradeSubs.close")}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </li>
  );
}

const newBroadcastId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/** Сообщение подписчикам выбранного класса: каждому один раз, «продолжить» без повторов. */
function Broadcast({ data, classId, t }: { data: Data; classId: string; t: AdminT }) {
  const [audience, setAudience] = useState<"active" | "ended" | "all">("active");
  const [text, setText] = useState("");
  const [id, setId] = useState(newBroadcastId);
  const [result, setResult] = useState<Awaited<ReturnType<typeof gradeBroadcastFn>> | null>(null);
  useEffect(() => {
    setResult(null);
    setId(newBroadcastId());
  }, [classId, audience]);
  const send = useAction(async () => {
    const r = await gradeBroadcastFn({ data: { id, classId, audience, text } });
    setResult(r);
  });
  if (!data.setup.tokenOk) return null;
  return (
    <Card title={t("gradeSubs.bc.title")}>
      <form
        className="space-y-3 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          void send.run().catch(() => {});
        }}
      >
        <p className="text-xs text-muted">{t("gradeSubs.bc.hint")}</p>
        <Field label={t("gradeSubs.bc.audience")}>
          <select
            className="input sm:w-72"
            value={audience}
            onChange={(e) => setAudience(e.target.value as typeof audience)}
          >
            <option value="active">{t("gradeSubs.bc.active")}</option>
            <option value="ended">{t("gradeSubs.bc.ended")}</option>
            <option value="all">{t("gradeSubs.bc.all")}</option>
          </select>
        </Field>
        <Field label={t("gradeSubs.bc.text")}>
          <textarea
            className="input min-h-24"
            required
            maxLength={2000}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              // Новый текст — новое сообщение: прежняя отметка «уже получил» к нему не относится.
              if (result) {
                setResult(null);
                setId(newBroadcastId());
              }
            }}
          />
        </Field>
        <ErrorBox error={send.error} />
        {result && (
          <p className="text-sm" role="status">
            {t("gradeSubs.bc.result", result)}
            {result.left > 0 && <> {t("gradeSubs.bc.left", { n: result.left })}</>}
          </p>
        )}
        <button
          className="btn-primary"
          disabled={send.busy || (result != null && result.left === 0)}
        >
          {result && result.left > 0 ? t("gradeSubs.bc.continue") : t("gradeSubs.bc.send")}
        </button>
      </form>
    </Card>
  );
}
