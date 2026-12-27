import { useState } from "react";
import { readBotSheetFn } from "@/app/admin/builder-rows.functions";
import { readSheet, SHEET_ROWS, type Sheet, type SheetField } from "@/core/builder/build/sheet";
import { ErrorBox, useAction } from "@/app/ui";
import { columnTitle } from "./labels";
import type { Screen } from "./shared";

/** Ключ одной открытой формы: повторный запрос второй раз строки не заведёт. */
export const formKey = () => `p${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;

const SHOWN = 5;

async function textOf(file: File): Promise<string> {
  if (!/\.xlsx$/i.test(file.name)) return file.text();
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return (await readBotSheetFn({ data: { xlsx: btoa(bin) } })).csv;
}

/** Загрузка строк из Excel: сначала видно, что прочиталось и что не так, потом запись. */
export function SheetImport({
  s,
  fields,
  onApply,
  onClose,
}: {
  s: Screen;
  fields: SheetField[];
  onApply: (sheet: Sheet, csv: string, key: string) => Promise<void> | void;
  onClose: () => void;
}) {
  const [read, setRead] = useState<{ sheet: Sheet; csv: string; key: string } | null>(null);
  const title = (key: string) => {
    const f = fields.find((x) => x.key === key);
    return columnTitle(s.t, key, f?.label ?? null, s.locale);
  };
  const load = useAction(async (file: File) => {
    const csv = await textOf(file);
    setRead({ sheet: readSheet(fields, csv), csv, key: formKey() });
  });
  const apply = useAction(async () => {
    if (!read) return;
    await onApply(read.sheet, read.csv, read.key);
    onClose();
  });
  const sheet = read?.sheet;
  const bad = new Set(sheet?.problems.map((p) => p.line)).size;
  const open = fields.filter((f) => f.type !== "calc");
  return (
    <div className="mb-3 space-y-3 rounded-lg border border-line p-3 text-sm">
      <p className="text-muted">
        {s.t("builder.sheet.hint", { columns: open.map((f) => title(f.key)).join(", ") })}
      </p>
      <div className="flex flex-wrap gap-2">
        <label className="btn-secondary cursor-pointer focus-within:outline-2">
          {s.t(load.busy ? "builder.sheet.reading" : "builder.sheet.choose")}
          <input
            type="file"
            accept=".xlsx,.csv,text/csv"
            className="sr-only"
            disabled={load.busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void load.run(f).catch(() => {});
              e.target.value = "";
            }}
          />
        </label>
        <button type="button" className="btn-ghost" onClick={onClose}>
          {s.t("common.cancel")}
        </button>
      </div>
      <ErrorBox error={load.error ?? apply.error} />
      {sheet?.tooMany ? <p>{s.t("builder.sheet.tooMany", { n: SHEET_ROWS })}</p> : null}
      {sheet && !sheet.tooMany && !sheet.found.length ? (
        <p>{s.t("builder.sheet.noColumns")}</p>
      ) : null}
      {sheet && !sheet.tooMany && sheet.found.length ? (
        <>
          <p>{s.t("builder.sheet.ready", { n: sheet.rows.length, bad })}</p>
          {sheet.unknown.length ? (
            <p className="text-muted">
              {s.t("builder.sheet.unknown", { columns: sheet.unknown.slice(0, 10).join(", ") })}
            </p>
          ) : null}
          {sheet.problems.length ? (
            <ul className="space-y-1">
              {sheet.problems.slice(0, SHOWN).map((p) => (
                <li key={`${p.line}:${p.column}`}>
                  {s.t("builder.sheet.problem", {
                    line: p.line,
                    column: title(p.column),
                    value: p.value,
                  })}
                </li>
              ))}
              {sheet.problems.length > SHOWN ? (
                <li className="text-muted">
                  {s.t("builder.sheet.moreProblems", { n: sheet.problems.length - SHOWN })}
                </li>
              ) : null}
            </ul>
          ) : null}
          <button
            type="button"
            className="btn-primary"
            disabled={!sheet.rows.length || apply.busy}
            onClick={() => void apply.run().catch(() => {})}
          >
            {s.t("builder.sheet.apply", { n: sheet.rows.length })}
          </button>
        </>
      ) : null}
    </div>
  );
}
