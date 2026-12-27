import { useCallback, useDeferredValue, useEffect, useState } from "react";
import { builderTablesFn, cancelBookingFn, confirmTransferFn } from "@/app/admin/builder.functions";
import {
  addBotRowFn,
  builderRowsFn,
  drawBotRowFn,
  dropBotRowFn,
  importBotRowsFn,
  saveBotRowFn,
  saveBotViewsFn,
  setStaffOwnFn,
} from "@/app/admin/builder-rows.functions";
import type { BuilderView as SavedView } from "@/core/tenant/types";
import { Badge, Card, Empty, ErrorBox, useAction } from "@/app/ui";
import { CellInput, CellView, toneOf } from "./cell-input";
import { cellText, columnTitle, pickText, tableTitle } from "./labels";
import { RefundForm, type Refundable } from "./refund";
import type { Screen } from "./shared";
import { formKey, SheetImport } from "./sheet-import";
import { exportUrl } from "./view";

type Loaded = Awaited<ReturnType<typeof builderTablesFn>>;
type Table = Loaded["tables"][number];
type Column = Table["columns"][number];
type Page = Awaited<ReturnType<typeof builderRowsFn>>;
type BotRow = Page["rows"][number];
type Look = Omit<SavedView, "title">;

const PLAIN: Look = { board: false };
const VIEWS_MAX = 12;
/** Победителей за один розыгрыш: столько номеров принимает сервер. */
const DRAW_MAX = 200;
const statusOf = (t: Table) => t.columns.find((c) => c.type === "status" && c.options);

/** Что записал работающий бот: заявки, записи, гости, оплаты. Здесь же их ведут дальше. */
export function BotTables({ s, onClient }: { s: Screen; onClient?: (chat: string) => void }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const load = useAction(async () => {
    const r = await builderTablesFn();
    setData(r);
    setOpen((o) => o ?? (r.tables.find((t) => t.count > 0) ?? r.tables[0])?.key ?? null);
  });
  const staff = useAction(async (on: boolean) => {
    await setStaffOwnFn({ data: { on } });
    setData((d) => (d ? { ...d, staffOwn: on } : d));
  });
  useEffect(() => {
    void load.run().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const tables = data?.tables;
  const current = tables?.find((x) => x.key === open);
  return (
    <Card title={s.t("builder.botTables")}>
      <p className="mb-3 text-sm text-muted">{s.t("builder.botTablesHint")}</p>
      <ErrorBox error={load.error ?? staff.error} />
      {tables && !tables.length && <Empty>{s.t("builder.notLiveTables")}</Empty>}
      {tables?.length ? (
        <div className="mb-3 flex flex-wrap gap-1">
          {tables.map((x) => (
            <button
              key={x.key}
              type="button"
              aria-pressed={x.key === open}
              onClick={() => setOpen(x.key)}
              className={`rounded-full border px-3 py-1 text-xs ${x.key === open ? "border-accent bg-accent/10" : "border-line"}`}
            >
              {tableTitle(s.t, x.key, x.label, s.locale)}, {x.count}
            </button>
          ))}
        </div>
      ) : null}
      {current ? (
        <TableRows
          key={current.key}
          s={s}
          table={current}
          views={data?.views[current.key] ?? []}
          onViews={(views) =>
            setData((d) => (d ? { ...d, views: { ...d.views, [current.key]: views } } : d))
          }
          onChanged={() => void load.run().catch(() => {})}
          onClient={onClient}
          canRefund={data?.canManage === true}
        />
      ) : null}
      {data?.canManage ? (
        <label className="mt-4 flex items-start gap-2 border-t border-line pt-3 text-sm">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={data.staffOwn}
            disabled={staff.busy}
            onChange={(e) => void staff.run(e.target.checked).catch(() => {})}
          />
          <span>
            {s.t("builder.staffOwn")}
            <span className="block text-xs text-muted">{s.t("builder.staffOwnHint")}</span>
          </span>
        </label>
      ) : null}
    </Card>
  );
}

function TableRows({
  s,
  table,
  views,
  onViews,
  onChanged,
  onClient,
  canRefund,
}: {
  s: Screen;
  table: Table;
  views: SavedView[];
  onViews: (v: SavedView[]) => void;
  onChanged: () => void;
  onClient: ((chat: string) => void) | undefined;
  canRefund: boolean;
}) {
  const [look, setLook] = useState<Look>(PLAIN);
  const [turn, setTurn] = useState(0);
  const [form, setForm] = useState<BotRow | "new" | "sheet" | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [refund, setRefund] = useState<Refundable | null>(null);
  const [draw, setDraw] = useState(false);
  const status = statusOf(table);
  const choices = table.columns.filter((c) => c.options);
  const refresh = () => {
    setTurn((n) => n + 1);
    onChanged();
  };
  const open = (what: BotRow | "new" | "sheet") => {
    setNote(null);
    setForm(what);
  };
  const done = (text: string | null) => {
    setForm(null);
    setRefund(null);
    setNote(text);
    refresh();
  };
  const word = useDeferredValue(look.q ?? "");
  const filter = {
    ...(word.trim() ? { q: word.trim() } : {}),
    ...(look.where && Object.keys(look.where).length ? { where: look.where } : {}),
  };
  const setWhere = (key: string, value: string | undefined) => {
    const { [key]: _, ...rest } = look.where ?? {};
    setLook({ ...look, where: value === undefined ? rest : { ...rest, [key]: value } });
  };
  const props = {
    s,
    table,
    turn,
    onOpen: open,
    onNote: done,
    onClient,
    onRefund: canRefund ? setRefund : undefined,
  };
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input
          type="search"
          className="input w-full sm:w-56"
          aria-label={s.t("builder.findRow")}
          placeholder={s.t("builder.findRow")}
          value={look.q ?? ""}
          onChange={(e) => setLook({ ...look, q: e.target.value })}
        />
        {choices.map((c) =>
          look.board && c === status ? null : (
            <select
              key={c.key}
              className="input w-auto"
              aria-label={s.t("builder.filterBy", {
                field: columnTitle(s.t, c.key, c.label, s.locale),
              })}
              value={look.where?.[c.key] ?? "*"}
              onChange={(e) => setWhere(c.key, e.target.value === "*" ? undefined : e.target.value)}
            >
              <option value="*">
                {s.t("builder.anyOf", { field: columnTitle(s.t, c.key, c.label, s.locale) })}
              </option>
              {c.options!.map((o) => (
                <option key={o.value} value={o.value}>
                  {pickText(o.text, s.locale)}
                </option>
              ))}
              <option value="">{s.t("builder.notChosen")}</option>
            </select>
          ),
        )}
        {status ? (
          <button
            type="button"
            className="btn-secondary text-xs"
            aria-pressed={look.board}
            onClick={() => setLook({ ...look, board: !look.board })}
          >
            {s.t(look.board ? "builder.asTable" : "builder.asBoard")}
          </button>
        ) : null}
      </div>
      <Views s={s} table={table} views={views} look={look} onLook={setLook} onViews={onViews} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {table.own ? (
          <>
            <button type="button" className="btn-primary text-xs" onClick={() => open("new")}>
              {s.t("builder.addBotRow")}
            </button>
            <button type="button" className="btn-secondary text-xs" onClick={() => open("sheet")}>
              {s.t("builder.sheet.open")}
            </button>
          </>
        ) : null}
        <a className="btn-secondary text-xs" href={exportUrl(table.key, filter)} download>
          {s.t("builder.download")}
        </a>
        {table.people && table.count > 1 ? (
          <button
            type="button"
            className="btn-secondary text-xs"
            aria-expanded={draw}
            onClick={() => setDraw(!draw)}
          >
            {s.t("builder.draw.open")}
          </button>
        ) : null}
      </div>
      {note ? (
        <p role="status" className="mb-2 text-sm">
          {note}
        </p>
      ) : null}
      {draw ? (
        <Draw
          key={JSON.stringify(filter)}
          s={s}
          table={table}
          filter={filter}
          onClient={onClient}
          onClose={() => setDraw(false)}
        />
      ) : null}
      {form === "sheet" ? (
        <SheetImport
          s={s}
          fields={table.columns.filter((c) => c.edit)}
          onClose={() => setForm(null)}
          onApply={async (_, csv, key) => {
            const r = await importBotRowsFn({ data: { table: table.key, key, csv } });
            setNote(s.t("builder.sheet.done", { n: r.added, bad: r.skipped }));
            refresh();
          }}
        />
      ) : null}
      {refund ? (
        <RefundForm
          key={refund.id}
          s={s}
          row={refund}
          onDone={done}
          onClose={() => setRefund(null)}
        />
      ) : null}
      {form && form !== "sheet" ? (
        <RowForm
          key={form === "new" ? "new" : form.id}
          s={s}
          table={table}
          row={form === "new" ? null : form}
          onDone={done}
          onClose={() => setForm(null)}
          onClient={onClient}
        />
      ) : null}
      {look.board && status ? (
        <Board {...props} filter={filter} status={status} />
      ) : (
        <List
          {...props}
          filter={filter}
          sort={look.sort}
          onSort={(sort) => setLook({ ...look, sort })}
        />
      )}
    </>
  );
}

/** Розыгрыш среди строк на экране: у каждого клиента один шанс, выбранный второй раз не выпадет. */
function Draw({
  s,
  table,
  filter,
  onClient,
  onClose,
}: {
  s: Screen;
  table: Table;
  filter: Shared["filter"];
  onClient: ((chat: string) => void) | undefined;
  onClose: () => void;
}) {
  const [won, setWon] = useState<BotRow[]>([]);
  const [of, setOf] = useState<number | null>(null);
  const pick = useAction(async () => {
    const r = await drawBotRowFn({
      data: { table: table.key, ...filter, skip: won.map((w) => w.id) },
    });
    setOf(r.of);
    if (r.row) setWon((w) => [...w, r.row!]);
  });
  return (
    <section
      className="mb-3 rounded-lg border border-line p-3"
      aria-label={s.t("builder.draw.open")}
    >
      <p className="text-sm text-muted">{s.t("builder.draw.hint")}</p>
      {won.length ? (
        <ol className="mt-3 divide-y divide-line border-y border-line text-sm" aria-live="polite">
          {won.map((r, i) => (
            <li key={r.id} className="flex items-start justify-between gap-3 py-2">
              <span className="min-w-0">
                <span className="mr-2 text-muted">{i + 1}.</span>
                <span className="font-medium">
                  {table.columns
                    .filter((c) => c.type !== "photo" && c.type !== "file")
                    .map((c) => r.cells[c.key] && cellText(s.t, c, r.cells[c.key]!, s.locale))
                    .filter(Boolean)
                    .slice(0, 3)
                    .join(", ") || s.t("builder.draw.noName", { n: r.id })}
                </span>
              </span>
              {r.chat && onClient ? (
                <button
                  type="button"
                  className="btn-ghost h-7 shrink-0 px-2 text-xs"
                  onClick={() => onClient(r.chat!)}
                >
                  {s.t("builder.toClient")}
                </button>
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}
      {of !== null ? (
        <p role="status" className="mt-2 text-xs text-muted">
          {s.t(of ? "builder.draw.of" : "builder.draw.none", { n: of })}
        </p>
      ) : null}
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          className="btn-primary text-xs"
          disabled={pick.busy || of === 0 || won.length >= DRAW_MAX}
          onClick={() => void pick.run().catch(() => {})}
        >
          {s.t(won.length ? "builder.draw.more" : "builder.draw.go")}
        </button>
        <button type="button" className="btn-ghost text-xs" onClick={onClose}>
          {s.t("builder.draw.close")}
        </button>
      </div>
      <ErrorBox error={pick.error} />
    </section>
  );
}

/** Свои виды: отбор, порядок и доска под одним именем, общие для всей команды. */
function Views({
  s,
  table,
  views,
  look,
  onLook,
  onViews,
}: {
  s: Screen;
  table: Table;
  views: SavedView[];
  look: Look;
  onLook: (l: Look) => void;
  onViews: (v: SavedView[]) => void;
}) {
  const [name, setName] = useState<string | null>(null);
  const save = useAction(async (next: SavedView[]) => {
    await saveBotViewsFn({ data: { table: table.key, views: next } });
    onViews(next);
    setName(null);
  });
  const same = (v: SavedView) => JSON.stringify(clean(v)) === JSON.stringify(clean(look));
  const changed = !same({ title: "", ...PLAIN });
  if (!views.length && !changed) return null;
  return (
    <div className="mb-3 flex flex-wrap items-center gap-1 text-xs">
      {views.map((v, i) => (
        <span
          key={`${v.title}:${i}`}
          className={`inline-flex items-center rounded-full border ${same(v) ? "border-accent bg-accent/10" : "border-line"}`}
        >
          <button type="button" className="py-1 pl-3 pr-1" onClick={() => onLook(clean(v))}>
            {v.title}
          </button>
          <button
            type="button"
            className="py-1 pr-2 text-muted"
            aria-label={s.t("builder.dropView", { name: v.title })}
            onClick={() => void save.run(views.filter((_, n) => n !== i)).catch(() => {})}
          >
            ✕
          </button>
        </span>
      ))}
      {changed ? (
        <button type="button" className="btn-ghost text-xs" onClick={() => onLook(PLAIN)}>
          {s.t("builder.resetView")}
        </button>
      ) : null}
      {changed && !views.some(same) && views.length < VIEWS_MAX ? (
        name === null ? (
          <button type="button" className="btn-ghost text-xs" onClick={() => setName("")}>
            {s.t("builder.saveView")}
          </button>
        ) : (
          <form
            className="flex gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim())
                void save
                  .run([...views, { title: name.trim().slice(0, 40), ...clean(look) }])
                  .catch(() => {});
            }}
          >
            <input
              className="input h-8 w-40 py-1"
              autoFocus
              maxLength={40}
              aria-label={s.t("builder.viewName")}
              placeholder={s.t("builder.viewName")}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <button type="submit" className="btn-secondary text-xs" disabled={save.busy}>
              {s.t("common.save")}
            </button>
          </form>
        )
      ) : null}
      <ErrorBox error={save.error} />
    </div>
  );
}

/** Вид без имени и пустых условий: по нему сравнивают и его сохраняют. */
function clean(v: Look): Look {
  const where = Object.entries(v.where ?? {}).sort(([a], [b]) => a.localeCompare(b));
  return {
    board: v.board,
    ...(v.q?.trim() ? { q: v.q.trim() } : {}),
    ...(where.length ? { where: Object.fromEntries(where) } : {}),
    ...(v.sort ? { sort: { column: v.sort.column, desc: v.sort.desc } } : {}),
  };
}

interface Shared {
  s: Screen;
  table: Table;
  /** Растёт после каждой правки: пора перечитать строки. */
  turn: number;
  filter: { q?: string; where?: Record<string, string> };
  onOpen: (r: BotRow) => void;
  onNote: (text: string | null) => void;
  onClient: ((chat: string) => void) | undefined;
  onRefund: ((r: Refundable) => void) | undefined;
}

/** Страницы строк: новый отбор начинает с начала, опоздавший ответ прежнего отбора не показываем. */
function useRows(table: string, query: object, turn: number) {
  const [rows, setRows] = useState<BotRow[]>([]);
  const [page, setPage] = useState<{ total: number; more: boolean } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const key = JSON.stringify(query);
  const read = useCallback(
    (offset: number) => builderRowsFn({ data: { table, ...(JSON.parse(key) as object), offset } }),
    [table, key],
  );
  useEffect(() => {
    let on = true;
    read(0)
      .then((r) => {
        if (!on) return;
        setRows(r.rows);
        setPage({ total: r.total, more: r.more });
        setError(null);
      })
      .catch((e: unknown) => {
        if (on) setError(e);
      });
    return () => {
      on = false;
    };
  }, [read, turn]);
  const more = useAction(async () => {
    const r = await read(rows.length);
    setRows((x) => [...x, ...r.rows.filter((n) => !x.some((o) => o.id === n.id))]);
    setPage({ total: r.total, more: r.more });
  });
  return { rows, page, error: error ?? more.error, more };
}

function List({
  s,
  table,
  turn,
  filter,
  sort,
  onSort,
  onOpen,
  onNote,
  onClient,
  onRefund,
}: Shared & { sort: Look["sort"]; onSort: (s: Look["sort"]) => void }) {
  const { rows, page, error, more } = useRows(
    table.key,
    { ...filter, ...(sort ? { sort } : {}) },
    turn,
  );
  const editable = table.columns.some((c) => c.edit);
  const turnSort = (c: Column) =>
    onSort(
      sort?.column !== c.key
        ? { column: c.key, desc: false }
        : sort.desc
          ? undefined
          : { column: c.key, desc: true },
    );
  return (
    <>
      <ErrorBox error={error} />
      <div className="-mx-4 overflow-x-auto">
        <table className="w-full min-w-max text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="px-2 py-1 pl-4 font-medium">{s.t("builder.at")}</th>
              {table.columns.map((c) => {
                const title = columnTitle(s.t, c.key, c.label, s.locale);
                const on = sort?.column === c.key;
                return (
                  <th
                    key={c.key}
                    className="px-2 py-1 font-medium"
                    aria-sort={on ? (sort.desc ? "descending" : "ascending") : undefined}
                  >
                    {c.type === "calc" ? (
                      title
                    ) : (
                      <button type="button" onClick={() => turnSort(c)}>
                        {title}
                        {on ? (sort.desc ? " ↓" : " ↑") : ""}
                      </button>
                    )}
                  </th>
                );
              })}
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-line">
                <td className="px-2 py-1 pl-4 text-xs text-muted">
                  {new Date(r.at).toLocaleString(s.locale, {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}
                </td>
                {table.columns.map((c) => (
                  <td key={c.key} className="max-w-64 truncate px-2 py-1">
                    <CellView s={s} column={c} value={r.cells[c.key] ?? ""} row={r.id} />
                  </td>
                ))}
                <td className="px-2 py-1 pr-4">
                  <span className="flex items-center justify-end gap-1">
                    <Seller s={s} row={r} onNote={onNote} />
                    {r.refund && onRefund ? (
                      <button
                        type="button"
                        className="btn-secondary h-7 px-2 text-xs"
                        onClick={() => onRefund({ id: r.id, refund: r.refund! })}
                      >
                        {s.t("builder.refund.open")}
                      </button>
                    ) : null}
                    {editable ? (
                      <button
                        type="button"
                        className="btn-secondary h-7 px-2 text-xs"
                        onClick={() => onOpen(r)}
                      >
                        {s.t("builder.openRow")}
                      </button>
                    ) : r.chat && onClient ? (
                      <button
                        type="button"
                        className="btn-ghost h-7 px-2 text-xs"
                        onClick={() => onClient(r.chat!)}
                      >
                        {s.t("builder.toClient")}
                      </button>
                    ) : null}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {page && !rows.length ? (
        <Empty>{s.t(filter.q || filter.where ? "builder.noneFound" : "builder.noRows")}</Empty>
      ) : null}
      {page?.more ? (
        <button
          type="button"
          className="btn-ghost mt-2 text-xs"
          disabled={more.busy}
          onClick={() => void more.run().catch(() => {})}
        >
          {s.t("builder.moreOf", { n: rows.length, total: page.total })}
        </button>
      ) : null}
    </>
  );
}

/** Ответ о переводе и отмена записи: клиент сразу получает сообщение. */
function Seller({
  s,
  row,
  onNote,
}: {
  s: Screen;
  row: BotRow;
  onNote: (text: string | null) => void;
}) {
  const answer = useAction(async (invoice: string, came: boolean) => {
    onNote((await confirmTransferFn({ data: { invoice, came } })).text);
  });
  const cancel = useAction(async (booking: string) => {
    onNote((await cancelBookingFn({ data: { booking } })).text);
  });
  return (
    <>
      <ErrorBox error={answer.error ?? cancel.error} />
      {row.booking ? (
        <button
          type="button"
          className="btn-secondary h-7 px-2 text-xs"
          disabled={cancel.busy}
          onClick={() => {
            if (window.confirm(s.t("builder.cancelBookingConfirm")))
              void cancel.run(row.booking!).catch(() => {});
          }}
        >
          {s.t("builder.cancelBooking")}
        </button>
      ) : null}
      {row.waiting ? (
        <>
          <Badge tone="warn">{s.t("builder.waits")}</Badge>
          {[true, false].map((came) => (
            <button
              key={String(came)}
              type="button"
              className={`${came ? "btn-primary" : "btn-secondary"} h-7 px-2 text-xs`}
              disabled={answer.busy}
              onClick={() => void answer.run(row.waiting!, came).catch(() => {})}
            >
              {s.t(came ? "builder.came" : "builder.notCame")}
            </button>
          ))}
        </>
      ) : null}
    </>
  );
}

/** Доска: столбец на каждый статус. Статус меняется выбором, чтобы работало и пальцем. */
function Board({ status, ...p }: Shared & { status: Column }) {
  return (
    <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2">
      {[...status.options!, null].map((o) => (
        <Lane key={o?.value ?? ""} {...p} status={status} option={o} />
      ))}
    </div>
  );
}

function Lane({
  s,
  table,
  turn,
  filter,
  status,
  option,
  onOpen,
  onNote,
}: Shared & { status: Column; option: NonNullable<Column["options"]>[number] | null }) {
  const code = option?.value ?? "";
  const { rows, page, error, more } = useRows(
    table.key,
    { ...filter, where: { ...filter.where, [status.key]: code } },
    turn,
  );
  const move = useAction(async (row: BotRow, to: string) => {
    const r = await saveBotRowFn({
      data: { table: table.key, id: row.id, set: { [status.key]: to } },
    });
    onNote(r.result === "sent" ? s.t("builder.rowSent") : null);
  });
  // Строки без статуса бывают у старых заявок: столбец для них нужен, только когда они есть.
  if (!option && !rows.length) return null;
  const shown = table.columns.filter((c) => c !== status);
  const title = option ? pickText(option.text, s.locale) : s.t("builder.notChosen");
  return (
    <section aria-label={title} className="w-64 shrink-0 space-y-2">
      <h4 className="flex items-center justify-between text-sm font-medium">
        <span className={`badge ${toneOf(option?.color)}`}>{title}</span>
        <span className="text-xs text-muted">{page?.total ?? ""}</span>
      </h4>
      <ErrorBox error={error ?? move.error} />
      {rows.map((r) => (
        <article
          key={r.id}
          className="space-y-1.5 rounded-lg border border-line bg-surface p-2.5 text-sm"
        >
          {shown
            .filter((c) => r.cells[c.key])
            .slice(0, 4)
            .map((c, i) => (
              <div
                key={c.key}
                className={`break-words ${i ? "text-xs text-muted" : "font-medium"}`}
              >
                {/* Число без названия на карточке ничего не говорит. */}
                {i && ["number", "money", "calc", "bool"].includes(c.type)
                  ? `${columnTitle(s.t, c.key, c.label, s.locale)}: `
                  : null}
                <CellView s={s} column={c} value={r.cells[c.key]!} row={r.id} />
              </div>
            ))}
          <div className="flex gap-1">
            <select
              className="input h-8 py-1 text-xs"
              aria-label={columnTitle(s.t, status.key, status.label, s.locale)}
              value={code}
              disabled={move.busy || !status.edit}
              onChange={(e) => void move.run(r, e.target.value).catch(() => {})}
            >
              {option ? null : <option value="">{title}</option>}
              {status.options!.map((o) => (
                <option key={o.value} value={o.value}>
                  {pickText(o.text, s.locale)}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn-secondary h-8 shrink-0 px-2 text-xs"
              onClick={() => onOpen(r)}
            >
              {s.t("builder.openRow")}
            </button>
          </div>
        </article>
      ))}
      {page?.more ? (
        <button
          type="button"
          className="btn-ghost text-xs"
          disabled={more.busy}
          onClick={() => void more.run().catch(() => {})}
        >
          {s.t("builder.moreOf", { n: rows.length, total: page.total })}
        </button>
      ) : null}
    </section>
  );
}

/** Одна строка целиком: что можно поменять, что ведёт бот, чья она. */
function RowForm({
  s,
  table,
  row,
  onDone,
  onClose,
  onClient,
}: {
  s: Screen;
  table: Table;
  row: BotRow | null;
  onDone: (note: string | null) => void;
  onClose: () => void;
  onClient: ((chat: string) => void) | undefined;
}) {
  const [set, setSet] = useState<Record<string, string>>({});
  const [key] = useState(formKey);
  const save = useAction(async () => {
    if (row) {
      const r = await saveBotRowFn({ data: { table: table.key, id: row.id, set } });
      onDone(r.result === "sent" ? s.t("builder.rowSent") : s.t("builder.rowSaved"));
    } else {
      await addBotRowFn({ data: { table: table.key, key, set } });
      onDone(s.t("builder.rowSaved"));
    }
  });
  const drop = useAction(async () => {
    await dropBotRowFn({ data: { table: table.key, id: row!.id } });
    onDone(s.t("builder.rowDropped"));
  });
  const status = statusOf(table);
  const to = status && set[status.key];
  const tells = Boolean(
    row?.chat &&
    to &&
    status.options?.find((o) => o.value === to)?.say &&
    to !== row.cells[status.key],
  );
  const title = (c: Column) => columnTitle(s.t, c.key, c.label, s.locale);
  return (
    <section
      aria-label={s.t(row ? "builder.rowTitle" : "builder.addBotRow")}
      className="mb-3 rounded-lg border border-accent/40 p-3"
    >
      <h4 className="mb-2 text-sm font-medium">
        {s.t(row ? "builder.rowTitle" : "builder.addBotRow")}
      </h4>
      <div className="grid gap-3 sm:grid-cols-2">
        {table.columns
          .filter((c) => row || c.edit)
          .map((c) => (
            <div
              key={c.key}
              className={c.type === "photo" || c.type === "file" ? "sm:col-span-2" : ""}
            >
              <span className="label">{title(c)}</span>
              {c.edit ? (
                <CellInput
                  s={s}
                  column={c}
                  label={title(c)}
                  value={set[c.key] ?? row?.cells[c.key] ?? ""}
                  onChange={(v) => setSet((x) => ({ ...x, [c.key]: v }))}
                />
              ) : (
                <div className="text-sm">
                  <CellView s={s} column={c} value={row?.cells[c.key] ?? ""} row={row?.id ?? 0} />
                </div>
              )}
            </div>
          ))}
      </div>
      {tells ? <p className="mt-2 text-xs text-muted">{s.t("builder.rowTells")}</p> : null}
      <ErrorBox error={save.error ?? drop.error} />
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-primary"
          disabled={save.busy || !Object.keys(set).length}
          onClick={() => void save.run().catch(() => {})}
        >
          {s.t("common.save")}
        </button>
        <button type="button" className="btn-ghost" onClick={onClose}>
          {s.t("common.cancel")}
        </button>
        {row?.chat && onClient ? (
          <button type="button" className="btn-secondary" onClick={() => onClient(row.chat!)}>
            {s.t("builder.toClient")}
          </button>
        ) : null}
        {row && table.own ? (
          <button
            type="button"
            className="btn-ghost text-danger"
            disabled={drop.busy}
            onClick={() => {
              if (window.confirm(s.t("builder.dropRowConfirm"))) void drop.run().catch(() => {});
            }}
          >
            {s.t("builder.removeRow")}
          </button>
        ) : null}
      </div>
    </section>
  );
}
