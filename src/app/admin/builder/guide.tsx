import { useEffect, useMemo, useRef, useState } from "react";
import {
  dropEmptyRows,
  guideItems,
  itemReady,
  itemText,
  setItemText,
  type GuideItem,
} from "@/core/builder/build/goals";
import { addRow, removeRow, setCell } from "@/core/builder/build/screen";
import type { BotSpec, Lang } from "@/core/builder/spec";
import type { AdminKey } from "@/app/i18n/admin";
import { Card } from "@/app/ui";
import { CellInput } from "./cell-input";
import { LangTabs, SomeSettings } from "./fields";
import { pickText, stepTitle, tableTitle } from "./labels";
import { LaunchGo } from "./launch";
import { Phone } from "./phone";
import { SaveBar } from "./save-bar";
import type { BuilderView, DraftView, Screen } from "./shared";
import type { useDraft } from "./use-draft";

const BLANK = /‹[^›]*›/;
const plain = (v: string) => v.replace(/[‹›]/g, "");
type Change = (next: BotSpec | null, problem?: string) => void;

/** Вопрос владельцу: известный — своими словами, прочее — по названию шага или таблицы. */
function heading(s: Screen, spec: BotSpec, item: GuideItem): { title: string; hint: string } {
  if (item.about !== "other")
    return {
      title: s.t(`builder.guide.${item.about}` as AdminKey),
      hint: s.t(`builder.guide.${item.about}Hint` as AdminKey),
    };
  return item.kind === "table"
    ? {
        title:
          item.table === "list"
            ? s.t("builder.guide.paid")
            : tableTitle(s.t, item.table, spec.tables[item.table]!.label, s.locale),
        hint: s.t("builder.guide.tableHint"),
      }
    : {
        title: stepTitle(s.t, spec, item.step, s.locale),
        hint: s.t("builder.guide.otherHint"),
      };
}

function TextItem({
  s,
  spec,
  item,
  title,
  lang,
  setLang,
  onChange,
}: {
  s: Screen;
  spec: BotSpec;
  item: Extract<GuideItem, { kind: "text" }>;
  title: string;
  lang: Lang;
  setLang: (l: Lang) => void;
  onChange: Change;
}) {
  const now = itemText(spec, item, lang);
  // Стёртый текст схеме не отдаём: бот без слов не сохранится. Возвращаем то, что было вначале.
  const first = useRef<Partial<Record<Lang, string>>>({});
  first.current[lang] ??= now;
  const [cleared, setCleared] = useState(false);
  const main = spec.bot.defaultLanguage;
  const copied = lang !== main && now === itemText(spec, item, main) && !BLANK.test(now);
  return (
    <div className="space-y-2">
      <LangTabs
        spec={spec}
        lang={lang}
        setLang={(l) => {
          setCleared(false);
          setLang(l);
        }}
      />
      <textarea
        className="input min-h-24"
        aria-label={title}
        maxLength={1000}
        value={cleared || BLANK.test(now) ? "" : now}
        placeholder={plain(first.current[lang]!)}
        onChange={(e) => {
          const v = e.target.value;
          setCleared(!v.trim());
          onChange(setItemText(spec, item, lang, v.trim() ? v : first.current[lang]!));
        }}
      />
      {copied ? <p className="text-xs text-muted">{s.t("builder.guide.sameText")}</p> : null}
    </div>
  );
}

/** Ответ длиннее строки: поле в несколько строк, пишется в таблицу, когда из него вышли. */
function LongCell({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  value: string;
  placeholder: string;
  onChange: (v: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    setDraft(value);
  }, [value]);
  return (
    <textarea
      className="input min-h-16"
      aria-label={label}
      maxLength={1000}
      placeholder={placeholder}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== value) onChange(draft);
      }}
    />
  );
}

/** Это спрашивать сразу незачем: заполнят потом во вкладке «Данные». */
const LATER = new Set(["photo", "description"]);

function TableItem({
  s,
  spec,
  table,
  onChange,
}: {
  s: Screen;
  spec: BotSpec;
  table: string;
  onChange: Change;
}) {
  const t = spec.tables[table]!;
  const rows = t.rows ?? [];
  const fields = Object.entries(t.fields).filter(([k, f]) => !LATER.has(k) && f.type !== "calc");
  return (
    <div className="space-y-3">
      {rows.map((r, i) => (
        <div
          key={i}
          role="group"
          aria-label={s.t("builder.guide.row", { n: i + 1 })}
          className="space-y-2 border-b border-line pb-3"
        >
          <div className="grid gap-2 sm:grid-cols-2">
            {fields.map(([k, f], n) => {
              const label = pickText(f.label, s.locale, spec.bot.defaultLanguage) || k;
              const raw = r[k] === null || r[k] === undefined ? "" : String(r[k]);
              const blank = BLANK.test(raw);
              const cell = {
                label,
                value: blank ? "" : raw,
                placeholder: blank ? plain(raw) : "",
                onChange: (v: string) => {
                  const next = setCell(spec, table, i, k, v);
                  onChange(next, next ? undefined : s.t("builder.badCell", { field: label }));
                },
              };
              return (
                <div key={k} className={n === 0 || k === "answer" ? "sm:col-span-2" : ""}>
                  <span className="label">{label}</span>
                  {k === "answer" ? (
                    <LongCell {...cell} />
                  ) : (
                    <CellInput s={s} column={{ key: k, ...f }} {...cell} />
                  )}
                </div>
              );
            })}
          </div>
          {rows.length > 1 && (
            <button
              type="button"
              className="btn-ghost text-xs"
              onClick={() => onChange(removeRow(spec, table, i))}
            >
              {s.t("builder.removeRow")}
            </button>
          )}
        </div>
      ))}
      <button type="button" className="btn-secondary" onClick={() => onChange(addRow(spec, table))}>
        {s.t("builder.guide.more")}
      </button>
    </div>
  );
}

/**
 * Первая сборка по одному вопросу: слева вопрос, рядом бот, который уже отвечает по-новому.
 * В конце — подключить Telegram и запустить. Вся схема открывается одной кнопкой.
 */
export function Guide({
  s,
  view,
  draft,
  d,
  problem,
  onChange,
  at,
  setAt,
  onLeave,
  onLaunched,
}: {
  s: Screen;
  view: BuilderView;
  draft: DraftView;
  d: ReturnType<typeof useDraft>;
  problem: string | null;
  onChange: Change;
  at: number;
  setAt: (n: number) => void;
  onLeave: (to: "scheme" | "launch") => void;
  onLaunched: () => void;
}) {
  const spec = d.local;
  // Список вопросов не должен таять под руками: пересчитываем, только когда схему сменили целиком.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const items = useMemo(() => guideItems(spec), [d.epoch]);
  const main = spec.bot.defaultLanguage;
  const [picked, setPicked] = useState<Lang>(main);
  const lang = spec.bot.languages.includes(picked) ? picked : main;
  const top = useRef<HTMLHeadingElement>(null);
  const n = Math.min(Math.max(at, 0), items.length);
  const item = items[n];
  const left = items.flatMap((x, i) => (itemReady(spec, x) ? [] : [{ item: x, i }]));
  const go = (to: number) => {
    if (item?.kind === "table") {
      const tidy = dropEmptyRows(spec, item.table);
      if (tidy !== spec) onChange(tidy);
    }
    setPicked(main);
    setAt(to);
    requestAnimationFrame(() => top.current?.focus());
  };
  const ready = item ? itemReady(spec, item) : false;
  const words = item ? heading(s, spec, item) : null;
  const trouble = Boolean(problem || d.lost) || d.state === "invalid" || d.state === "offline";
  return (
    <div className="space-y-4">
      {trouble && (
        <SaveBar
          s={s}
          spec={spec}
          d={d}
          undo={d.undo}
          busy={false}
          problem={problem}
          onStep={() => onLeave("scheme")}
        />
      )}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0">
          <Card>
            <p className="text-sm text-muted">
              {item
                ? s.t("builder.guide.count", { n: n + 1, of: items.length })
                : s.t("builder.guide.last")}
            </p>
            <div className="mt-2 h-1 overflow-hidden rounded bg-surface-2" aria-hidden>
              <div
                className="h-full bg-accent transition-[width] motion-reduce:transition-none"
                style={{ width: `${Math.round((n / items.length) * 100)}%` }}
              />
            </div>
            <h2 ref={top} tabIndex={-1} className="mt-4 text-xl font-semibold outline-none">
              {words
                ? words.title
                : left.length
                  ? s.t("builder.guide.almost")
                  : s.t("builder.guide.built")}
            </h2>
            {item && words ? (
              <>
                <p className="mb-4 mt-1 text-sm text-muted">{words.hint}</p>
                {item.kind === "text" ? (
                  <TextItem
                    key={n}
                    s={s}
                    spec={spec}
                    item={item}
                    title={words.title}
                    lang={lang}
                    setLang={setPicked}
                    onChange={onChange}
                  />
                ) : item.kind === "table" ? (
                  <TableItem key={n} s={s} spec={spec} table={item.table} onChange={onChange} />
                ) : (
                  <SomeSettings
                    s={s}
                    spec={spec}
                    id={item.step}
                    lang={lang}
                    onChange={onChange}
                    keys={["workDays", "open", "close"]}
                  />
                )}
              </>
            ) : (
              <div className="mt-1 space-y-4">
                {left.length ? (
                  <>
                    <p className="text-sm text-muted">{s.t("builder.guide.leftHint")}</p>
                    <ul className="space-y-1">
                      {left.map((x) => (
                        <li key={x.i}>
                          <button
                            type="button"
                            className="text-left text-sm underline"
                            onClick={() => go(x.i)}
                          >
                            {heading(s, spec, x.item).title}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <>
                    <p className="text-sm text-muted">{s.t("builder.guide.builtHint")}</p>
                    {draft.checks.some((c) => !c.ok) && !d.dirty ? (
                      <p className="text-sm">
                        {s.t("builder.guide.failed")}{" "}
                        <button
                          type="button"
                          className="underline"
                          onClick={() => onLeave("launch")}
                        >
                          {s.t("builder.guide.seeWhy")}
                        </button>
                      </p>
                    ) : null}
                    <LaunchGo
                      s={s}
                      view={view}
                      draft={draft}
                      dirty={d.dirty}
                      onDone={(r) => {
                        if (r.ok) onLaunched();
                      }}
                    />
                  </>
                )}
              </div>
            )}
            <div className="mt-6 flex flex-wrap items-center gap-2">
              {n > 0 && (
                <button type="button" className="btn-ghost" onClick={() => go(n - 1)}>
                  {s.t("builder.guide.back")}
                </button>
              )}
              {item && (
                <button
                  type="button"
                  className={ready ? "btn-primary" : "btn-secondary"}
                  onClick={() => go(n + 1)}
                >
                  {s.t(ready ? "builder.guide.next" : "builder.guide.later")}
                </button>
              )}
              {!trouble && (
                <span role="status" className="ml-auto text-xs text-muted">
                  {s.t(`builder.save.${d.state}` as AdminKey)}
                </span>
              )}
            </div>
          </Card>
          <p className="mt-4 text-sm text-muted">
            {s.t("builder.guide.schemeHint")}{" "}
            <button type="button" className="underline" onClick={() => onLeave("scheme")}>
              {s.t("builder.guide.scheme")}
            </button>
          </p>
        </div>
        <div className="w-full max-w-md lg:sticky lg:top-4 lg:self-start">
          <h3 className="mb-1 text-sm font-semibold">{s.t("builder.guide.phone")}</h3>
          <Phone s={s} spec={spec} play={item?.step ?? spec.start} />
        </div>
      </div>
    </div>
  );
}
