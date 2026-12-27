import { useState } from "react";
import { filledByBot } from "@/core/builder/build/edit";
import { addStatus, tableRole } from "@/core/builder/build/columns";
import { addColumn, addRow, addRows, ASKED, removeRow, setCell } from "@/core/builder/build/screen";
import {
  addTable,
  removeColumn,
  removeTable,
  renameColumn,
  renameTable,
  tableUsers,
  type ColumnType,
} from "@/core/builder/build/settings";
import { LIMITS } from "@/core/builder/build/limits";
import { withCalc } from "@/core/builder/spec/cells";
import type { BotSpec, Lang } from "@/core/builder/spec";
import { Card, Empty } from "@/app/ui";
import { LangTabs } from "./fields";
import { CellInput } from "./cell-input";
import { CalcEditor, OptionsEditor, TypeSelect } from "./column-edit";
import { columnTitle, limitText, pickText, stepTitle, tableTitle } from "./labels";
import { BotTables } from "./rows";
import { SheetImport } from "./sheet-import";
import type { Screen } from "./shared";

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
  onChange: (next: BotSpec | null, problem?: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [type, setType] = useState<ColumnType>("text");
  const [target, setTarget] = useState<string>();
  const [ask, setAsk] = useState("");
  // Статус, расчёт и связь клиент не вводит: спрашивать не о чем.
  const asks = filledByBot(spec).has(table) && Boolean(ASKED[type]);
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
      <TypeSelect
        s={s}
        spec={spec}
        except={table}
        type={type}
        target={target}
        onType={(t, to) => {
          setType(t);
          setTarget(to);
        }}
        onTarget={setTarget}
      />
      {asks ? (
        <label className="block sm:col-span-2">
          <input
            className="input"
            value={ask}
            placeholder={s.t("builder.columnAsk")}
            onChange={(e) => setAsk(e.target.value)}
          />
          <span className="mt-1 block text-xs text-muted">{s.t("builder.columnAskHint")}</span>
        </label>
      ) : null}
      <div className="flex gap-2 sm:col-span-2">
        <button
          type="button"
          className="btn-secondary text-xs"
          disabled={!name.trim()}
          onClick={() => {
            onChange(
              addColumn(spec, table, name, type, asks ? ask : undefined, target)?.spec ?? null,
              type === "calc" ? s.t("builder.calcNeedsNumbers") : undefined,
            );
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
  // Путь «новая, в работе, готово» нужен заявкам, а не прайсу.
  const canStatus =
    byBot && tableRole(spec, table) !== "money" && !fields.some(([, f]) => f.type === "status");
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
          <div key={k} className="space-y-2">
            <div className="flex gap-2">
              <Name
                label={s.t("builder.columnName")}
                value={f.label[lang] ?? ""}
                onCommit={(v) => onChange(renameColumn(spec, table, k, lang, v))}
              />
              {fields.length < 2 || !removeColumn(spec, table, k) ? null : (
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
            <OptionsEditor
              s={s}
              spec={spec}
              table={table}
              field={k}
              lang={lang}
              onChange={onChange}
            />
            <CalcEditor s={s} spec={spec} table={table} field={k} lang={lang} onChange={onChange} />
          </div>
        ))}
        {canStatus ? (
          <button
            type="button"
            className="btn-secondary text-xs"
            onClick={() => onChange(addStatus(spec, table))}
          >
            {s.t("builder.addStatus")}
          </button>
        ) : null}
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

const EMPTY_COLUMNS: Array<{ label: string; type: ColumnType; ref?: string | undefined }> = [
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
  onChange: (next: BotSpec | null, problem?: string) => void;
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
              <TypeSelect
                s={s}
                spec={spec}
                type={c.type}
                target={c.ref}
                onType={(type, ref) => set(i, { type, ref })}
                onTarget={(ref) => set(i, { ref })}
              />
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
              onChange(
                made?.spec ?? null,
                Object.keys(spec.tables).length >= LIMITS.tables
                  ? limitText(s.t, "tables")
                  : cols.some((c) => c.type === "calc")
                    ? s.t("builder.calcNeedsNumbers")
                    : undefined,
              );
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

type Cell = string | number | boolean | null;

/** Названия строк связанной таблицы. Пусто — её ведёт бот, подскажет сервер. */
function firstColumn(spec: BotSpec, table: string): string[] | undefined {
  const t = spec.tables[table];
  const [first] = Object.keys(t?.fields ?? {});
  if (!t?.rows || !first) return undefined;
  return [...new Set(t.rows.map((r) => String(r[first] ?? "").trim()).filter(Boolean))];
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
  const [sheet, setSheet] = useState(false);
  const title = (k: string) =>
    pickText(t.fields[k]!.label, s.locale, spec.bot.defaultLanguage) || k;
  return (
    <Card
      title={tableTitle(s.t, table, t.label, s.locale)}
      actions={
        <span className="flex flex-wrap justify-end gap-1">
          <button type="button" className="btn-ghost text-xs" onClick={() => setSheet(true)}>
            {s.t("builder.sheet.open")}
          </button>
          <button
            type="button"
            className="btn-ghost text-xs"
            onClick={() => onChange(addRow(spec, table))}
          >
            {s.t("builder.addRow")}
          </button>
        </span>
      }
    >
      {sheet ? (
        <SheetImport
          s={s}
          fields={fields.map(([key, f]) => ({ key, ...f }))}
          onClose={() => setSheet(false)}
          onApply={(read) => onChange(addRows(spec, table, read.rows), s.t("builder.sheet.full"))}
        />
      ) : null}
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
                    {f.type === "calc" ? (
                      <span className="text-muted">
                        {String(withCalc(t, r as Record<string, Cell>, true)[k] ?? "")}
                      </span>
                    ) : (
                      <CellInput
                        s={s}
                        column={{ key: k, ...f }}
                        label={title(k)}
                        value={r[k] === null || r[k] === undefined ? "" : String(r[k])}
                        blank={typeof r[k] === "string" && /‹[^›]*›/.test(r[k] as string)}
                        choices={f.ref ? firstColumn(spec, f.ref) : undefined}
                        onChange={(raw) => {
                          const next = setCell(spec, table, i, k, raw);
                          onChange(
                            next,
                            next ? undefined : s.t("builder.badCell", { field: title(k) }),
                          );
                        }}
                      />
                    )}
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

export function DataTab({
  s,
  spec,
  onChange,
  onClient,
}: {
  s: Screen;
  spec: BotSpec;
  onChange: (next: BotSpec | null, problem?: string) => void;
  onClient: (chat: string) => void;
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
      <BotTables s={s} onClient={onClient} />
    </div>
  );
}
