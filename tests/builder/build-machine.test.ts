import { describe, expect, it } from "vitest";
import {
  MAX_FIXES,
  MAX_PIECES,
  MAX_UNDO,
  accept,
  answerQuestions,
  cancelWork,
  newDraft,
  nextRequest,
  startEdit,
  undoEdit,
  type Draft,
} from "@/core/builder/build/machine";
import { salonSpec } from "./salon";

const now = new Date("2026-12-25T06:00:00.000Z");
const j = (v: unknown) => ({ text: JSON.stringify(v) });
const scenario = {
  name: "Заявка",
  steps: [
    { do: "command", value: "start" },
    { do: "press", value: "Записаться" },
    { do: "press_first" },
    { do: "send", value: "Асель" },
    { do: "send", value: "+77011234567", expect: "Спасибо", expect_owner: "Асель" },
  ],
};
const tests = { scenarios: [scenario] };

async function run(d: Draft, ...replies: Array<{ text: string; stop?: string }>) {
  for (const r of replies) d = await accept(d, r);
  return d;
}
const built = () =>
  run(newDraft("d1", now, "Салон"), j({ questions: [] }), j(salonSpec()), j(tests));
const farewell = (ru: string) => ({
  patch: { steps: { done: { type: "end", text: { ru, kk: "Рахмет!" } } } },
  scenarios: [
    { ...scenario, steps: [...scenario.steps.slice(0, 4), { ...scenario.steps[4], expect: ru }] },
  ],
});

describe("сборка бота", () => {
  it("вопросы (не больше четырёх), ответы попадают в запрос, бот готов после разговоров", async () => {
    let d = await run(
      newDraft("d1", now, "Салон красоты"),
      j({ questions: ["Цены?", " ", "Часы?", "Адрес?", "Kaspi?", "Лишний?"] }),
    );
    expect(d.phase).toBe("questions");
    expect(d.questions).toEqual(["Цены?", "Часы?", "Адрес?", "Kaspi?"]);
    expect(nextRequest(d)).toBeNull();
    d = answerQuestions(d, ["5000", "", "Абая 1"]);
    const req = nextRequest(d)!;
    expect(req.task).toBe("write");
    expect(req.messages[0]!.content).toContain("Салон красоты");
    expect(req.messages[0]!.content).toContain("Абая 1");
    expect(req.messages[0]!.content).not.toContain("Часы?");
    d = await run(d, j(salonSpec()));
    expect(d).toMatchObject({ phase: "working", built: null, work: { task: "tests" } });
    d = await run(d, j(tests));
    expect(d).toMatchObject({ phase: "ready", work: null, error: null });
    expect(d.results.every((r) => r.ok)).toBe(true);
  });

  it("ошибка описания уходит модели словами, исправление принимает правкой", async () => {
    const bad = salonSpec();
    (bad.steps.choose_service as { next: string }).next = "nowhere";
    let d = await run(newDraft("d1", now, "Салон"), j({ questions: [] }), j(bad));
    expect(d.work).toMatchObject({ task: "fix", fixes: 1 });
    expect(nextRequest(d)!.messages[0]!.content).toContain("nowhere");
    d = await run(
      d,
      j({ patch: { steps: { choose_service: salonSpec().steps.choose_service } }, scenarios: [] }),
      j(tests),
    );
    expect(d.phase).toBe("ready");
  });

  it("упавший разговор показывается модели с перепиской", async () => {
    const wrong = {
      scenarios: [{ name: "Привет", steps: [{ do: "command", value: "start", expect: "Алло" }] }],
    };
    const d = await run(
      newDraft("d1", now, "Салон"),
      j({ questions: [] }),
      j(salonSpec()),
      j(wrong),
    );
    const text = nextRequest(d)!.messages[0]!.content;
    expect(d.work!.task).toBe("fix");
    expect(text).toContain("нет «Алло»");
    expect(text).toContain("Записать вас?");
  });

  it("не исправила за отведённые попытки — честный провал, бота нет", async () => {
    let d = await run(newDraft("d1", now, "Салон"), j({ questions: [] }));
    for (let i = 0; i <= MAX_FIXES; i++) d = await run(d, { text: "не знаю" });
    expect(d).toMatchObject({ phase: "failed", error: "not_fixed", built: null });
    expect(nextRequest(d)).toBeNull();
  });

  it("длинный ответ склеивается из кусков, бесконечный обрывается", async () => {
    const full = JSON.stringify(salonSpec());
    let d = await run(newDraft("d1", now, "Салон"), j({ questions: [] }), {
      text: full.slice(0, 700),
      stop: "max_tokens",
    });
    const req = nextRequest(d)!;
    expect(req.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(req.messages[1]!.content).toBe(full.slice(0, 700));
    d = await run(d, { text: full.slice(700) }, j(tests));
    expect(d.phase).toBe("ready");

    d = await run(newDraft("d1", now, "Салон"), j({ questions: [] }));
    for (let i = 0; i < MAX_PIECES; i++) d = await run(d, { text: "{", stop: "max_tokens" });
    expect(d).toMatchObject({ phase: "failed", error: "too_long" });
  });

  it("отказ модели — провал без повторов", async () => {
    const d = await run(newDraft("d1", now, "Салон"), { text: "", stop: "refusal" });
    expect(d).toMatchObject({ phase: "failed", error: "refused" });
  });
});

describe("правка словами", () => {
  it("применяется после проверки и отменяется одним нажатием", async () => {
    const first = await built();
    let d = startEdit(first, "Попрощайся теплее");
    expect(nextRequest(d)!.messages[0]!.content).toContain("Попрощайся теплее");
    d = await run(d, j(farewell("До встречи!")));
    expect(d.phase).toBe("ready");
    expect(d.built!.spec.steps.done).toMatchObject({ text: { ru: "До встречи!" } });
    const back = await undoEdit(d);
    expect(back.built).toEqual(first.built);
    expect(back.results.every((r) => r.ok)).toBe(true);
    expect(back.undo).toEqual([]);
  });

  it("правка, сломавшая прежний разговор, не применяется", async () => {
    const first = await built();
    let d = startEdit(first, "Убери прощание");
    const breaks = { patch: farewell("Пока").patch, scenarios: [] };
    d = await run(d, j(breaks));
    expect(d.work).toMatchObject({ task: "fix", instruction: "Убери прощание" });
    expect(d.built).toEqual(first.built);
    for (let i = 0; i < MAX_FIXES; i++) d = await run(d, j({ patch: {}, scenarios: [] }));
    expect(d).toMatchObject({ phase: "ready", error: "not_fixed", undo: [] });
    expect(d.built).toEqual(first.built);
  });

  it("удалить все разговоры и так пройти проверку нельзя", async () => {
    let d = startEdit(await built(), "Поменяй прощание");
    d = await run(
      d,
      j({ patch: farewell("Пока").patch, scenarios: [{ name: "Заявка", steps: null }] }),
    );
    expect(d.phase).toBe("working");
    expect(d.work!.task).toBe("tests");
  });

  it("отмен хранится не больше предела; брошенная правка бота не меняет", async () => {
    let d = await built();
    for (let i = 0; i <= MAX_UNDO; i++)
      d = await run(startEdit(d, `правка ${i}`), j(farewell(`Пока ${i}`)));
    expect(d.undo.map((u) => u.instruction)).toEqual([1, 2, 3, 4, 5].map((i) => `правка ${i}`));
    const c = cancelWork(startEdit(d, "ещё"))!;
    expect(c).toMatchObject({ phase: "ready", work: null });
    expect(c.built).toEqual(d.built);
    expect(cancelWork(newDraft("x", now, "y"))).toBeNull();
  });
});
