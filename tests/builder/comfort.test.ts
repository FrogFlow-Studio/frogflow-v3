import { describe, expect, it } from "vitest";
import { checkSpec } from "@/core/builder/check";
import { branchOf, Clip, pasteClip, takeClip } from "@/core/builder/build/copy";
import { compareSpecs, isSame } from "@/core/builder/build/compare";
import { diffSpec, removeStep, stepLinks } from "@/core/builder/build/edit";
import { record, redo, startHistory, undo } from "@/core/builder/build/history";
import { newDraft, type Draft } from "@/core/builder/build/machine";
import { hardIssues } from "@/core/builder/build/issues";
import { manualEdit } from "@/core/builder/build/manual";
import { bareSpec, dropOrphans, searchSteps, setNote, setSpot } from "@/core/builder/build/notes";
import { addStep } from "@/core/builder/build/palette";
import { setText } from "@/core/builder/build/screen";
import { templateSpec, TEMPLATE_IDS, type TemplateId } from "@/core/builder/build/templates";
import { phoneSession } from "@/core/builder/sim/phone";
import { simChat } from "@/core/builder/sim/chat";
import type { BotSpec } from "@/core/builder/spec";

const make = (id: TemplateId = "requests", locale: "ru" | "kk" = "ru"): BotSpec =>
  templateSpec(id, { locale, name: "Проба", utcOffset: "+05:00" });
const type = (s: BotSpec, text: string) => setText(s, s.start, "ru", text)!;

describe("отмена и повтор", () => {
  it("набор текста подряд отменяется целиком, после паузы — по частям", () => {
    const s = make();
    let h = startHistory(s);
    h = record(h, type(s, "П"), 1000);
    h = record(h, type(s, "Пр"), 1200);
    h = record(h, type(s, "Привет"), 1400);
    h = record(h, type(s, "Привет!"), 9000);
    expect(h.past).toHaveLength(2);
    h = undo(h);
    expect(h.now).toEqual(type(s, "Привет"));
    h = undo(h);
    expect(h.now).toBe(s);
    expect(undo(h)).toBe(h);
    h = redo(redo(h));
    expect(h.now).toEqual(type(s, "Привет!"));
    expect(redo(h)).toBe(h);
  });
  it("новая правка после отмены забывает отменённое, пустая ничего не пишет", () => {
    const s = make();
    let h = record(startHistory(s), type(s, "А"), 0);
    h = undo(h);
    h = record(h, type(s, "Б"), 5);
    expect(h.future).toEqual([]);
    expect(record(h, structuredClone(h.now), 6)).toBe(h);
  });
  it("удаление шага не склеивается с набором", () => {
    const s = make();
    const typed = record(startHistory(s), type(s, "А"), 0);
    const id = Object.keys(s.steps).find((x) => s.steps[x]!.type === "ask")!;
    expect(record(typed, removeStep(typed.now, id)!, 1).past).toHaveLength(2);
  });
});

describe("названия, заметки, поиск", () => {
  it("название и заметка живут в описании и не мешают боту", () => {
    const s = setNote(make(), "hello", { name: "Вход", text: "спросить у Анны" })!;
    expect(checkSpec(s).ok).toBe(true);
    expect(diffSpec(make(), s)).toEqual({
      notes: { hello: { name: "Вход", text: "спросить у Анны" } },
    });
    expect(bareSpec(s)).toEqual(make());
    expect(setNote(s, "hello", { name: "", text: " " })).toEqual(make());
  });
  it("место на карте запоминается и сбрасывается", () => {
    const s = setSpot(make(), "hello", { x: 100.4, y: -5 })!;
    expect(s.map).toEqual({ hello: { x: 100, y: 0 } });
    expect(checkSpec(s).ok).toBe(true);
    expect(setSpot(s, null)).toEqual(make());
  });
  it("у убранного шага пометок не остаётся", () => {
    const s = make();
    const id = Object.keys(s.steps).find((x) => s.steps[x]!.type === "ask")!;
    const noted = setSpot(setNote(s, id, { name: "Вопрос" })!, id, { x: 1, y: 1 })!;
    const out = dropOrphans(removeStep(noted, id)!);
    expect(out.notes).toBeUndefined();
    expect(out.map).toBeUndefined();
  });
  it("ищет по тексту, кнопкам и названию, без разницы в буквах", () => {
    const s = setNote(make(), "hello", { name: "Тёплый вход" })!;
    expect(searchSteps(s, "теплый")).toEqual([{ id: "hello", part: "Тёплый вход" }]);
    expect(searchSteps(s, "ОСТАВИТЬ ЗАЯВКУ").map((f) => f.id)).toContain("hello");
    expect(searchSteps(s, "нет такого")).toEqual([]);
    expect(searchSteps(s, "  ")).toEqual([]);
  });
});

const HERE = { from: "d1", shop: "s1" };
describe("копия шага и ветки", () => {
  const clip = (s: BotSpec, id: string, branch: boolean) =>
    takeClip(s, id, { branch, ...HERE, title: "Копия" })!;

  it("копия вопроса не затирает ответ на первый", async () => {
    const s = make();
    const id = Object.keys(s.steps).find((x) => s.steps[x]!.type === "ask")!;
    const was = s.steps[id] as { saveAs: string };
    const out = pasteClip(s, clip(s, id, false), id, "next", HERE)!;
    expect(hardIssues(out.spec)).toEqual([]);
    const copy = out.spec.steps[out.id] as { saveAs: string; next: string };
    expect(copy.saveAs).not.toBe(was.saveAs);
    expect(copy.next).toBe((s.steps[id] as { next: string }).next);
    expect((out.spec.steps[id] as { next: string }).next).toBe(out.id);
    expect(s).toEqual(make());
  });

  it("ветка берёт только свои шаги и вставляется целиком под новую кнопку", () => {
    for (const t of TEMPLATE_IDS) {
      const s = make(t);
      for (const id of Object.keys(s.steps)) {
        if (id === s.start || s.steps[id]!.type === "end") continue;
        // Итог анкеты без вопросов перед ним схема не примет: это скажет строка сохранения.
        if (s.steps[id]!.type === "review") continue;
        const c = clip(s, id, true);
        expect(Clip.safeParse(JSON.parse(JSON.stringify(c))).success).toBe(true);
        const out = pasteClip(s, c, s.start, "button:new", HERE);
        if (!out) continue;
        expect(hardIssues(out.spec), `${t}/${id}`).toEqual([]);
        expect(Object.keys(out.spec.steps).length).toBeGreaterThanOrEqual(
          Object.keys(s.steps).length + branchOf(s, id).length,
        );
      }
    }
  });

  it("в другого бота ветка приходит с таблицами, на его языках и без чужих файлов", () => {
    const from = make("booking", "kk");
    const target = make("blank");
    const there = { from: "d2", shop: "s2" };
    for (const [id, step] of Object.entries(from.steps)) {
      if (id === from.start || step.type === "end") continue;
      const out = pasteClip(target, clip(from, id, true), target.start, "button:new", there)!;
      expect(hardIssues(out.spec), id).toEqual([]);
    }
    const pic: BotSpec = {
      ...from,
      steps: {
        ...from.steps,
        hello: {
          ...from.steps.hello!,
          media: { kind: "photo", url: "upload://file/x.png" },
        } as BotSpec["steps"][string],
      },
    };
    const c = clip(pic, "hello", false);
    const out = pasteClip(target, c, target.start, "button:new", there)!;
    expect(out.spec.steps[out.id]).not.toHaveProperty("media");
  });
});

describe("сравнение версий", () => {
  it("показывает добавленное, убранное и чем изменился шаг", () => {
    const s = make();
    expect(isSame(compareSpecs(s, setNote(s, "hello", { name: "Вход" })!))).toBe(true);
    const text = compareSpecs(s, type(s, "Другой текст"));
    expect(text.changed).toEqual([{ id: "hello", what: ["text"] }]);
    const more = addStep(s, "hello", "button:new", "message", { utcOffset: "+05:00" })!;
    const d = compareSpecs(s, more.spec);
    expect(d.added).toContain(more.id);
    expect(d.changed[0]).toMatchObject({ id: "hello" });
    expect(d.changed[0]!.what).toContain("buttons");
    expect(compareSpecs(more.spec, s).removed).toContain(more.id);
  });
  it("порядок ключей из базы изменением не считает", () => {
    const s = make("shop");
    const turn = (v: unknown): unknown =>
      Array.isArray(v)
        ? v.map(turn)
        : typeof v === "object" && v
          ? Object.fromEntries(
              Object.entries(v)
                .reverse()
                .map(([k, x]) => [k, turn(x)]),
            )
          : v;
    expect(isSame(compareSpecs(s, turn(s) as BotSpec))).toBe(true);
  });
  it("сменился только переход", () => {
    const s = make("tickets");
    const id = Object.keys(s.steps).find(
      (x) =>
        s.steps[x]!.type === "message" &&
        stepLinks(s.steps[x]!).some((l) => l.slot === "next" && l.to),
    )!;
    const next = {
      ...s,
      steps: { ...s.steps, [id]: { ...s.steps[id]!, next: s.start } },
    } as BotSpec;
    expect(compareSpecs(s, next).changed).toEqual([{ id, what: ["links"] }]);
  });
});

describe("правки руками подряд", () => {
  it("за десять минут отменяются вместе, позже — отдельно", async () => {
    const s = make("survey");
    let d: Draft = {
      ...newDraft("d", new Date("2026-12-26T10:00:00Z"), ""),
      phase: "ready",
      work: null,
      built: { spec: s, scenarios: [], auto: true },
    };
    const edit = async (text: string, at: string) => {
      const r = await manualEdit(
        d,
        diffSpec(d.built!.spec, type(d.built!.spec, text)),
        new Date(at),
      );
      if (!r.ok) throw new Error("не сохранилось");
      d = r.draft;
    };
    await edit("А", "2026-12-26T10:00:00Z");
    await edit("Б", "2026-12-26T10:05:00Z");
    expect(d.undo).toHaveLength(1);
    expect(d.undo[0]!.spec).toEqual(s);
    await edit("В", "2026-12-26T10:20:00Z");
    expect(d.undo).toHaveLength(2);
  });
});

describe("проба с выбранного шага", () => {
  it("начинает с этого шага, а прежние ответы уже есть", async () => {
    const s = make();
    const asks = Object.keys(s.steps).filter((x) => s.steps[x]!.type === "ask");
    const p = phoneSession(s, { lang: "ru", from: asks[1]! });
    const lines = await p.start();
    const first = lines.find((l) => l.from === "bot");
    const want = (s.steps[asks[1]!] as { text: { ru: string } }).text.ru.slice(0, 10);
    expect(first?.from === "bot" && first.msg.text).toContain(want);
  });
  it("клиент другой: имя, метка и ссылка, по которой пришёл", async () => {
    const s: BotSpec = {
      ...setText(make("blank"), "hello", "ru", "Здравствуйте, {user.name}!")!,
      tags: { vip: "ВИП" },
    };
    const p = phoneSession(s, {
      lang: "ru",
      who: { name: "Айгерим", tags: ["vip"], source: "insta" },
    });
    const lines = await p.start();
    expect(JSON.stringify(lines)).toContain("Здравствуйте, Айгерим!");
    expect(await p.known()).toMatchObject({ tags: { vip: true }, _src: "insta" });
  });
  it("обычный разговор от этого не меняется", async () => {
    const chat = simChat(make("blank"), { languageCode: "ru" });
    expect((await chat.command("start")).length).toBeGreaterThan(0);
  });
});
