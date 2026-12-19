import { describe, expect, it } from "vitest";
import {
  type ExportLine,
  examplesFromExport,
  decideExample,
  examplesNote,
  mergeExamples,
  type ManagerExample,
  parseExampleBank,
  pickExamples,
  scrubNames,
} from "./examples";

const line = (dialog: number, who: ExportLine["who"], text: string): ExportLine => ({
  dialog,
  at: null,
  who,
  text,
});

describe("examplesFromExport: пары «покупатель → менеджер»", () => {
  it("ответ менеджера — на сообщения покупателя с прошлого исходящего; бот и сценарий — не образец", () => {
    const pairs = examplesFromExport([
      line(1, "customer", "Здравствуйте"),
      line(1, "customer", "Цена полотенца?"),
      line(1, "manager", "Айгерим, здравствуйте! 9 000 ₸"),
      line(1, "customer", "А фото?"),
      line(1, "bot", "Фото пришлёт менеджер"),
      line(1, "manager", "Вот фото"),
      line(2, "customer", "🔥"),
      line(2, "scenario", "Спасибо за реакцию!"),
    ]);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({
      q: "Здравствуйте\nЦена полотенца?",
      a: "здравствуйте! 9 000 ₸",
      approved: false,
    });
  });

  it("повторы, пустые и длинные ответы отбрасываются", () => {
    const long = "а".repeat(500);
    const pairs = examplesFromExport([
      line(1, "customer", "Цена?"),
      line(1, "manager", "9 000 ₸"),
      line(2, "customer", "Цена?"),
      line(2, "manager", "9 000 ₸"),
      line(3, "customer", "Опт?"),
      line(3, "manager", long),
      line(4, "customer", "Да"),
      line(4, "manager", "ок"),
    ]);
    expect(pairs.map((p) => p.a)).toEqual(["9 000 ₸"]);
  });
});

describe("scrubNames", () => {
  it("имя в обращении убирается", () => {
    expect(scrubNames("Дана, добрый день")).toBe("добрый день");
    expect(scrubNames("Здравствуйте, Айгерим! Есть")).toBe("Здравствуйте! Есть");
    expect(scrubNames("Есть в наличии")).toBe("Есть в наличии");
  });
});

const bank: ManagerExample[] = [
  { id: "1", q: "Махровые полотенца есть?", a: "Есть, Uchino", approved: true },
  { id: "2", q: "Доставка в Астану?", a: "Да, 2–3 дня", approved: true },
  { id: "3", q: "Полотенца махровые?", a: "черновик", approved: false },
  { id: "4", q: "🔥", a: "Спасибо! Что понравилось?", approved: true },
];

describe("pickExamples", () => {
  it("похожие одобренные — по общим словам", () => {
    expect(pickExamples("а махровое полотенце какое", bank).map((e) => e.id)).toEqual(["1"]);
    expect(pickExamples("доставляете в Астану?", bank).map((e) => e.id)).toEqual(["2"]);
  });
  it("эмодзи — образец короткого ответа на короткую реплику", () => {
    expect(pickExamples("😍", bank).map((e) => e.id)).toEqual(["4"]);
  });
  it("только приветствие или пустой банк — без примеров", () => {
    expect(pickExamples("Здравствуйте, подскажите", bank)).toEqual([]);
    expect(pickExamples("полотенце", [])).toEqual([]);
    expect(pickExamples("полотенце", undefined)).toEqual([]);
  });
});

describe("examplesNote и parseExampleBank", () => {
  it("пометка — образец тона, не факты", () => {
    const note = examplesNote([bank[0]!])!;
    expect(note).toContain("образец тона и длины");
    expect(note).toContain("Менеджер: «Есть, Uchino»");
    expect(examplesNote([])).toBeNull();
  });
  it("битый банк — пустой, чужие строки отбрасываются", () => {
    expect(parseExampleBank("{")).toEqual([]);
    expect(parseExampleBank(null)).toEqual([]);
    expect(
      parseExampleBank(JSON.stringify({ version: 1, examples: [bank[0], { id: 1 }] })),
    ).toEqual([bank[0]]);
  });
});

describe("mergeExamples и decideExample", () => {
  const e = (id: string, approved = false): ManagerExample => ({ id, q: id, a: id, approved });
  it("новые — неодобренными, повторы и одобренные не трогаются", () => {
    const r = mergeExamples(
      [e("a", true)],
      [
        { ...e("a"), a: "x" },
        { ...e("b"), approved: true },
      ],
    );
    expect(r.added).toBe(1);
    expect(r.bank).toEqual([e("a", true), e("b")]);
  });
  it("сверх предела уходят самые старые неодобренные, одобренные остаются", () => {
    const r = mergeExamples([e("old"), e("keep", true)], [e("n1"), e("n2")], 3);
    expect(r.bank.map((x) => x.id)).toEqual(["keep", "n1", "n2"]);
    expect(r.added).toBe(2);
  });
  it("одобрить, снять, удалить; чужой id — null", () => {
    expect(decideExample([e("a")], "a", "approve")).toEqual([e("a", true)]);
    expect(decideExample([e("a", true)], "a", "unapprove")).toEqual([e("a")]);
    expect(decideExample([e("a")], "a", "delete")).toEqual([]);
    expect(decideExample([e("a")], "z", "delete")).toBeNull();
  });
});

describe("найдено проверкой кода 19.12: обезличивание пар", () => {
  it("телефоны, почта, ссылки, ники и адреса — метками", async () => {
    const { scrubContacts } = await import("./examples");
    expect(
      scrubContacts("Переведите на Kaspi +7 701 123 45 67, адрес: ул. Абая 10, кв 5, @shop_kz"),
    ).toBe("Переведите на Kaspi [телефон], адрес: [адрес], [ник]");
    expect(scrubContacts("пишите a@b.kz или https://x.kz/p")).toBe("пишите [почта] или [ссылка]");
    expect(scrubContacts("9 000 ₸, 160x200")).toBe("9 000 ₸, 160x200");
  });
  it("первое слово ответа остаётся, если это не обращение", () => {
    expect(scrubNames("Отлично, оформляю")).toBe("Отлично, оформляю");
    expect(scrubNames("Пожалуйста, будем рады!")).toBe("Пожалуйста, будем рады!");
    expect(scrubNames("Айгерим, здравствуйте")).toBe("здравствуйте");
  });
});

describe("обезличивание не портит цены и слова (строгая проверка 19.12)", () => {
  it("цены, «отправим», «при заказе», «квадрат» остаются", async () => {
    const { scrubContacts } = await import("./examples");
    expect(scrubContacts("Отправим 2 комплекта, цена 45 000-52 000 ₸")).toBe(
      "Отправим 2 комплекта, цена 45 000-52 000 ₸",
    );
    expect(scrubContacts("Цена при заказе от 3 штук")).toBe("Цена при заказе от 3 штук");
    expect(scrubContacts("квадрат 50 см")).toBe("квадрат 50 см");
    expect(scrubContacts("звоните 8 701 123 45 67 или +77011234567")).toBe(
      "звоните [телефон] или [телефон]",
    );
    expect(scrubContacts("карта 4400 4300 1234 5678")).toBe("карта [номер карты]");
  });
});

describe("обезличивание: номера других стран и адрес без точек (повторная проверка 19.12)", () => {
  it("+998, 10 цифр, ИИН, «ул Абая 15 кв 3» — метками; сумма — нет", async () => {
    const { scrubContacts } = await import("./examples");
    expect(scrubContacts("пишите +998 90 123 45 67")).toBe("пишите [номер]");
    expect(scrubContacts("номер 9161234567")).toBe("номер [номер]");
    expect(scrubContacts("ИИН 900101300123")).toBe("ИИН [номер]");
    expect(scrubContacts("доставим на ул Абая 15 кв 3")).toBe("доставим на [адрес]");
    expect(scrubContacts("цена 45 000-52 000 ₸")).toBe("цена 45 000-52 000 ₸");
  });
});
