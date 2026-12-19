import type { CatalogEntry } from "@/core/assistant/agent/catalog-types";
import { RECIPES } from "@/core/assistant/agent/recipes";
import { errorText, sectionOf, type UndoDeps } from "@/core/assistant/agent/run";
import { claimUndo, listUndo, recordUndo } from "@/core/assistant/agent/undo.server";
import { invokeEntry } from "./invoke.server";

/**
 * Откат помощника для одного человека: снимки и восстановление идут теми же
 * функциями панели под его сессией, точки отката — только его (who).
 */
export function undoDeps(
  who: string,
  scope: "admin" | "operator",
  catalog: CatalogEntry[],
): UndoDeps {
  const find = (name: string) => catalog.find((e) => e.name === name);
  const read = async (name: string, data?: unknown) => {
    const e = find(name);
    if (!e || e.method !== "GET") throw new Error(`assistant undo: нет чтения ${name}`);
    return invokeEntry(e, data);
  };
  return {
    async prepare(entry, data) {
      const recipe = RECIPES[entry.name];
      if (!recipe) return null;
      const after = await recipe((data ?? {}) as Record<string, unknown>, read);
      if (!after) return null;
      return async (result) => {
        const call = await after(result);
        if (!call || !find(call.name)) return null;
        const label = `${sectionOf(entry)} · ${entry.name}`;
        const id = await recordUndo({ who, scope, label, call });
        return { id, label };
      };
    },
    list: () => listUndo(who),
    async run(id) {
      const c = await claimUndo(id, who);
      if (!c.ok) return { ok: false, reason: c.reason };
      const e = find(c.point.call.name);
      if (!e || c.point.scope !== scope) return { ok: false, reason: "gone" };
      try {
        await invokeEntry(e, c.point.call.data);
        return { ok: true };
      } catch (err) {
        return { ok: false, reason: errorText(err) };
      }
    },
  };
}
