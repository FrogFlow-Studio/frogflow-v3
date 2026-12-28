import { describe, expect, it } from "vitest";
import { SUPPORTED_LOCALES } from "@/core/i18n/locale";
import { gradeNoticeMessage } from "./notice";
import type { GradeNotice } from "@/core/grade-subs/notify.server";

const week = {
  key: "q3:2",
  quarterId: "q3",
  no: 2,
  index: 1,
  day: "2027-01-18",
  startsAt: 0,
  endsAt: 0,
  weekendAt: 0,
  holiday: false,
};
const cls = { id: "c1", title: "1 <класс>", subjects: [], products: {}, open: true };
const ends = Date.parse("2027-01-25T03:00:00Z");
const cases: GradeNotice[] = [
  { telegramId: 1, cls, notice: { kind: "open", week } },
  { telegramId: 1, cls, notice: { kind: "warn", week, daysLeft: 2, endsAt: ends } },
  { telegramId: 1, cls, notice: { kind: "warn", week, daysLeft: 1, endsAt: ends } },
  { telegramId: 1, cls, notice: { kind: "end", week } },
];

describe("напоминания подписчикам", () => {
  it("на каждом языке: текст, название класса экранировано, «открыта» ведёт в неделю, остальные — в класс", () => {
    for (const locale of SUPPORTED_LOCALES)
      for (const n of cases) {
        const m = gradeNoticeMessage(n, locale, "Asia/Almaty");
        expect(m.text).toContain("1 &lt;класс&gt;");
        expect(m.keyboard.flat().map((b) => b.callback_data)).toEqual([
          n.notice.kind === "open" ? "gs:k:c1:q3:2" : "gs:c:c1",
        ]);
      }
  });

  it("«за 2 дня» называет последний день — воскресенье", () => {
    const m = gradeNoticeMessage(cases[1]!, "ru", "Asia/Almaty");
    expect(m.text).toBe(
      "Подписка «1 &lt;класс&gt;» заканчивается 24 января. Продлите, чтобы новая неделя пришла вовремя.",
    );
  });
});
