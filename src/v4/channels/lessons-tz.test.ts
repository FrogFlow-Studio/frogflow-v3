import { describe, expect, it } from "vitest";
import { lessonChatCard, lessonsCard, type BuyerLesson } from "./lessons-chat";

/**
 * Дата «откроется» — в днях магазина (разбор 06.12, 17.7). 2026-12-07 20:30 UTC:
 * в Алматы (UTC+5) это уже 8-е, в Москве (UTC+3) ещё 7-е.
 */
const lesson: BuyerLesson = {
  course: "Ресницы",
  lessonId: "l1",
  title: "Изгибы",
  position: 2,
  opensAt: "2026-12-07T20:30:00Z",
  open: false,
  done: false,
  body: null,
  link: null,
  quiz: false,
};

describe("дата урока в поясе магазина", () => {
  it("список и карточка урока: Москва — 07.12, без пояса — Алматы, 08.12", () => {
    expect(lessonsCard([lesson], "ru", "Europe/Moscow").text).toContain("07.12.2026");
    expect(lessonsCard([lesson], "ru").text).toContain("08.12.2026");
    expect(lessonChatCard(lesson, "ru", "telegram", undefined, "Europe/Moscow").text).toContain(
      "07.12.2026",
    );
  });

  it("неизвестный пояс не роняет ход — дата по Алматы", () => {
    expect(lessonsCard([lesson], "ru", "Mars/Olympus").text).toContain("08.12.2026");
  });
});
