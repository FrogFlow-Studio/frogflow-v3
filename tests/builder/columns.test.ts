import { describe, expect, it } from "vitest";
import {
  addOption,
  addStatus,
  dropOption,
  editOption,
  moveOption,
  setExpr,
  usualStatuses,
} from "@/core/builder/build/columns";
import { addStep } from "@/core/builder/build/palette";
import { addColumn } from "@/core/builder/build/screen";
import {
  addTable,
  removeColumn,
  setLanguages,
  setSetting,
  stepSettings,
} from "@/core/builder/build/settings";
import { TEMPLATE_IDS, templateSpec } from "@/core/builder/build/templates";
import { checkSpec } from "@/core/builder/check";
import type { BotSpec } from "@/core/builder/spec";
import { MemoryStore, simChat } from "./sim";

const o = { utcOffset: "+05:00" };
const blank = () => templateSpec("blank", { locale: "ru", name: "Бот", ...o });
const ok = (s: BotSpec) => expect(checkSpec(s)).toMatchObject({ ok: true });

describe("новые столбцы руками", () => {
  const goods = () =>
    addTable(blank(), "Товары", [
      { label: "Название", type: "text" },
      { label: "Итого", type: "calc" },
      { label: "Цена", type: "money" },
      { label: "Штук", type: "number" },
      { label: "Цвет", type: "list" },
      { label: "Фото", type: "photo" },
    ])!;

  it("таблица со списком, фото и расчётом проходит проверку, расчёт сам нашёл цену и штуки", () => {
    const { spec, key } = goods();
    ok(spec);
    expect(spec.tables[key]!.fields.col_2).toMatchObject({ expr: "{col_3} * {col_4}" });
    expect(removeColumn(spec, key, "col_3")).toBeNull();
    expect(setExpr(spec, key, "col_2", "{col_3} * 2")).not.toBeNull();
    expect(setExpr(spec, key, "col_2", "{нет} * 2")).toBeNull();
    expect(setExpr(spec, key, "col_2", "{col_2} + 1")).toBeNull();
  });

  it("без чисел считать нечего, без таблицы не на что ссылаться", () => {
    expect(addTable(blank(), "Т", [{ label: "Сумма", type: "calc" }])).toBeNull();
    expect(addTable(blank(), "Т", [{ label: "Связь", type: "ref" }])).toBeNull();
    const { spec, key } = goods();
    const linked = addTable(spec, "Заказы", [{ label: "Товар", type: "ref", ref: key }])!;
    ok(linked.spec);
  });

  it("варианты добавляются, меняют цвет, слова и порядок; последний не убрать", () => {
    let { spec } = goods();
    const key = goods().key;
    spec = addOption(spec, key, "col_5", "Синий")!;
    const last = spec.tables[key]!.fields.col_5!.options!.at(-1)!.value;
    spec = editOption(spec, key, "col_5", last, { color: "red", text: ["ru", "Красный"] })!;
    spec = moveOption(spec, key, "col_5", last, -1)!;
    expect(spec.tables[key]!.fields.col_5!.options![1]).toMatchObject({
      color: "red",
      text: { ru: "Красный", kk: "Синий" },
    });
    for (const v of ["option_1", "option_2"]) spec = dropOption(spec, key, "col_5", v)!;
    expect(dropOption(spec, key, "col_5", last)).toBeNull();
    ok(spec);
    ok(setLanguages(spec, ["ru", "en"], "ru")!);
    expect(
      Object.keys(setLanguages(spec, ["en"], "en")!.tables[key]!.fields.col_5!.options![0]!.text),
    ).toEqual(["en"]);
  });

  it("сообщение о статусе пропадает, когда его стёрли на всех языках", () => {
    const made = addTable(blank(), "Заявки", [{ label: "Имя", type: "text" }])!;
    let spec = addStatus(made.spec, made.key)!;
    expect(addStatus(spec, made.key)).toBeNull();
    for (const l of spec.bot.languages)
      spec = editOption(spec, made.key, "status", "work", { say: [l, ""] })!;
    expect(
      spec.tables[made.key]!.fields.status!.options!.find((x) => x.value === "work"),
    ).not.toHaveProperty("say");
    ok(spec);
  });
});

describe("статусы у таблиц бота", () => {
  it.each(TEMPLATE_IDS)("%s: у заявок, записей и заказов есть путь, бот рабочий", (id) => {
    const spec = templateSpec(id, { locale: "ru", name: "Бот", ...o });
    ok(spec);
    for (const s of Object.values(spec.steps))
      if (s.type === "save")
        expect(Object.values(spec.tables[s.table]!.fields).some((f) => f.type === "status")).toBe(
          true,
        );
  });

  it("статусы, которые ставит сам бот, убрать нельзя", () => {
    const shop = addStep(blank(), "hello", "button:new", "shop", o)!.spec;
    expect(usualStatuses(shop, "order").map((x) => x.value)).toEqual(
      shop.tables.orders!.fields.status!.options!.map((x) => x.value),
    );
    expect(dropOption(shop, "orders", "status", "cancelled")).toBeNull();
    expect(dropOption(shop, "orders", "status", "work")).not.toBeNull();
  });
});

describe("вопрос наполняет столбец-список", () => {
  it("клиент нажал вариант, в таблице лежит его код, а клиент видит слово", async () => {
    let spec = addStep(blank(), "hello", "button:new", "save", o)!.spec;
    spec = addColumn(spec, "answers", "Цвет", "list", "Какой цвет?")!.spec;
    ok(spec);
    const field = Object.keys(spec.tables.answers!.fields).at(-1)!;
    const store = new MemoryStore({});
    const chat = simChat(spec, { store });
    const hello = await chat.command("start");
    await chat.press(hello[0]!.buttons!.at(-2)!.text);
    await chat.press("‹Вариант 2›");
    expect((await store.listRows("answers"))[0]).toMatchObject({
      [field]: "option_2",
      status: "new",
    });
  });
});

describe("найти, поменять, убрать руками", () => {
  const built = () => {
    const a = addStep(blank(), "hello", "button:new", "phone", o)!;
    const b = addStep(a.spec, a.last, a.lastSlot, "save", o)!;
    const c = addStep(b.spec, "hello", "button:new", "find", o)!;
    return { spec: c.spec, find: c.last, slot: c.lastSlot };
  };

  it("клиент сам отменил заявку по телефону", async () => {
    const { spec, find, slot } = built();
    const d = addStep(spec, find, slot, "change", o)!;
    ok(d.spec);
    const step = d.spec.steps[d.id] as { params: Record<string, unknown> };
    expect(step.params.set).toEqual({ status: "cancelled" });
    const store = new MemoryStore({});
    const chat = simChat(d.spec, { store });
    const label = (at: number) =>
      (d.spec.steps.hello as { buttons: Array<{ text: { ru: string } }> }).buttons[at]!.text.ru;
    await chat.command("start");
    await chat.press(label(0));
    await chat.send("+7 701 111 22 33");
    await chat.command("start");
    await chat.press(label(1));
    await chat.send("8 701 111 22 33");
    expect((await store.listRows("answers"))[0]).toMatchObject({ status: "cancelled" });
  });

  it("настройка «Что поменять» пишет только столбцы таблицы", () => {
    const { spec, find, slot } = built();
    const d = addStep(spec, find, slot, "change", o)!;
    const set = stepSettings(d.spec, d.id).find((x) => x.key === "set")!;
    expect(set.kind).toBe("cells");
    const next = setSetting(d.spec, d.id, "set", { status: "done", нет: "x" })!;
    expect((next.steps[d.id] as { params: unknown }).params).toMatchObject({
      set: { status: "done" },
    });
  });

  it("у записи к мастеру отпуск берётся из его строки; ошибку в датах не принимает", () => {
    const r = addStep(blank(), "hello", "button:new", "booking_master", o)!;
    ok(r.spec);
    const [slot] = Object.entries(r.spec.steps).find(
      ([, s]) => s.type === "block" && s.block === "booking.slots",
    )!;
    const keys = stepSettings(r.spec, slot).map((s) => s.key);
    expect(keys).toEqual(expect.arrayContaining(["breaks", "daysOff", "resource", "daysOffField"]));
    expect(setSetting(r.spec, slot, "daysOff", "31.12.2026, завтра")).toBeNull();
    expect(setSetting(r.spec, slot, "breaks", "14:00-13:00")).toBeNull();
    const off = setSetting(r.spec, slot, "resource", "")!;
    ok(off);
    expect((off.steps[slot] as { params: object }).params).not.toHaveProperty("daysOffField");
  });
});
