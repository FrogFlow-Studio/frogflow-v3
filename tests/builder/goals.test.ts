import { describe, expect, it } from "vitest";
import { blanks } from "@/core/builder/build/edit";
import {
  dropEmptyRows,
  goalSpec,
  GOALS,
  guideItems,
  itemReady,
  itemText,
  setItemText,
  type Goal,
} from "@/core/builder/build/goals";
import { hardIssues } from "@/core/builder/build/issues";
import { addRow, setCell } from "@/core/builder/build/screen";
import type { BotSpec } from "@/core/builder/spec";
import { phoneSession, type PhoneLine } from "@/core/builder/sim/phone";

const make = (goals: Goal[], locale: "ru" | "kk" | "uz" | "en" = "ru") =>
  goalSpec(goals, { locale, name: "Студия Айна", utcOffset: "+05:00" });
const labels = (spec: BotSpec) => {
  const hello = spec.steps[spec.start]!;
  return hello.type === "message" ? hello.buttons!.map((b) => b.text.ru) : [];
};
const said = (lines: PhoneLine[]) =>
  lines.flatMap((l) => (l.from === "bot" ? [l.msg.text ?? ""] : [])).join("\n");

/** Заполняет всё, что спрашивает проводник, как это сделал бы владелец. */
function fill(start: BotSpec): BotSpec {
  let spec = start;
  for (const item of guideItems(start)) {
    if (item.kind === "table")
      spec.tables[item.table]!.rows!.forEach((row, i) => {
        for (const [k, v] of Object.entries(row))
          if (typeof v === "string" && v.includes("‹"))
            spec = setCell(spec, item.table, i, k, `Строка ${i + 1}`)!;
      });
    if (item.kind === "text" && !itemReady(spec, item))
      spec = setItemText(spec, item, "ru", "Kaspi: +7 701 000 00 00, Айна")!;
  }
  return spec;
}

describe("бот из ответа «что он должен делать»", () => {
  it("любой набор целей на любом языке даёт бота без ошибок", () => {
    for (let mask = 1; mask < 2 ** GOALS.length; mask++)
      for (const locale of ["ru", "kk", "uz", "en"] as const) {
        const goals = GOALS.filter((_, i) => mask & (2 ** i));
        expect(hardIssues(make(goals, locale)), `${goals.join("+")} ${locale}`).toEqual([]);
      }
  });

  it("в меню кнопка на каждую цель, человек последним; оплата встаёт в запись, а не отдельно", () => {
    expect(labels(make(["answers", "booking", "form"]))).toEqual([
      "Записаться",
      "Оставить заявку",
      "Задать вопрос",
      "Написать человеку",
    ]);
    expect(labels(make(["booking", "payment"]))).toEqual(["Записаться", "Написать человеку"]);
    expect(labels(make(["payment"]))).toEqual(["Оплатить", "Написать человеку"]);
  });

  it("после заполнения по вопросам пустых мест не остаётся", () => {
    for (let mask = 1; mask < 2 ** GOALS.length; mask++) {
      const goals = GOALS.filter((_, i) => mask & (2 ** i));
      const done = fill(make(goals));
      expect(blanks(done), goals.join("+")).toEqual({ steps: [], tables: [] });
      expect(hardIssues(done)).toEqual([]);
      // Вернулся после перезагрузки: вопросы те же, номер не съехал.
      expect(guideItems(done)).toHaveLength(guideItems(make(goals)).length);
      expect(guideItems(done).every((x) => itemReady(done, x))).toBe(true);
    }
  });

  it("реквизиты для записи и заказов спрашивает один раз и пишет в обе оплаты", () => {
    const spec = make(["booking", "orders", "payment"]);
    const pay = guideItems(spec).filter((x) => x.kind === "text" && x.about === "payTo");
    expect(pay).toHaveLength(1);
    const next = setItemText(spec, pay[0]!, "ru", "Kaspi 777")!;
    const to = Object.values(next.steps).flatMap((s) =>
      s.type === "block" && s.block === "pay.transfer" ? [s.params!.to] : [],
    );
    expect(to).toEqual([
      { ru: "Kaspi 777", kk: "Kaspi 777" },
      { ru: "Kaspi 777", kk: "Kaspi 777" },
    ]);
  });

  it("второй язык повторяет основной, пока его не написали отдельно", () => {
    let spec = make(["payment"]);
    const item = guideItems(spec).find((x) => x.kind === "text" && x.about === "payTo");
    if (item?.kind !== "text") throw new Error("нет вопроса о реквизитах");
    spec = setItemText(spec, item, "ru", "Ка")!;
    spec = setItemText(spec, item, "ru", "Каспи")!;
    expect(itemText(spec, item, "kk")).toBe("Каспи");
    spec = setItemText(spec, item, "kk", "Каспи нөмірі")!;
    spec = setItemText(spec, item, "ru", "Каспи 1")!;
    expect(itemText(spec, item, "kk")).toBe("Каспи нөмірі");
  });

  it("клиент спрашивает цену и получает ответ владельца", async () => {
    let spec = make(["answers"]);
    spec = setCell(spec, "faq", 0, "answer", "Стрижка 7 000 ₸")!;
    const chat = phoneSession(spec, { lang: "ru" });
    expect(said(await chat.start())).toContain("Студия Айна");
    const press = (text: string) => {
      const b = chat
        .buttons()!
        .flat()
        .find((x) => x.text === text);
      return chat.press(b!);
    };
    await press("Задать вопрос");
    expect(said(await press("Сколько это стоит?"))).toContain("Стрижка 7 000 ₸");
  });

  it("заявка уходит владельцу и в таблицу вместе с ответом клиента", () => {
    const spec = make(["form"]);
    const notify = Object.values(spec.steps).find((s) => s.type === "notify_owner");
    const save = Object.values(spec.steps).find((s) => s.type === "save");
    expect(notify?.type === "notify_owner" && notify.text.ru).toMatch(
      /\{answer_1\}[\s\S]*\{phone_1\}/,
    );
    expect(save?.type === "save" && Object.keys(spec.tables)).toContain(
      save?.type === "save" ? save.table : "",
    );
  });

  it("совсем пустые строки уходят, но таблица не остаётся без строк", () => {
    const spec = make(["booking"]);
    const more = addRow(spec, "services")!;
    expect(dropEmptyRows(more, "services").tables.services!.rows).toHaveLength(1);
    const only = { ...spec, tables: { ...spec.tables } };
    only.tables.services = { ...spec.tables.services!, rows: [{ name: null, price: null }] };
    expect(dropEmptyRows(only, "services").tables.services!.rows).toHaveLength(1);
  });

  it("название магазина с фигурными скобками не ломает приветствие", () => {
    const spec = goalSpec(["answers"], { locale: "ru", name: "{x} ‹Дом›", utcOffset: "+05:00" });
    expect(hardIssues(spec)).toEqual([]);
    expect(blanks(spec).steps).toEqual([]);
  });
});
