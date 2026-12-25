import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { appsT, type AppsKey } from "@/app/builder-apps/i18n";
import { seatsLayoutFn } from "@/app/builder-apps/seats.functions";

/**
 * Схема мест «Своего бота»: приложение внутри чата, открывается кнопкой под полем ввода. Гость
 * отмечает места, «Готово» отдаёт выбор боту (Telegram.WebApp.sendData), а занимает места уже
 * бот: последнее место достанется одному, даже если двое нажали одновременно.
 */
const id = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);
export const Route = createFileRoute("/app/$bot/seats")({
  validateSearch: z.object({
    table: id.catch("seats"),
    label: id.catch("seat"),
    price: id.optional().catch(undefined),
    group: id.optional().catch(undefined),
    ns: z.string().min(1).max(60).catch("all"),
    max: z.coerce.number().int().min(1).max(20).catch(4),
    general: z.literal("1").optional().catch(undefined),
    lang: z.string().max(5).optional().catch(undefined),
  }),
  head: () => ({
    meta: [{ title: "Seats" }, { name: "robots", content: "noindex" }],
    scripts: [{ src: "https://telegram.org/js/telegram-web-app.js" }],
  }),
  component: SeatsPage,
});

type WebApp = {
  initData: string;
  ready(): void;
  expand(): void;
  sendData(data: string): void;
};
const webApp = () => (globalThis as { Telegram?: { WebApp?: WebApp } }).Telegram?.WebApp ?? null;

type Seat = { label: string; group: string; price: number | null };
const money = (n: number) => `${n.toLocaleString("ru-RU").replace(/\u00a0/g, " ")} ₸`;

function SeatsPage() {
  const { bot } = Route.useParams();
  const q = Route.useSearch();
  const t = appsT(q.lang);
  const [seats, setSeats] = useState<Seat[] | null>(null);
  const [taken, setTaken] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<string[]>([]);
  const [count, setCount] = useState(1);
  const [problem, setProblem] = useState<AppsKey | null>(null);

  useEffect(() => {
    const app = webApp();
    if (!app?.initData) return void setProblem("outside");
    app.ready();
    app.expand();
    void seatsLayoutFn({
      data: {
        bot,
        initData: app.initData,
        table: q.table,
        label: q.label,
        ns: q.ns,
        ...(q.price ? { price: q.price } : {}),
        ...(q.group ? { group: q.group } : {}),
      },
    })
      .then((r) => {
        if (!r.ok) return setProblem(r.reason === "busy" ? "busy" : "off");
        setSeats(r.seats);
        setTaken(new Set(r.taken));
        setPicked(r.mine);
      })
      .catch(() => setProblem("failed"));
    // Схема грузится один раз при открытии; занятость перепроверит бот при выборе.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bot]);

  const groups = useMemo(() => {
    const out = new Map<string, Seat[]>();
    for (const s of seats ?? []) out.set(s.group, [...(out.get(s.group) ?? []), s]);
    return [...out];
  }, [seats]);
  const free = (seats ?? []).filter((s) => !taken.has(s.label));
  const total = (
    q.general ? free.slice(0, count) : (seats ?? []).filter((s) => picked.includes(s.label))
  ).reduce((sum, s) => sum + (s.price ?? 0), 0);

  const toggle = (label: string) =>
    setPicked((p) =>
      p.includes(label) ? p.filter((x) => x !== label) : p.length < q.max ? [...p, label] : p,
    );
  const done = () => webApp()?.sendData(JSON.stringify(q.general ? { count } : { seats: picked }));

  if (problem)
    return <main className="mx-auto max-w-md p-6 text-center text-sm">{t(problem)}</main>;
  if (!seats) return <main className="p-6" aria-busy="true" />;
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col gap-4 p-4">
      <h1 className="text-lg font-semibold">{t("title")}</h1>
      {q.general ? (
        free.length ? (
          <div className="flex items-center justify-between gap-3">
            <span>{t("count")}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="btn-secondary h-10 w-10"
                onClick={() => setCount((c) => Math.max(1, c - 1))}
              >
                −
              </button>
              <span className="w-8 text-center text-lg font-semibold">{count}</span>
              <button
                type="button"
                className="btn-secondary h-10 w-10"
                onClick={() => setCount((c) => Math.min(q.max, free.length, c + 1))}
              >
                +
              </button>
            </div>
          </div>
        ) : (
          <p className="text-sm">{t("empty")}</p>
        )
      ) : (
        <div className="space-y-3">
          {groups.map(([group, list]) => (
            <div key={group} className="flex items-center gap-2">
              {group && <span className="w-8 shrink-0 text-xs text-muted">{group}</span>}
              <div className="flex flex-wrap gap-1.5">
                {list.map((s) => {
                  const off = taken.has(s.label);
                  const on = picked.includes(s.label);
                  return (
                    <button
                      key={s.label}
                      type="button"
                      disabled={off}
                      aria-pressed={on}
                      title={off ? t("taken") : s.price !== null ? money(s.price) : t("free")}
                      onClick={() => toggle(s.label)}
                      className={`h-10 min-w-10 rounded-md px-2 text-xs font-medium ${
                        off
                          ? "bg-surface-2 text-muted line-through"
                          : on
                            ? "bg-accent text-white"
                            : "border border-line"
                      }`}
                    >
                      {s.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="mt-auto space-y-2">
        {!q.general && (
          <p className="text-sm text-muted">{t("chosen", { n: picked.length, max: q.max })}</p>
        )}
        {total > 0 && <p className="font-semibold">{t("total", { sum: money(total) })}</p>}
        <button
          type="button"
          className="btn-primary h-12 w-full text-base"
          disabled={q.general ? !free.length : !picked.length}
          onClick={done}
        >
          {t("done")}
        </button>
      </div>
    </main>
  );
}
