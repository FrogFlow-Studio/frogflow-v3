import type { BotSpec } from "../spec";
import { setLink, stepLinks, stepOrder, tidyPayments } from "./edit";

/**
 * Схема бота картой: шаги колонками по удалённости от начала, стрелки — выходы шагов. Место, куда
 * владелец перетащил шаг, лежит в описании (spec.map): бот его не читает, клиент не видит.
 */
export const NODE_W = 168;
export const NODE_H = 52;
const COL = 232;
const ROW = 76;

export interface MapNode {
  id: string;
  x: number;
  y: number;
  /** Колонка: сколько шагов от начала; недостижимые — в последней. */
  level: number;
  lost: boolean;
}

export interface MapEdge {
  from: string;
  slot: string;
  to: string;
}

export function mapLayout(
  spec: BotSpec,
  moved: Record<string, { x: number; y: number }> = spec.map ?? {},
): { nodes: MapNode[]; edges: MapEdge[]; width: number; height: number } {
  const order = stepOrder(spec);
  const deepest = Math.max(0, ...order.map((o) => o.depth ?? 0));
  const perLevel = new Map<number, number>();
  const nodes = order.map(({ id, depth }) => {
    const level = depth ?? deepest + 1;
    const row = perLevel.get(level) ?? 0;
    perLevel.set(level, row + 1);
    const at = moved[id] ?? { x: 16 + level * COL, y: 16 + row * ROW };
    return { id, x: at.x, y: at.y, level, lost: depth === null };
  });
  const edges = order.flatMap(({ id }) =>
    stepLinks(spec.steps[id]!).flatMap((l) =>
      l.to && Object.hasOwn(spec.steps, l.to) ? [{ from: id, slot: l.slot, to: l.to }] : [],
    ),
  );
  return {
    nodes,
    edges,
    width: Math.max(...nodes.map((n) => n.x + NODE_W)) + 16,
    height: Math.max(...nodes.map((n) => n.y + NODE_H)) + 16,
  };
}

/** Протянуть выход slot шага from к шагу to. null — такого выхода нет или шага нет. */
export function connect(spec: BotSpec, from: string, slot: string, to: string): BotSpec | null {
  const step = spec.steps[from];
  if (!step || !Object.hasOwn(spec.steps, to) || from === to) return null;
  if (!stepLinks(step).some((l) => l.slot === slot)) return null;
  return tidyPayments({
    ...spec,
    steps: { ...spec.steps, [from]: setLink(step, slot, to) },
  });
}

/** Шаг под точкой карты: куда отпустили стрелку. */
export function nodeAt(nodes: MapNode[], x: number, y: number): string | null {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i]!;
    if (x >= n.x && x <= n.x + NODE_W && y >= n.y && y <= n.y + NODE_H) return n.id;
  }
  return null;
}
