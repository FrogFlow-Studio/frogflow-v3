import { useEffect, useState } from "react";
import {
  builderRowsFn,
  builderTablesFn,
  cancelBookingFn,
  confirmTransferFn,
} from "@/app/admin/builder.functions";
import { filledByBot } from "@/core/builder/build/edit";
import { addColumn, addRow, removeRow, setCell } from "@/core/builder/build/screen";
import {
  addTable,
  removeColumn,
  removeTable,
  renameColumn,
  renameTable,
  tableUsers,
  type ColumnType,
} from "@/core/builder/build/settings";
import type { BotSpec, FieldType, Lang } from "@/core/builder/spec";
import type { AdminKey } from "@/app/i18n/admin";
import { Badge, Card, Empty, ErrorBox, useAction } from "@/app/ui";
import { LangTabs } from "./fields";
import { cellText, columnTitle, pickText, stepTitle, tableTitle } from "./labels";
import type { Screen } from "./shared";

const TYPES: Array<Exclude<FieldType, "ref">> = [
  "text",
  "number",
  "money",
  "phone",
  "date",
  "datetime",
  "bool",
];

type Tables = Awaited<ReturnType<typeof builderTablesFn>>["tables"];
type Rows = Awaited<ReturnType<typeof builderRowsFn>>["rows"];

/** Новый столбец: в таблицу бота — вместе с вопросом, который бот задаст клиенту. */
function NewColumn({
  s,
  spec,
  table,
  onChange,
}: {
  s: Screen;
  spec: BotSpec;
  table: string;
  onChange: (next: BotSpec | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [type, setType] = useState<Exclude<FieldType, "ref">>("text");
  const [ask, setAsk] = useState("");
  const byBot = filledByBot(spec).has(table);
  if (!spec.tables[table]) return <p className="text-xs text-muted">{s.t("builder.columnCant")}</p>;
  if (!open)
    return (
      <button type="button" className="btn-ghost text-xs" onClick={() => setOpen(true)}>
        + {s.t("builder.addColumn")}
      </button>
    );
  return (
    <div className="grid gap-2 rounded-lg border border-dashed border-line p-3 sm:grid-cols-2">
      <input
        className="input"
        value={name}
        placeholder={s.t("builder.columnName")}
        onChange={(e) => setName(e.target.value)}
      />
      <select
        className="input"
        aria-label={s.t("builder.columnType")}
        value={type}
        onChange={(e) => setType(e.target.value as Exclude<FieldType, "ref">)}
      >
        {TYPES.map((x) => (
          <option key={x} value={x}>
            {s.t(`builder.type.${x}` as AdminKey)}
          </option>
        ))}
      </select>
      {byBot && (
        <label className="block sm:col-span-2">
          <input
            className="input"
            value={ask}
            placeholder={s.t("builder.columnAsk")}
            onChange={(e) => setAsk(e.target.value)}
          />
          <span className="mt-1 block text-xs text-muted">{s.t("builder.columnAskHint")}</span>
        </label>
      )}
      <div className="flex gap-2 sm:col-span-2">
        <button
          type="button"
          className="btn-secondary text-xs"
          disabled={!name.trim() || (byBot && !ask.trim())}
          onClick={() => {
            onChange(addColumn(spec, table, name, type, byBot ? ask : undefined)?.spec ?? null);
            setOpen(false);
            setName("");
            setAsk("");
          }}
        >
          {s.t("builder.add")}
        </button>
        <button type="button" className="btn-ghost text-xs" onClick={() => setOpen(false)}>
          {s.t("common.cancel")}
        </button>
      </div>
    </div>
  );
}

/** Названия таблицы и столбцов, лишний столбец, сама таблица. */
function TableSetup({
  s,
  spec,
  table,
  onChange,
}: {
  s: Screen;
  spec: BotSpec;
  table: string;
  onChange: (next: BotSpec | null, problem?: string) => void;
}) {
  const main = spec.bot.defaultLanguage;
  const [picked, setPicked] = useState<Lang>(main);
  const lang = spec.bot.languages.includes(picked) ? picked : main;
  const t = spec.tables[table]!;
  const byBot = filledByBot(spec).has(table);
  const fields = Object.entries(t.fields);
  const user = tableUsers(spec, table)[0];
  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-xs text-muted">{s.t("builder.tableSetup")}</summary>
      <div className="mt-2 max-w-md space-y-2">
        <LangTabs spec={spec} lang={lang} setLang={setPicked} />
        <label className="block">
          <span className="label">{s.t("builder.tableName")}</span>
          <Name
            value={t.label[lang] ?? ""}
            onCommit={(v) => onChange(renameTable(spec, table, lang, v))}
          />
        </label>
        {fields.map(([k, f]) => (
          <div key={k} className="flex gap-2">
            <Name
              label={s.t("builder.columnName")}
              value={f.label[lang] ?? ""}
              onCommit={(v) => onChange(renameColumn(spec, table, k, lang, v))}
            />
            {byBot || fields.length < 2 ? null : (
              <button
                type="button"
                className="btn-ghost shrink-0 text-xs"
                aria-label={s.t("builder.removeColumn")}
                onClick={() =>
                  onChange(
                    removeColumn(spec, table, k),
                    s.t("builder.columnBusy", { field: pickText(f.label, s.locale, main) || k }),
                  )
                }
              >
                ✕
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          className="btn-ghost text-xs text-danger"
          onClick={() => {
            if (!user && !window.confirm(s.t("builder.removeTableConfirm"))) return;
            onChange(
              removeTable(spec, table),
              user
                ? s.t("builder.tableBusy", { step: stepTitle(s.t, spec, user, s.locale) })
                : undefined,
            );
          }}
        >
          {s.t("builder.removeTable")}
        </button>
      </div>
    </details>
  );
}

/** Название: записывается, когда владелец уходит из поля; пустым не станет. */
function Name({
  value,
  label,
  onCommit,
}: {
  value: string;
  label?: string;
  onCommit: (v: string) => void;
}) {
  return (
    <input
      key={value}
      className="input"
      aria-label={label}
      defaultValue={value}
      onBlur={(e) => {
        const v = e.target.value.trim();
        if (!v) e.target.value = value;
        else if (v !== value) onCommit(v);
      }}
    />
  );
}

const EMPTY_COLUMNS: Array<{ label: string; type: ColumnType }> = [
  { label: "", type: "text" },
  { label: "", type: "text" },
];

/** Своя таблица с нуля: название и столбцы. Дальше её показывает и предлагает на выбор шаг. */
function NewTable({
  s,
  spec,
  onChange,
}: {
  s: Screen;
  spec: BotSpec;
  onChange: (next: BotSpec | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [cols, setCols] = useState(EMPTY_COLUMNS);
  const set = (i: number, part: Partial<(typeof cols)[number]>) =>
    setCols((xs) => xs.map((x, n) => (n === i ? { ...x, ...part } : x)));
  const close = () => {
    setOpen(false);
    setName("");
    setCols(EMPTY_COLUMNS);
  };
  if (!open)
    return (
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        {s.t("builder.newTable")}
      </button>
    );
  return (
    <Card title={s.t("builder.newTable")}>
      <div className="max-w-xl space-y-3">
        <label className="block">
          <span className="label">{s.t("builder.tableName")}</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="space-y-2">
          {cols.map((c, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,10rem)] gap-2">
              <input
                className="input"
                value={c.label}
                aria-label={s.t("builder.columnName")}
                placeholder={s.t("builder.columnName")}
                onChange={(e) => set(i, { label: e.target.value })}
              />
              <select
                className="input"
                aria-label={s.t("builder.columnType")}
                value={c.type}
                onChange={(e) => set(i, { type: e.target.value as ColumnType })}
              >
                {TYPES.map((x) => (
                  <option key={x} value={x}>
                    {s.t(`builder.type.${x}` as AdminKey)}
                  </option>
                ))}
              </select>
            </div>
          ))}
          <button
            type="button"
            className="btn-ghost text-xs"
            onClick={() => setCols((xs) => [...xs, { label: "", type: "text" }])}
          >
            {s.t("builder.addColumn")}
          </button>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            className="btn-primary"
            disabled={!name.trim() || !cols.some((c) => c.label.trim())}
            onClick={() => {
              const made = addTable(spec, name, cols);
              onChange(made?.spec ?? null);
              if (made) close();
            }}
          >
            {s.t("builder.createTable")}
          </button>
          <button type="button" className="btn-ghost" onClick={close}>
            {s.t("common.cancel")}
          </button>
        </div>
      </div>
    </Card>
  );
}

/** Таблица, которую ведёт владелец: строки лежат в описании и правятся тут же. */
function OwnerTable({
  s,
  spec,
  table,
  onChange,
}: {
  s: Screen;
  spec: BotSpec;
  table: string;
  onChange: (next: BotSpec | null, problem?: string) => void;
}) {
  const t = spec.tables[table]!;
  const fields = Object.entries(t.fields);
  const rows = t.rows ?? [];
  return (
    <Card
      title={tableTitle(s.t, table, t.label, s.locale)}
      actions={
        <button
          type="button"
          className="btn-ghost text-xs"
          onClick={() => onChange(addRow(spec, table))}
        >
          {s.t("builder.addRow")}
        </button>
      }
    >
      <div className="-mx-4 overflow-x-auto">
        <table className="w-full min-w-max text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              {fields.map(([k, f]) => (
                <th key={k} className="px-2 py-1 font-medium first:pl-4">
                  {pickText(f.label, s.locale, spec.bot.defaultLanguage) || k}
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t border-line">
                {fields.map(([k, f]) => (
                  <td key={k} className="px-2 py-1 first:pl-4">
                    <Cell
                      value={r[k]}
                      blank={typeof r[k] === "string" && /‹[^›]*›/.test(r[k] as string)}
                      onCommit={(raw) => {
                        const next = setCell(spec, table, i, k, raw);
                        onChange(
                          next,
                          next
                            ? undefined
                            : s.t("builder.badCell", {
                                field: pickText(f.label, s.locale, spec.bot.defaultLanguage) || k,
                              }),
                        );
                      }}
                    />
                  </td>
                ))}
                <td className="px-2 py-1 pr-4 text-right">
                  <button
                    type="button"
                    className="btn-ghost text-xs"
                    aria-label={s.t("builder.removeRow")}
                    onClick={() => onChange(removeRow(spec, table, i))}
                  >
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <Empty>{s.t("builder.noRows")}</Empty>}
      <div className="mt-3">
        <NewColumn s={s} spec={spec} table={table} onChange={onChange} />
      </div>
      <TableSetup s={s} spec={spec} table={table} onChange={onChange} />
    </Card>
  );
}

/** Ячейка правится на месте и записывается, когда владелец уходит из неё. */
function Cell({
  value,
  blank,
  onCommit,
}: {
  value: unknown;
  blank: boolean;
  onCommit: (raw: string) => void;
}) {
  const shown = value === null || value === undefined ? "" : String(value);
  const [draft, setDraft] = useState(shown);
  useEffect(() => {
    setDraft(shown);
  }, [shown]);
  return (
    <input
      className={`input h-8 min-w-28 py-1 ${blank ? "ring-1 ring-warn" : ""}`}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== shown && onCommit(draft)}
    />
  );
}

/** Что записал работающий бот: заявки, записи, гости, оплаты. */
function BotTables({ s }: { s: Screen }) {
  const [tables, setTables] = useState<Tables | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [rows, setRows] = useState<Rows>([]);
  const [more, setMore] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const load = useAction(async () => {
    const r = await builderTablesFn();
    setTables(r.tables);
    setOpen((o) => o ?? r.tables[0]?.key ?? null);
  });
  const page = useAction(async (key: string, before?: number) => {
    const r = await builderRowsFn({ data: { table: key, ...(before ? { before } : {}) } });
    setRows((x) => (before ? [...x, ...r.rows] : r.rows));
    setMore(r.more);
  });
  const answer = useAction(async (invoice: string, came: boolean) => {
    const r = await confirmTransferFn({ data: { invoice, came } });
    setNote(r.text);
    if (open) await page.run(open);
  });
  const cancel = useAction(async (booking: string) => {
    const r = await cancelBookingFn({ data: { booking } });
    setNote(r.text);
    if (open) await page.run(open);
  });
  useEffect(() => {
    void load.run().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (open) void page.run(open).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const current = tables?.find((x) => x.key === open);
  return (
    <Card title={s.t("builder.botTables")}>
      <p className="mb-3 text-sm text-muted">{s.t("builder.botTablesHint")}</p>
      <ErrorBox error={load.error ?? page.error ?? answer.error ?? cancel.error} />
      {tables && !tables.length && <Empty>{s.t("builder.notLiveTables")}</Empty>}
      {tables && tables.length > 0 && (
        <>
          <div className="mb-3 flex flex-wrap gap-1">
            {tables.map((x) => (
              <button
                key={x.key}
                type="button"
                onClick={() => setOpen(x.key)}
                className={`rounded-full border px-3 py-1 text-xs ${x.key === open ? "border-accent bg-accent/10" : "border-line"}`}
              >
                {tableTitle(s.t, x.key, x.label, s.locale)}, {x.count}
              </button>
            ))}
          </div>
          {current && (
            <>
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <a
                  className="btn-secondary text-xs"
                  href={`/api/admin/export/builder?table=${encodeURIComponent(current.key)}`}
                  download
                >
                  {s.t("builder.download")}
                </a>
              </div>
              {note && <p className="mb-2 text-sm">{note}</p>}
              <div className="-mx-4 overflow-x-auto">
                <table className="w-full min-w-max text-sm">
                  <thead>
                    <tr className="text-left text-xs text-muted">
                      <th className="px-2 py-1 pl-4 font-medium">{s.t("builder.at")}</th>
                      {current.columns.map((c) => (
                        <th key={c.key} className="px-2 py-1 font-medium">
                          {columnTitle(s.t, c.key, c.label, s.locale)}
                        </th>
                      ))}
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id} className="border-t border-line">
                        <td className="px-2 py-1 pl-4 text-xs text-muted">
                          {new Date(r.at).toLocaleString(s.locale)}
                        </td>
                        {current.columns.map((c) => (
                          <td key={c.key} className="px-2 py-1">
                            {cellText(s.t, c.key, c.label, r.cells[c.key] ?? "")}
                          </td>
                        ))}
                        <td className="px-2 py-1 pr-4 text-right">
                          {r.booking ? (
                            <button
                              type="button"
                              className="btn-secondary h-7 px-2 text-xs"
                              disabled={cancel.busy}
                              onClick={() => {
                                if (window.confirm(s.t("builder.cancelBookingConfirm")))
                                  void cancel.run(r.booking!).catch(() => {});
                              }}
                            >
                              {s.t("builder.cancelBooking")}
                            </button>
                          ) : null}
                          {r.waiting && (
                            <span className="flex items-center justify-end gap-1">
                              <Badge tone="warn">{s.t("builder.waits")}</Badge>
                              <button
                                type="button"
                                className="btn-primary h-7 px-2 text-xs"
                                disabled={answer.busy}
                                onClick={() => void answer.run(r.waiting!, true).catch(() => {})}
                              >
                                {s.t("builder.came")}
                              </button>
                              <button
                                type="button"
                                className="btn-secondary h-7 px-2 text-xs"
                                disabled={answer.busy}
                                onClick={() => void answer.run(r.waiting!, false).catch(() => {})}
                              >
                                {s.t("builder.notCame")}
                              </button>
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!rows.length && !page.busy && <Empty>{s.t("builder.noRows")}</Empty>}
              {more && (
                <button
                  type="button"
                  className="btn-ghost mt-2 text-xs"
                  disabled={page.busy}
                  onClick={() => void page.run(current.key, rows.at(-1)?.id).catch(() => {})}
                >
                  {s.t("builder.more")}
                </button>
              )}
            </>
          )}
        </>
      )}
    </Card>
  );
}

export function DataTab({
  s,
  spec,
  onChange,
}: {
  s: Screen;
  spec: BotSpec;
  onChange: (next: BotSpec | null, problem?: string) => void;
}) {
  const byBot = filledByBot(spec);
  const own = Object.keys(spec.tables).filter((k) => !byBot.has(k));
  const filled = Object.keys(spec.tables).filter((k) => byBot.has(k));
  return (
    <div className="space-y-4">
      <section className="space-y-3">
        <div>
          <h2 className="text-sm font-semibold">{s.t("builder.ownerTables")}</h2>
          <p className="text-sm text-muted">{s.t("builder.ownerTablesHint")}</p>
        </div>
        {own.map((k) => (
          <OwnerTable key={k} s={s} spec={spec} table={k} onChange={onChange} />
        ))}
        <NewTable s={s} spec={spec} onChange={onChange} />
      </section>
      {filled.length ? (
        <Card title={s.t("builder.filledTables")}>
          <p className="text-sm text-muted">{s.t("builder.filledTablesHint")}</p>
          <div className="mt-3 divide-y divide-line">
            {filled.map((k) => (
              <div key={k} className="py-3">
                <div className="text-sm font-medium">
                  {tableTitle(s.t, k, spec.tables[k]!.label, s.locale)}
                </div>
                <div className="mb-1 text-sm text-muted">
                  {Object.entries(spec.tables[k]!.fields)
                    .map(([f, x]) => columnTitle(s.t, f, x.label, s.locale))
                    .join(", ")}
                </div>
                <NewColumn s={s} spec={spec} table={k} onChange={onChange} />
                <TableSetup s={s} spec={spec} table={k} onChange={onChange} />
              </div>
            ))}
          </div>
        </Card>
      ) : null}
      <BotTables s={s} />
    </div>
  );
}
