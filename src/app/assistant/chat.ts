import { cleanBlock, type AnswerBlock } from "@/core/assistant/agent/blocks";

/**
 * Разговор с помощником на сервере (план развития, шаг 4): виден с любого
 * устройства и вкладки. Хранится одной строкой настроек на человека, поэтому
 * перед записью и после чтения всё проверяется и обрезается здесь: окно
 * получает только то, что умеет нарисовать, а ссылки — только своей панели.
 */

export const CHAT_KEEP = 40;
export const CHAT_TEXT_MAX = 8000;
const UNDO_MAX = 10;
const SHORT = 400;
const KINDS = new Set(["money", "broadcast", "delete", "requisites"]);

export type ChatMsg = {
  role: "user" | "assistant";
  text: string;
  yes?: { id: string; kind: "money" | "broadcast" | "delete" | "requisites"; summary: string };
  undo?: { id: string; label: string }[];
  blocks?: AnswerBlock[];
  note?: "error";
};

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const short = (v: unknown, max = SHORT) => (typeof v === "string" ? v.slice(0, max) : "");

/** Проверенный разговор: последние 40 реплик, лишнее и чужое отброшено. */
export function cleanChat(raw: unknown, scope: "admin" | "operator"): ChatMsg[] {
  if (!Array.isArray(raw)) return [];
  const out: ChatMsg[] = [];
  for (const r of raw.slice(-CHAT_KEEP)) {
    const m = obj(r);
    if (m.role !== "user" && m.role !== "assistant") continue;
    const text = short(m.text, CHAT_TEXT_MAX);
    const msg: ChatMsg = { role: m.role, text };
    const yes = obj(m.yes);
    if (typeof yes.id === "string" && yes.id && KINDS.has(String(yes.kind)))
      msg.yes = {
        id: short(yes.id, 120),
        kind: yes.kind as NonNullable<ChatMsg["yes"]>["kind"],
        summary: short(yes.summary),
      };
    if (Array.isArray(m.undo)) {
      const undo = m.undo
        .map(obj)
        .filter((u) => typeof u.id === "string" && u.id)
        .slice(0, UNDO_MAX)
        .map((u) => ({ id: short(u.id, 120), label: short(u.label) }));
      if (undo.length) msg.undo = undo;
    }
    if (Array.isArray(m.blocks)) {
      const blocks = m.blocks
        .map((b) => cleanBlock(b, scope))
        .filter((b): b is AnswerBlock => !("error" in b))
        .slice(0, 4);
      if (blocks.length) msg.blocks = blocks;
    }
    if (m.note === "error") msg.note = "error";
    if (text || msg.blocks || msg.yes) out.push(msg);
  }
  return out;
}
