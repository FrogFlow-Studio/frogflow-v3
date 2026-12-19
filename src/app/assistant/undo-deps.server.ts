import type { CatalogEntry } from "@/core/assistant/agent/catalog-types";
import { genericPrepare, stillOurs } from "@/core/assistant/agent/generic-undo";
import { confirmKind } from "@/core/assistant/agent/policy";
import { RECIPES } from "@/core/assistant/agent/recipes";
import { errorText, sectionOf, type UndoDeps } from "@/core/assistant/agent/run";
import {
  claimUndo,
  listUndo,
  recordUndo,
  type UndoCall,
  type UndoCheck,
} from "@/core/assistant/agent/undo.server";
import { invokeEntry } from "./invoke.server";

const ASK_MAX = 160;

/**
 * Журнал и откат помощника для одного человека: снимки и восстановление идут
 * теми же функциями панели под его сессией, строки журнала — только его (who).
 * Каждая успешная запись помощника попадает в журнал; отмена — там, где
 * «как было» снято точно: свой рецепт (recipes.ts) или общий снимок с
 * проверкой (generic-undo.ts). Действия под «Да» общим снимком не
 * откатываются: откат не должен обходить «Да».
 */
export function undoDeps(
  who: string,
  scope: "admin" | "operator",
  catalog: CatalogEntry[],
  ask?: string,
): UndoDeps & { journal: (entry: CatalogEntry) => Promise<void> } {
  const find = (name: string) => catalog.find((e) => e.name === name);
  const read = async (name: string, data?: unknown) => {
    const e = find(name);
    if (!e || e.method !== "GET") throw new Error(`assistant undo: нет чтения ${name}`);
    return invokeEntry(e, data);
  };
  const askText = ask?.trim() ? ask.trim().slice(0, ASK_MAX) : undefined;
  const record = (entry: CatalogEntry, call: UndoCall | null, check?: UndoCheck) => {
    const label = `${sectionOf(entry)} · ${entry.name}`;
    return recordUndo({
      who,
      scope,
      name: entry.name,
      label,
      call,
      ...(askText ? { ask: askText } : {}),
      ...(check ? { check } : {}),
    }).then((id) => ({ id, label, undoable: !!call }));
  };
  return {
    async prepare(entry, data) {
      if (entry.method !== "POST") return null;
      const recipe = RECIPES[entry.name];
      const own = recipe
        ? await recipe((data ?? {}) as Record<string, unknown>, read).catch(() => null)
        : null;
      const generic =
        !recipe && !confirmKind(entry)
          ? await genericPrepare(entry, data, read, catalog).catch(() => null)
          : null;
      return async (result) => {
        let call: UndoCall | null = null;
        let check: UndoCheck | undefined;
        if (own) {
          const c = await own(result).catch(() => null);
          if (c && find(c.name)) call = c;
        } else if (generic) {
          const g = await generic(result).catch(() => null);
          if (g) ({ call, check } = g);
        }
        const note = await record(entry, call, check);
        return note.undoable ? { id: note.id, label: note.label } : null;
      };
    },
    /** Строка журнала без отката: действие после «Да». */
    async journal(entry) {
      await record(entry, null);
    },
    list: async () => (await listUndo(who)).filter((x) => x.undoable),
    async run(id) {
      const c = await claimUndo(id, who);
      if (!c.ok) return { ok: false, reason: c.reason };
      const e = find(c.point.call.name);
      if (!e || c.point.scope !== scope) return { ok: false, reason: "gone" };
      try {
        if (c.point.check && !(await stillOurs(c.point.check, read)))
          return { ok: false, reason: "changed" };
        await invokeEntry(e, c.point.call.data);
        return { ok: true };
      } catch (err) {
        return { ok: false, reason: errorText(err) };
      }
    },
  };
}
