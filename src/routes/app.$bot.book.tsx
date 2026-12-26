import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { bookLayoutFn } from "@/app/builder-apps/book.functions";
import { appsT, type AppsKey } from "@/app/builder-apps/i18n";

/**
 * Календарь записи «Своего бота»: приложение внутри чата. Гость видит месяц со свободными днями,
 * выбирает день и время, «Записаться» отдаёт выбор боту (Telegram.WebApp.sendData). Записывает
 * уже бот: если время успели занять, он скажет и откроет календарь снова.
 */
export const Route = createFileRoute("/app/$bot/book")({
  validateSearch: z.object({ lang: z.string().max(5).optional().catch(undefined) }),
  head: () => ({
    meta: [{ title: "Booking" }, { name: "robots", content: "noindex" }],
    scripts: [{ src: "https://telegram.org/js/telegram-web-app.js" }],
  }),
  component: BookPage,
});

type WebApp = { initData: string; ready(): void; expand(): void; sendData(data: string): void };
const webApp = () => (globalThis as { Telegram?: { WebApp?: WebApp } }).Telegram?.WebApp ?? null;

type Day = { date: string; times: string[] };
const dm = (date: string) => `${date.slice(8, 10)}.${date.slice(5, 7)}`;
/** День недели ISO (1 = пн) для даты YYYY-MM-DD. */
const isoWeekday = (date: string) => ((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;

function BookPage() {
  const { bot } = Route.useParams();
  const { lang } = Route.useSearch();
  const t = appsT(lang);
  const [days, setDays] = useState<Day[] | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [problem, setProblem] = useState<AppsKey | null>(null);

  useEffect(() => {
    const app = webApp();
    if (!app?.initData) return void setProblem("outside");
    app.ready();
    app.expand();
    void bookLayoutFn({ data: { bot, initData: app.initData } })
      .then((r) => {
        if (!r.ok) return setProblem(r.reason === "busy" ? "busy" : "off");
        if (!r.days.length) return setProblem("bookEmpty");
        setDays(r.days);
        setDay(r.days[0]!.date);
      })
      .catch(() => setProblem("failed"));
  }, [bot]);

  // Сетка по неделям от понедельника первой свободной даты до последней.
  const weeks = useMemo(() => {
    if (!days?.length) return [];
    const free = new Map(days.map((d) => [d.date, d]));
    const first = days[0]!.date;
    const last = days.at(-1)!.date;
    const start = Date.parse(`${first}T12:00:00Z`) - (isoWeekday(first) - 1) * 86_400_000;
    const out: string[][] = [];
    for (let at = start; ; at += 7 * 86_400_000) {
      const week = Array.from({ length: 7 }, (_, i) =>
        new Date(at + i * 86_400_000).toISOString().slice(0, 10),
      );
      out.push(week);
      if (week[6]! >= last) break;
    }
    return out.map((w) => w.map((date) => ({ date, free: free.has(date) })));
  }, [days]);

  if (problem)
    return <main className="mx-auto max-w-md p-6 text-center text-sm">{t(problem)}</main>;
  if (!days) return <main className="p-6" aria-busy="true" />;
  const times = days.find((d) => d.date === day)?.times ?? [];
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-4 p-4">
      <h1 className="text-lg font-semibold">{t("bookTitle")}</h1>
      <section className="space-y-1">
        <div className="text-sm text-muted">{t("bookDay")}</div>
        <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-muted">
          {t("weekdays")
            .split(",")
            .map((w) => (
              <span key={w}>{w}</span>
            ))}
        </div>
        {weeks.map((w) => (
          <div key={w[0]!.date} className="grid grid-cols-7 gap-1">
            {w.map((d) => (
              <button
                key={d.date}
                type="button"
                disabled={!d.free}
                aria-pressed={d.date === day}
                onClick={() => {
                  setDay(d.date);
                  setTime(null);
                }}
                className={`h-10 rounded-md text-xs ${
                  !d.free
                    ? "text-muted opacity-40"
                    : d.date === day
                      ? "bg-accent font-semibold text-white"
                      : "border border-line"
                }`}
              >
                {dm(d.date)}
              </button>
            ))}
          </div>
        ))}
      </section>
      <section className="space-y-1">
        <div className="text-sm text-muted">{t("bookTime")}</div>
        <div className="grid grid-cols-4 gap-1.5">
          {times.map((tm) => (
            <button
              key={tm}
              type="button"
              aria-pressed={tm === time}
              onClick={() => setTime(tm)}
              className={`h-10 rounded-md text-sm ${
                tm === time ? "bg-accent font-semibold text-white" : "border border-line"
              }`}
            >
              {tm}
            </button>
          ))}
        </div>
      </section>
      <button
        type="button"
        className="btn-primary mt-auto h-12 w-full text-base"
        disabled={!day || !time}
        onClick={() => webApp()?.sendData(JSON.stringify({ date: day, time }))}
      >
        {day && time ? t("bookDone", { day: dm(day), time }) : t("bookTime")}
      </button>
    </main>
  );
}
