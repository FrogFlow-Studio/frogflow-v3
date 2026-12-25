import { useEffect, useState } from "react";
import { builderRowsFn, builderTablesFn, confirmTransferFn } from "@/app/admin/builder.functions";
import { filledByBot } from "@/core/builder/build/edit";
import { addColumn, addRow, removeRow, setCell } from "@/core/builder/build/screen";
import type { BotSpec, FieldType } from "@/core/builder/spec";
import type { AdminKey } from "@/app/i18n/admin";
import { Badge, Card, Empty, ErrorBox, useAction } from "@/app/ui";
import { columnTitle, pickText, tableTitle } from "./labels";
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
function BotTables({
  s,
  spec,
  onChange,
}: {
  s: Screen;
  spec: BotSpec;
  onChange: (next: BotSpec | null) => void;
}) {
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
      <ErrorBox error={load.error ?? page.error ?? answer.error} />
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
                <NewColumn s={s} spec={spec} table={current.key} onChange={onChange} />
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
                            {r.cells[c.key]}
                          </td>
                        ))}
                        <td className="px-2 py-1 pr-4 text-right">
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
  return (
    <div className="space-y-4">
      {own.length > 0 && (
        <section className="space-y-3">
          <div>
            <h2 className="text-sm font-semibold">{s.t("builder.ownerTables")}</h2>
            <p className="text-sm text-muted">{s.t("builder.ownerTablesHint")}</p>
          </div>
          {own.map((k) => (
            <OwnerTable key={k} s={s} spec={spec} table={k} onChange={onChange} />
          ))}
        </section>
      )}
      <BotTables s={s} spec={spec} onChange={(n) => onChange(n)} />
    </div>
  );
}
