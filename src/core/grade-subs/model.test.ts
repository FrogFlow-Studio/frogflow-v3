import { describe, expect, it } from "vitest";
import {
  accessByClass,
  accessEndsAt,
  applyAdjustments,
  parseAdjustments,
  calendar,
  dueNotice,
  grantFor,
  newGrantFor,
  parseConfig,
  parseMarks,
  productTarget,
  weekIndexAt,
  weekState,
  type GradeConfig,
  type Purchase,
  type Week,
} from "./model";

const TZ = "Asia/Almaty";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** 3 четверть: 11.01.2027 (пн), 10 недель, 6-я — каникулы; 4 четверть с 29.03. */
const CFG: GradeConfig = parseConfig({
  openTime: "08:00",
  quarters: [
    { id: "q3", title: "3 четверть", start: "2027-01-11", weeks: 10, holidays: [6] },
    { id: "q4", title: "4 четверть", start: "2027-03-29", weeks: 8, holidays: [] },
  ],
  classes: [
    {
      id: "c1",
      title: "1 класс",
      open: true,
      subjects: [{ id: "math", title: "Математика" }],
      products: { week: "p-week", month: "p-month", quarter: "p-q" },
    },
  ],
});
const Q3_ONLY = { ...CFG, quarters: CFG.quarters.slice(0, 1) };
const W = calendar(CFG, TZ);
/** Момент внутри недели q3:<no> (среда, 12:00 по Алматы). */
const inWeek = (no: number, weeks: Week[] = W) =>
  weeks.find((w) => w.key === `q3:${no}`)!.startsAt + 2 * DAY + 4 * HOUR;
const keys = (weeks: Week[], idx: number[]) => idx.map((i) => weeks[i]!.key);

let order = 0;
const buy = (period: Purchase["period"], at: number): Purchase => ({
  orderId: ++order,
  itemId: `i${order}`,
  at,
  classId: "c1",
  period,
});
const weeksOf = (ps: Purchase[], weeks: Week[] = W) =>
  keys(weeks, accessByClass(weeks, ps).get("c1")?.weeks ?? []);

describe("календарь", () => {
  it("неделя открывается в понедельник 08:00 по поясу магазина", () => {
    expect(W[0]!.key).toBe("q3:1");
    expect(new Date(W[0]!.startsAt).toISOString()).toBe("2027-01-11T03:00:00.000Z");
    expect(W.find((w) => w.key === "q3:6")!.holiday).toBe(true);
    expect(W.at(-1)!.key).toBe("q4:8");
  });

  it("до начала года и на каникулах — ближайшая учебная неделя", () => {
    expect(W[weekIndexAt(W, Date.parse("2026-12-28T10:00:00Z"))]!.key).toBe("q3:1");
    expect(W[weekIndexAt(W, inWeek(6))]!.key).toBe("q3:7");
    expect(weekIndexAt(W, Date.parse("2027-09-01T00:00:00Z"))).toBe(-1);
  });
});

describe("что даёт покупка (ТЗ)", () => {
  it("неделя на 2-й неделе — открывается только 2-я", () => {
    expect(weeksOf([buy("week", inWeek(2))])).toEqual(["q3:2"]);
  });

  it("месяц на 2-й неделе — недели 2–5", () => {
    expect(weeksOf([buy("month", inWeek(2))])).toEqual(["q3:2", "q3:3", "q3:4", "q3:5"]);
  });

  it("четверть со 2-й недели — открываются и прошлые недели, кроме каникул", () => {
    expect(weeksOf([buy("quarter", inWeek(2))])).toEqual([
      "q3:1",
      "q3:2",
      "q3:3",
      "q3:4",
      "q3:5",
      "q3:7",
      "q3:8",
      "q3:9",
      "q3:10",
    ]);
  });

  it("продление продолжает с недели после последней оплаченной", () => {
    expect(weeksOf([buy("week", inWeek(2)), buy("week", inWeek(2) + HOUR)])).toEqual([
      "q3:2",
      "q3:3",
    ]);
    expect(weeksOf([buy("month", inWeek(1)), buy("month", inWeek(3))])).toEqual([
      "q3:1",
      "q3:2",
      "q3:3",
      "q3:4",
      "q3:5",
      "q3:7",
      "q3:8",
      "q3:9",
    ]);
  });

  it("после перерыва продление идёт с текущей недели, пропущенные не открываются", () => {
    expect(weeksOf([buy("week", inWeek(1)), buy("week", inWeek(4))])).toEqual(["q3:1", "q3:4"]);
  });

  it("каникулы месяц не съедают", () => {
    expect(weeksOf([buy("month", inWeek(4))])).toEqual(["q3:4", "q3:5", "q3:7", "q3:8"]);
  });

  it("месяц в конце четверти переходит в 4 четверть", () => {
    expect(weeksOf([buy("month", inWeek(9))])).toEqual(["q3:9", "q3:10", "q4:1", "q4:2"]);
  });

  it("4 четверть ещё не заведена — остаток недель откроется, когда её добавят", () => {
    const short = calendar(Q3_ONLY, TZ);
    expect(weeksOf([buy("month", inWeek(9, short))], short)).toEqual(["q3:9", "q3:10"]);
  });

  it("покупка до начала четверти — с первой недели", () => {
    expect(weeksOf([buy("week", Date.parse("2026-12-30T10:00:00Z"))])).toEqual(["q3:1"]);
  });

  it("неделя — по дате заказа: чек подтвердили позже, неделя та же", () => {
    // Порядок покупок — по дате заказа, а не по порядку, в котором их подтвердили.
    const late = buy("week", inWeek(2));
    const early = { ...buy("week", inWeek(1)), orderId: 0 };
    expect(weeksOf([late, early])).toEqual(["q3:1", "q3:2"]);
  });

  it("покупка на каникулах — со следующей учебной недели", () => {
    expect(grantFor(W, "week", inWeek(6), -1).map((i) => W[i]!.key)).toEqual(["q3:7"]);
  });

  it("классы считаются отдельно", () => {
    const other = { ...buy("week", inWeek(2)), classId: "c2" };
    const acc = accessByClass(W, [buy("week", inWeek(2)), other]);
    expect(keys(W, acc.get("c2")!.weeks)).toEqual(["q3:2"]);
    expect(keys(W, acc.get("c1")!.weeks)).toEqual(["q3:2"]);
  });
});

describe("состояние недели и конец срока", () => {
  const acc = accessByClass(W, [buy("month", inWeek(2))]).get("c1")!;
  const paid = new Set(acc.weeks);
  const now = inWeek(3);

  it("открыта, скоро, закрыта, каникулы", () => {
    const st = (k: string) =>
      weekState(
        W.find((w) => w.key === k)!,
        paid,
        now,
      );
    expect(st("q3:2")).toBe("open");
    expect(st("q3:3")).toBe("open");
    expect(st("q3:4")).toBe("soon");
    expect(st("q3:1")).toBe("locked");
    expect(st("q3:6")).toBe("holiday");
  });

  it("срок до начала первой учебной недели после оплаченных; каникулы его продлевают", () => {
    expect(accessEndsAt(W, acc)).toBe(W.find((w) => w.key === "q3:7")!.startsAt);
    expect(accessEndsAt(W, undefined)).toBeNull();
  });
});

describe("сообщения бота", () => {
  const acc = accessByClass(W, [buy("week", inWeek(4))]).get("c1")!;
  const w4 = W.find((w) => w.key === "q3:4")!;
  const all = () => true;

  it("«неделя открыта» — один раз и только когда в неделе есть файлы", () => {
    const now = w4.startsAt + HOUR;
    expect(dueNotice(W, acc, {}, now, all)).toEqual({ kind: "open", week: w4 });
    expect(dueNotice(W, acc, {}, now, () => false)).toBeNull();
    expect(dueNotice(W, acc, { open: "q3:4" }, now, all)).toBeNull();
  });

  it("напоминание за 2 дня и в последний день, по одному разу", () => {
    // Срок кончается с началом недели 5 (неделя 6 — каникулы, но 5 учебная).
    const ends = W.find((w) => w.key === "q3:5")!.startsAt;
    const marks = { open: "q3:4" };
    expect(dueNotice(W, acc, marks, ends - 3 * DAY, all)).toBeNull();
    expect(dueNotice(W, acc, marks, ends - 2 * DAY + HOUR, all)).toMatchObject({
      kind: "warn",
      daysLeft: 2,
    });
    expect(dueNotice(W, acc, { ...marks, warn: "q3:4:2" }, ends - 2 * DAY + HOUR, all)).toBeNull();
    expect(dueNotice(W, acc, { ...marks, warn: "q3:4:2" }, ends - HOUR, all)).toMatchObject({
      kind: "warn",
      daysLeft: 1,
    });
    expect(dueNotice(W, acc, { ...marks, warn: "q3:4:1" }, ends - HOUR, all)).toBeNull();
  });

  it("«подписка закончилась» — один раз, старое не будим", () => {
    const ends = W.find((w) => w.key === "q3:5")!.startsAt;
    const marks = { open: "q3:4", warn: "q3:4:1" };
    expect(dueNotice(W, acc, marks, ends + HOUR, all)).toEqual({ kind: "end", week: w4 });
    expect(dueNotice(W, acc, { ...marks, end: "q3:4" }, ends + HOUR, all)).toBeNull();
    expect(dueNotice(W, acc, marks, ends + 3 * DAY, all)).toBeNull();
  });

  it("продлил — про конец срока не пишем", () => {
    const renewed = accessByClass(W, [buy("week", inWeek(4)), buy("week", inWeek(4) + HOUR)]).get(
      "c1",
    )!;
    const ends = W.find((w) => w.key === "q3:5")!.startsAt;
    expect(dueNotice(W, renewed, { open: "q3:4" }, ends - HOUR, all)).toBeNull();
  });
});

describe("настройка", () => {
  it("битые записи отбрасываются по одной", () => {
    const cfg = parseConfig(
      JSON.stringify({
        openTime: "25:00",
        quarters: [
          { id: "q3", start: "2027-01-11", weeks: 10, holidays: [6, 6, 40] },
          { id: "Bad Id", start: "2027-01-11", weeks: 10 },
          { id: "q4", start: "nope", weeks: 10 },
        ],
        classes: [{ id: "c1", subjects: [{ id: "m", title: "" }], products: { week: "p" } }, {}],
      }),
    );
    expect(cfg.openTime).toBe("08:00");
    expect(cfg.quarters.map((q) => [q.id, q.holidays])).toEqual([["q3", [6]]]);
    expect(cfg.classes).toEqual([
      { id: "c1", title: "c1", subjects: [], products: { week: "p" }, open: false },
    ]);
    expect(parseConfig("{oops")).toEqual(parseConfig(null));
  });

  it("товар → класс и срок", () => {
    expect(productTarget(CFG, "p-month")).toEqual({ classId: "c1", period: "month" });
    expect(productTarget(CFG, "other")).toBeNull();
  });

  it("отметки сообщений читаются осторожно", () => {
    expect(parseMarks('{"open":"q3:2","end":5}')).toEqual({
      open: "q3:2",
      warn: undefined,
      end: undefined,
    });
    expect(parseMarks("x")).toEqual({});
  });
});

/** Суббота недели q3:<no>, 12:00 по Алматы (неделя начинается в понедельник). */
const saturdayOf = (no: number) =>
  W.find((w) => w.key === `q3:${no}`)!.startsAt + 5 * DAY + 4 * HOUR;

describe("покупка в выходные (решение 27.12)", () => {
  it("неделя в субботу: уходящая неделя сразу и следующая по сроку", () => {
    expect(weeksOf([buy("week", saturdayOf(2))])).toEqual(["q3:2", "q3:3"]);
  });

  it("месяц в воскресенье: уходящая и 4 учебные со следующей (каникулы мимо)", () => {
    const sunday = saturdayOf(2) + DAY;
    expect(weeksOf([buy("month", sunday)])).toEqual(["q3:2", "q3:3", "q3:4", "q3:5", "q3:7"]);
  });

  it("пятница — ещё будни: только текущая неделя", () => {
    expect(weeksOf([buy("week", saturdayOf(2) - DAY)])).toEqual(["q3:2"]);
  });

  it("продление в субботу при оплаченной текущей: просто следующая, без подарка", () => {
    expect(weeksOf([buy("week", inWeek(2)), buy("week", saturdayOf(2))])).toEqual(["q3:2", "q3:3"]);
  });

  it("суббота перед каникулами: уходящая и первая учебная после каникул", () => {
    expect(weeksOf([buy("week", saturdayOf(5))])).toEqual(["q3:5", "q3:7"]);
  });

  it("четверть в субботу — как всегда, вся четверть", () => {
    expect(weeksOf([buy("quarter", saturdayOf(2))])).toHaveLength(9);
  });

  it("экран класса показывает то же, что откроется: grantFor с выходными", () => {
    expect(keys(W, grantFor(W, "week", saturdayOf(3), -1))).toEqual(["q3:3", "q3:4"]);
  });

  it("openDaysBefore=1 открывает неделю накануне в воскресенье, не сдвигая календарную дату недели", () => {
    const earlyCfg = parseConfig({ ...CFG, openDaysBefore: 1 });
    const earlyWeeks = calendar(earlyCfg, TZ);
    expect(earlyWeeks[0]!.day).toBe("2027-01-11");
    expect(earlyWeeks[0]!.startsAt).toBe(W[0]!.startsAt - DAY);
  });

  it("newGrantFor не предлагает повторно уже оплаченную четверть", () => {
    const fullQuarter = new Set(grantFor(W, "quarter", inWeek(2), -1));
    expect(newGrantFor(W, "quarter", inWeek(2), fullQuarter)).toEqual([]);
    const onlyWeek2 = new Set([1]);
    const rest = keys(W, newGrantFor(W, "quarter", inWeek(2), onlyWeek2));
    expect(rest).toContain("q3:1");
    expect(rest).not.toContain("q3:2");
    expect(rest).toContain("q3:10");
  });
});

describe("ручные правки продавца", () => {
  it("выдача N недель продолжает после оплаченных", () => {
    const paid = [buy("week", inWeek(2))];
    const adj = parseAdjustments(
      JSON.stringify({
        grants: [
          { id: "g1", classId: "c1", weeks: 2, at: inWeek(2) + HOUR, reason: "подарок", by: "a" },
        ],
        moves: [],
      }),
    );
    expect(weeksOf(applyAdjustments(paid, adj))).toEqual(["q3:2", "q3:3", "q3:4"]);
  });

  it("перенос покупки: недели уходят в новый класс, последний перенос главный", () => {
    const p = buy("month", inWeek(2));
    const adj = parseAdjustments(
      JSON.stringify({
        grants: [],
        moves: [
          { itemId: p.itemId, from: "c1", to: "c2", at: 2, reason: "ошиблись", by: "a" },
          { itemId: p.itemId, from: "c2", to: "c3", at: 3, reason: "снова", by: "a" },
        ],
      }),
    );
    const access = accessByClass(W, applyAdjustments([p], adj));
    expect(access.has("c1")).toBe(false);
    expect(keys(W, access.get("c3")!.weeks)).toEqual(["q3:2", "q3:3", "q3:4", "q3:5"]);
  });

  it("битые правки отбрасываются по одной", () => {
    const adj = parseAdjustments(
      JSON.stringify({
        grants: [
          { id: "g1", classId: "c1", weeks: 0, at: 1 },
          { id: "g2", classId: "BAD!", weeks: 1, at: 1 },
          { id: "g3", classId: "c1", weeks: 3, at: 1, reason: "ok" },
        ],
        moves: [{ itemId: "", from: "c1", to: "c2", at: 1 }],
      }),
    );
    expect(adj.grants.map((g) => g.id)).toEqual(["g3"]);
    expect(adj.moves).toEqual([]);
    expect(parseAdjustments("{не json")).toEqual({ grants: [], moves: [] });
  });
});
