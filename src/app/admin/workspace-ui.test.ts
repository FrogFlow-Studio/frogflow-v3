import { describe, expect, it } from "vitest";
import { adminT } from "@/app/i18n/admin";
import { SUPPORTED_LOCALES } from "@/core/i18n/locale";
import { overviewHeadline, taskDialog, taskReason, taskVia } from "./workspace-ui";

describe("рабочее место консультанта: задачи", () => {
  it("«Открыть диалог» ведёт в «Диалоги» панели, без чата или покупателя — наружу", () => {
    expect(taskDialog({ telegramId: 42, link: "https://ig.me/m/x" }, true)).toEqual({
      inside: 42,
    });
    expect(taskDialog({ telegramId: 42, link: "https://ig.me/m/x" }, false)).toEqual({
      outside: "https://ig.me/m/x",
    });
    expect(taskDialog({ telegramId: null, link: "https://wa.me/1" }, true)).toEqual({
      outside: "https://wa.me/1",
    });
    expect(taskDialog({ telegramId: null }, true)).toBeNull();
  });

  it("чем закрыта и причина — на 4 языках, незнакомая причина — «передача менеджеру»", () => {
    for (const l of SUPPORTED_LOCALES) {
      const t = adminT(l);
      for (const via of [
        "manual",
        "panel",
        "telegram",
        "instagram",
        "whatsapp",
        undefined,
      ] as const)
        expect(taskVia(t, { doneVia: via })).not.toMatch(/^ws\./);
      expect(taskReason(t, "что-то-новое")).toBe(t("pricelist.tasks.reason.other"));
      expect(taskReason(t, "wholesale")).not.toBe(t("pricelist.tasks.reason.other"));
    }
  });
});

describe("заголовок «Обзора» консультанта", () => {
  const now = "2026-12-23T12:00:00.000Z";
  const tasks = (waiting: number, at: string | null) => ({
    open: waiting,
    waiting,
    stale: 0,
    longest: at ? { at, name: "Ольга" } : null,
    top: [],
  });
  it("никто не ждёт, ждёт один, ждут несколько; без доступа к контактам — обычный", () => {
    const t = adminT("ru");
    expect(overviewHeadline(t, { now, tasks: null })).toBeNull();
    expect(overviewHeadline(t, { now, tasks: tasks(0, null) })?.title).toBe("Никто не ждёт ответа");
    expect(overviewHeadline(t, { now, tasks: tasks(1, "2026-12-23T11:20:00Z") })).toEqual({
      title: "Один покупатель ждёт ответа",
      subtitle: "Ольга ждёт 40 мин.",
    });
    expect(overviewHeadline(t, { now, tasks: tasks(3, "2026-12-23T07:00:00Z") })).toEqual({
      title: "Ждут вашего ответа: 3",
      subtitle: "Дольше всех ждёт Ольга: 5 ч.",
    });
  });
});
