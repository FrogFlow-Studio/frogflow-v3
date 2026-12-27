import { describe, expect, it } from "vitest";
import { blanks, removeStep } from "@/core/builder/build/edit";
import { hardIssues } from "@/core/builder/build/issues";
import { addStep, PALETTE, STEP_KINDS, type StepKind } from "@/core/builder/build/palette";
import { runChecks } from "@/core/builder/build/scenarios";
import { removeButton } from "@/core/builder/build/buttons";
import { templateSpec } from "@/core/builder/build/templates";
import { varsBefore } from "@/core/builder/build/vars";
import { walkScenarios } from "@/core/builder/build/walk";
import { checkSpec } from "@/core/builder/check";
import type { BotSpec } from "@/core/builder/spec";

const NOW = "2026-12-25T06:00:00.000Z";
const o = { utcOffset: "+05:00" };
const blank = (locale: "ru" | "kk" | "en" | "uz" = "ru") =>
  templateSpec("blank", { locale, name: "Мой бот", utcOffset: "+05:00" });

/** Добавляет шаги один за другим на выход «новая кнопка», потом на «дальше» каждого. */
function chain(spec: BotSpec, kinds: StepKind[]): { spec: BotSpec; ids: string[] } {
  let [cur, at, slot] = [spec, spec.start, "button:new"];
  const ids: string[] = [];
  for (const kind of kinds) {
    const r = addStep(cur, at, slot, kind, o);
    if (!r) throw new Error(`не добавился ${kind}`);
    cur = r.spec;
    ids.push(r.id);
    at = r.last;
    slot = r.lastSlot;
  }
  return { spec: cur, ids };
}

async function checks(spec: BotSpec) {
  const scenarios = await walkScenarios(spec, NOW);
  const { results } = await runChecks(spec, scenarios, NOW);
  return results.flatMap((r, i) => (r.ok ? [] : [`${scenarios[i]!.name}: ${JSON.stringify(r)}`]));
}

const NEEDS: Partial<Record<StepKind, StepKind[]>> = {
  branch: ["ask"],
  review: ["ask"],
  unremind: ["remind"],
  change: ["save", "find"],
  drop: ["save", "find"],
};

describe("собрать бота с нуля руками", () => {
  it("в списке есть все виды шагов и все блоки, каждый один раз", () => {
    const all = Object.values(PALETTE).flat();
    expect(new Set(all).size).toBe(all.length);
    expect([...all].sort()).toEqual([...STEP_KINDS].sort());
  });

  for (const kind of STEP_KINDS)
    it(`«${kind}» добавляется в пустой лист, бот проходит проверки`, async () => {
      for (const locale of ["ru", "en"] as const) {
        const { spec } = chain(blank(locale), [...(NEEDS[kind] ?? []), kind]);
        expect(hardIssues(spec)).toEqual([]);
        expect(checkSpec(spec)).toMatchObject({ ok: true });
        expect(await checks(spec)).toEqual([]);
      }
    });

  it("шаг встаёт и на обычный выход, прежнее продолжение идёт за ним", () => {
    const { spec, ids } = chain(blank(), ["ask", "phone"]);
    for (const kind of STEP_KINDS) {
      const r = addStep(spec, ids[0]!, "next", kind, o);
      if (["unremind", "change", "drop"].includes(kind)) {
        expect(r).toBeNull();
        continue;
      }
      expect(r!.spec.steps[ids[0]!], kind).not.toMatchObject({ next: ids[1] });
      expect(hardIssues(r!.spec), kind).toEqual([]);
      const ends = kind === "handoff" || kind === "end";
      expect(checkSpec(r!.spec).ok, kind).toBe(!ends);
    }
  });

  it("развилке нужен ответ, а отмене напоминания — напоминание", () => {
    const spec = blank();
    expect(addStep(spec, "hello", "button:new", "branch", o)).not.toBeNull();
    expect(addStep(spec, "hello", "button:new", "unremind", o)).toBeNull();
  });

  it("новый шаг ведёт клиента обратно в меню, а не в тупик", () => {
    const r = addStep(blank(), "hello", "button:new", "message", o)!;
    expect(r.spec.steps[r.id]).toMatchObject({ type: "message", next: "hello" });
    // «Написать человеку» остаётся последней кнопкой меню.
    expect(r.spec.steps.hello).toMatchObject({ buttons: [{ go: r.id }, { go: "human" }] });
  });

  it("убрали единственную кнопку приветствия: бот не ходит по кругу", async () => {
    for (const spec of [
      removeButton(blank(), "hello", 0)!,
      removeStep(blank(), "human")!,
      addStep(removeButton(blank(), "hello", 0)!, "hello", "next", "message", o)!.spec,
    ]) {
      expect(hardIssues(spec)).toEqual([]);
      expect(await checks(spec)).toEqual([]);
    }
  });

  it("места, оплата и билет собираются в одну цепочку: оплата подтверждает места", async () => {
    const { spec } = chain(blank(), ["ask", "phone", "seats", "ticket", "save", "notify_owner"]);
    expect(checkSpec(spec)).toMatchObject({ ok: true });
    const blocks = Object.values(spec.steps).flatMap((s) => (s.type === "block" ? [s.block] : []));
    expect(blocks.sort()).toEqual([
      "pay.transfer",
      "seats.confirm",
      "seats.pick",
      "seats.release",
      "ticket.issue",
    ]);
    // После оплаты билет платный, а не «бесплатный».
    const ticket = Object.values(spec.steps).find(
      (s) => s.type === "block" && s.block === "ticket.issue",
    );
    expect(ticket).not.toMatchObject({ params: { free: true } });
    expect(await checks(spec)).toEqual([]);
  });

  it("запись, анкета, таблица и напоминание: таблица и записка сами берут ответы", async () => {
    const { spec } = chain(blank(), ["booking", "ask", "phone", "save", "notify_owner", "remind"]);
    const save = Object.values(spec.steps).find((s) => s.type === "save")!;
    const values = Object.values((save as { values: Record<string, string> }).values);
    expect(values).toEqual(
      expect.arrayContaining(["{booking.date}", "{booking.time}", "{answer_1}", "{phone_1}"]),
    );
    expect(await checks(spec)).toEqual([]);
  });

  it("две оплаты: у каждой своё «после оплаты», убрали одну — другая работает", async () => {
    const a = chain(blank(), ["transfer"]);
    const b = chain(a.spec, ["stars"]);
    const paid = (id: string) =>
      (b.spec.steps[id] as unknown as { params: { onPaid: string } }).params.onPaid;
    expect(paid(a.ids[0]!)).not.toBe(paid(b.ids[0]!));
    expect(checkSpec(b.spec)).toMatchObject({ ok: true });
    const one = removeStep(b.spec, a.ids[0]!)!;
    expect(one.payments).toMatchObject({ onPaid: paid(b.ids[0]!) });
    expect(hardIssues(one)).toEqual([]);
    const none = removeStep(one, b.ids[0]!)!;
    expect(none.payments).toBeUndefined();
  });

  it("незаполненное видно, и его можно найти", () => {
    const { spec, ids } = chain(blank(), ["access"]);
    expect(blanks(spec).steps).toEqual(expect.arrayContaining(["hello", ...ids]));
  });

  it("ответы доступны только дальше по разговору", () => {
    const { spec, ids } = chain(blank(), ["ask", "booking", "message"]);
    const refs = (id: string) =>
      varsBefore(spec, id)
        .map((v) => v.ref)
        .filter((r) => !r.startsWith("now."));
    expect(refs("hello")).toEqual(["user.name"]);
    expect(refs(ids[0]!)).toEqual(["user.name"]);
    expect(refs(ids[2]!)).toEqual(
      expect.arrayContaining(["user.name", "answer_1", "booking.date", "booking.time"]),
    );
  });
});
