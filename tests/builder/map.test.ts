import { describe, expect, it } from "vitest";
import { connect, mapLayout, NODE_H, NODE_W, nodeAt } from "@/core/builder/build/map";
import { templateSpec } from "@/core/builder/build/templates";
import { checkSpec } from "@/core/builder/check";

const spec = () => templateSpec("tickets", { locale: "ru", name: "Клуб", utcOffset: "+05:00" });

describe("схема бота картой", () => {
  it("начало в первой колонке, каждый выход — стрелка", () => {
    const s = spec();
    const { nodes, edges } = mapLayout(s);
    expect(nodes[0]).toMatchObject({ id: "hello", level: 0, lost: false });
    expect(nodes).toHaveLength(Object.keys(s.steps).length);
    expect(edges).toContainEqual({ from: "hello", slot: "button:0", to: "event" });
    expect(edges).toContainEqual({ from: "event", slot: "next", to: "about" });
    // Шаги в одной колонке не накладываются.
    const spots = nodes.map((n) => `${n.x}:${n.y}`);
    expect(new Set(spots).size).toBe(spots.length);
  });

  it("сдвинутый мышкой шаг стоит там, где его оставили", () => {
    const { nodes } = mapLayout(spec(), { about: { x: 500, y: 300 } });
    expect(nodes.find((n) => n.id === "about")).toMatchObject({ x: 500, y: 300 });
  });

  it("стрелка, протянутая к другому шагу, меняет выход и описание остаётся верным", () => {
    const s = spec();
    const out = connect(s, "hello", "button:2", "place");
    expect(out?.steps.hello).toMatchObject({ buttons: [{}, {}, { go: "place" }] });
    expect(checkSpec(out)).toMatchObject({ ok: true });
    expect(s.steps.hello).toMatchObject({ buttons: [{}, {}, { go: "human" }] });
  });

  it("нельзя протянуть несуществующий выход, к несуществующему шагу или к самому себе", () => {
    const s = spec();
    expect(connect(s, "hello", "else", "human")).toBeNull();
    expect(connect(s, "hello", "button:0", "nope")).toBeNull();
    expect(connect(s, "event", "next", "event")).toBeNull();
  });

  it("находит шаг под точкой, куда отпустили стрелку", () => {
    const { nodes } = mapLayout(spec());
    const n = nodes[2]!;
    expect(nodeAt(nodes, n.x + NODE_W / 2, n.y + NODE_H / 2)).toBe(n.id);
    expect(nodeAt(nodes, -100, -100)).toBeNull();
  });
});
