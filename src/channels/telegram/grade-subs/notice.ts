import type { Locale } from "@/core/i18n/locale";
import type { GradeNotice } from "@/core/grade-subs/notify.server";
import { escapeHtml } from "../copy";
import { GRADE_COPY, dayMonth } from "./copy";
import type { Screen } from "./screens";

/** Текст и кнопка напоминания подписчику (крон «course-lives»). */
export function gradeNoticeMessage(n: GradeNotice, locale: Locale, tz: string): Screen {
  const c = GRADE_COPY[locale];
  const title = escapeHtml(n.cls.title);
  const open = {
    text: c.openWeekBtn(n.notice.week.no),
    callback_data: `gs:k:${n.cls.id}:${n.notice.week.quarterId}:${n.notice.week.no}`,
  };
  const renew = { text: c.renew, callback_data: `gs:c:${n.cls.id}` };
  switch (n.notice.kind) {
    case "open":
      return { text: c.noticeOpen(title, n.notice.week.no), keyboard: [[open]] };
    case "warn":
      return {
        text:
          n.notice.daysLeft === 2
            ? c.noticeWarn2(title, dayMonth(n.notice.endsAt - 86_400_000, locale, tz))
            : c.noticeWarn1(title),
        keyboard: [[renew]],
      };
    case "end":
      return { text: c.noticeEnd(title, n.notice.week.no), keyboard: [[renew]] };
  }
}
