import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { stepLinks } from "@/core/builder/build/edit";
import { connect, mapLayout, NODE_H, NODE_W, nodeAt } from "@/core/builder/build/map";
import type { BotSpec } from "@/core/builder/spec";
import { Card } from "@/app/ui";
import { stepKind, stepTitle } from "./labels";
import { slotLabel } from "./scheme";
import type { Screen } from "./shared";

type Drag =
  | { kind: "node"; id: string; dx: number; dy: number }
  | { kind: "link"; from: string; slot: string; x: number; y: number };

/**
 * Карта бота: шаги можно двигать мышкой, а связь тянуть от точки выхода к другому шагу. Та же
 * правка, что выбор шага в списке справа: проверки и сохранение общие.
 */
export function SchemeMap({
  s,
  spec,
  selected,
  onSelect,
  onChange,
}: {
  s: Screen;
  spec: BotSpec;
  selected: string | null;
  onSelect: (id: string) => void;
  onChange: (next: BotSpec | null) => void;
}) {
  const [moved, setMoved] = useState<Record<string, { x: number; y: number }>>({});
  const [drag, setDrag] = useState<Drag | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const layout = useMemo(() => mapLayout(spec, moved), [spec, moved]);
  const at = new Map(layout.nodes.map((n) => [n.id, n]));

  const point = (e: ReactPointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const outs = (id: string) => stepLinks(spec.steps[id]!);
  const dotY = (id: string, i: number, n: number) => at.get(id)!.y + ((i + 1) * NODE_H) / (n + 1);

  return (
    <Card title={s.t("builder.map")}>
      <p className="mb-2 text-xs text-muted">{s.t("builder.mapHint")}</p>
      <div className="overflow-auto rounded-md border border-line bg-surface-2">
        <svg
          ref={svg}
          width={layout.width}
          height={layout.height}
          role="img"
          aria-label={s.t("builder.map")}
          className="touch-none select-none"
          onPointerMove={(e) => {
            if (!drag) return;
            const p = point(e);
            if (drag.kind === "node")
              setMoved((m) => ({
                ...m,
                [drag.id]: { x: Math.max(0, p.x - drag.dx), y: Math.max(0, p.y - drag.dy) },
              }));
            else setDrag({ ...drag, x: p.x, y: p.y });
          }}
          onPointerUp={(e) => {
            if (drag?.kind === "link") {
              const p = point(e);
              const to = nodeAt(layout.nodes, p.x, p.y);
              if (to) onChange(connect(spec, drag.from, drag.slot, to));
            }
            setDrag(null);
          }}
          onPointerLeave={() => setDrag(null)}
        >
          <defs>
            <marker
              id="ff-arrow"
              viewBox="0 0 8 8"
              refX="7"
              refY="4"
              markerWidth="7"
              markerHeight="7"
              orient="auto"
            >
              <path d="M0,0 L8,4 L0,8 z" fill="currentColor" className="text-muted" />
            </marker>
          </defs>
          {layout.edges.map((e) => {
            const a = at.get(e.from)!;
            const b = at.get(e.to)!;
            const links = outs(e.from);
            const i = links.findIndex((l) => l.slot === e.slot);
            const x1 = a.x + NODE_W;
            const y1 = dotY(e.from, i, links.length);
            const x2 = b.x;
            const y2 = b.y + NODE_H / 2;
            const bend = Math.max(40, Math.abs(x2 - x1) / 2);
            return (
              <path
                key={`${e.from}:${e.slot}`}
                d={`M${x1},${y1} C${x1 + bend},${y1} ${x2 - bend},${y2} ${x2},${y2}`}
                fill="none"
                stroke="currentColor"
                strokeWidth={e.from === selected ? 2 : 1}
                className={e.from === selected ? "text-accent" : "text-muted"}
                markerEnd="url(#ff-arrow)"
              />
            );
          })}
          {drag?.kind === "link" && (
            <line
              x1={at.get(drag.from)!.x + NODE_W}
              y1={dotY(
                drag.from,
                outs(drag.from).findIndex((l) => l.slot === drag.slot),
                outs(drag.from).length,
              )}
              x2={drag.x}
              y2={drag.y}
              stroke="currentColor"
              strokeDasharray="4 3"
              className="text-accent"
            />
          )}
          {layout.nodes.map((n) => {
            const step = spec.steps[n.id]!;
            const on = n.id === selected;
            const links = outs(n.id);
            return (
              <g key={n.id}>
                <rect
                  x={n.x}
                  y={n.y}
                  width={NODE_W}
                  height={NODE_H}
                  rx={8}
                  className={`cursor-grab ${on ? "fill-accent/10 stroke-accent" : n.lost ? "fill-surface stroke-danger" : "fill-surface stroke-line"}`}
                  strokeWidth={on ? 2 : 1}
                  onPointerDown={(e) => {
                    const p = point(e);
                    onSelect(n.id);
                    setDrag({ kind: "node", id: n.id, dx: p.x - n.x, dy: p.y - n.y });
                  }}
                />
                <text
                  x={n.x + 10}
                  y={n.y + 18}
                  className="pointer-events-none fill-muted text-[10px] uppercase"
                >
                  {stepKind(s.t, step)}
                  {n.id === spec.start ? ` · ${s.t("builder.startMark")}` : ""}
                </text>
                <text
                  x={n.x + 10}
                  y={n.y + 36}
                  className="pointer-events-none fill-current text-xs"
                >
                  {cut(stepTitle(s.t, spec, n.id, s.locale), 24)}
                </text>
                {links.map((l, i) => (
                  <circle
                    key={l.slot}
                    cx={n.x + NODE_W}
                    cy={dotY(n.id, i, links.length)}
                    r={6}
                    className={`cursor-crosshair ${l.to ? "fill-accent" : "fill-surface stroke-accent"}`}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      const p = point(e);
                      onSelect(n.id);
                      setDrag({ kind: "link", from: n.id, slot: l.slot, x: p.x, y: p.y });
                    }}
                  >
                    <title>{slotLabel(s, spec, step, l.slot)}</title>
                  </circle>
                ))}
              </g>
            );
          })}
        </svg>
      </div>
    </Card>
  );
}

const cut = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
