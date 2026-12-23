import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { storyProductsFn, upsertStoryTagFn } from "./consultant.functions";
import { ErrorBox, useAction } from "@/app/ui";
import type { AdminT } from "@/app/i18n/admin";
import type { consultantOverviewFn } from "./workspace.functions";

type Story = Awaited<ReturnType<typeof consultantOverviewFn>>["unknownStories"][number];
type Found = Awaited<ReturnType<typeof storyProductsFn>>["items"][number];

/**
 * Публикации, товаров на которых бот не знает: видео модель не смотрит, и без
 * отметки она переспрашивает каждого. Отметить товар можно здесь же.
 */
export function UnknownStories({
  stories,
  t,
  loc,
  canEdit,
}: {
  stories: Story[];
  t: AdminT;
  loc: string;
  canEdit: boolean;
}) {
  const [open, setOpen] = useState<string | null>(null);
  if (stories.length === 0) return null;
  return (
    <section className="card" data-testid="ws-unknown-stories">
      <header className="border-b border-line px-4 py-3">
        <h2 className="text-sm font-semibold">{t("ws.stories.title")}</h2>
        <p className="mt-0.5 text-sm text-muted">{t("ws.stories.intro")}</p>
      </header>
      <ul className="divide-y divide-line">
        {stories.map((s) => (
          <li key={s.id} className="px-4 py-4 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium">{t("ws.stories.people", { n: s.people })}</p>
                <p className="mt-0.5 max-w-prose break-words">
                  {t("ws.stories.last", { text: s.text })}
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  {new Date(s.at).toLocaleString(loc, { dateStyle: "medium", timeStyle: "short" })}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {s.url && /^https:\/\//.test(s.url) && (
                  <a className="btn-ghost" href={s.url} target="_blank" rel="noreferrer">
                    {t("ws.stories.view")}
                  </a>
                )}
                {canEdit && open !== s.id && (
                  <button className="btn-secondary" onClick={() => setOpen(s.id)}>
                    {t("ws.stories.tag")}
                  </button>
                )}
              </div>
            </div>
            {open === s.id && <Tagger story={s.id} t={t} onClose={() => setOpen(null)} />}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Поиск по прайсу и отметка: одна публикация, до десяти товаров. */
function Tagger({ story, t, onClose }: { story: string; t: AdminT; onClose: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [picked, setPicked] = useState<Found[]>([]);
  const latest = useRef(0);
  const search = useAction(async (q: string) => {
    const n = ++latest.current;
    const r = await storyProductsFn({ data: { q } });
    if (n === latest.current) setFound(r.items);
  });
  const run = useRef(search.run);
  run.current = search.run;
  useEffect(() => {
    const timer = setTimeout(() => void run.current(query.trim()).catch(() => {}), 250);
    return () => clearTimeout(timer);
  }, [query]);
  const save = useAction(async () => {
    await upsertStoryTagFn({ data: { story, products: picked, notes: null } });
    onClose();
    await router.invalidate();
  });
  const has = (id: string) => picked.some((p) => p.id === id);
  const money = (n: number | null) => (n != null ? `${n.toLocaleString("ru-RU")} ₸` : "");
  return (
    <div className="mt-3 max-w-xl space-y-2">
      <input
        className="input"
        type="search"
        autoFocus
        aria-label={t("ws.stories.search")}
        placeholder={t("ws.stories.search")}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {found && (
        <ul className="max-h-60 divide-y divide-line overflow-auto rounded-md border border-line">
          {found.length === 0 && <li className="p-3 text-muted">{t("picker.nothing")}</li>}
          {found.map((p) => (
            <li key={p.id}>
              <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-surface-2">
                <input
                  type="checkbox"
                  checked={has(p.id)}
                  disabled={!has(p.id) && picked.length >= 10}
                  onChange={() =>
                    setPicked((cur) =>
                      cur.some((x) => x.id === p.id)
                        ? cur.filter((x) => x.id !== p.id)
                        : [...cur, p],
                    )
                  }
                />
                <span className="min-w-0 flex-1">{p.name}</span>
                <span className="shrink-0 text-muted tabular-nums">{money(p.price)}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {picked.length > 0 && (
        <p className="text-muted">
          {t("ws.stories.picked", { list: picked.map((p) => p.name).join("; ") })}
        </p>
      )}
      <div className="flex gap-2">
        <button
          className="btn-primary"
          disabled={save.busy || picked.length === 0}
          onClick={() => void save.run().catch(() => {})}
        >
          {t("ws.stories.save")}
        </button>
        <button className="btn-ghost" onClick={onClose}>
          {t("common.cancel")}
        </button>
      </div>
      <ErrorBox error={save.error ?? search.error} />
    </div>
  );
}
