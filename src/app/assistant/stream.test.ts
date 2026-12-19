import { describe, expect, it } from "vitest";
import { addStep } from "./window";
import { assistantStream, readAssistantStream } from "./stream";

/** Поток ответа помощника между сервером и окном (шаг 1 развития, Яков 19.12). */
describe("поток ответа помощника", () => {
  it("события по порядку, итог в конце", async () => {
    const stream = assistantStream(async (on) => {
      on({ type: "step", kind: "read" });
      on({ type: "text", delta: "Готово" });
      return { kind: "reply" as const };
    }, null);
    const seen: unknown[] = [];
    expect(await readAssistantStream(stream, (e) => seen.push(e))).toEqual({ kind: "reply" });
    expect(seen).toEqual([
      { type: "step", kind: "read" },
      { type: "text", delta: "Готово" },
    ]);
  });

  it("сбой хода — итог «не получилось», поток закрывается", async () => {
    const stream = assistantStream(
      async () => {
        throw new Error("сбой");
      },
      { kind: "failed" as const },
    );
    expect(await readAssistantStream(stream, () => undefined)).toEqual({ kind: "failed" });
  });

  it("окно закрыли — ход доводится до конца", async () => {
    let finished = false;
    const stream = assistantStream(async (on) => {
      await new Promise((r) => setTimeout(r, 10));
      on({ type: "step", kind: "write" });
      finished = true;
      return "ok";
    }, "failed");
    await stream.cancel();
    await new Promise((r) => setTimeout(r, 30));
    expect(finished).toBe(true);
  });

  it("одинаковые шаги подряд сливаются, шаг сбрасывает вступление", () => {
    let live = { steps: [], text: "Сейчас посмотрю" } as Parameters<typeof addStep>[0];
    live = addStep(live, "read");
    live = addStep(live, "read");
    live = addStep(live, "write");
    expect(live).toEqual({
      steps: [
        { kind: "read", n: 2 },
        { kind: "write", n: 1 },
      ],
      text: "",
    });
  });
});
