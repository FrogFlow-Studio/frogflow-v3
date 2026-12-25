import { describe, expect, it } from "vitest";
import { builderStatus, type BuilderHome } from "@/app/admin/builder/home";

const state = (over: Partial<BuilderHome["state"]>): BuilderHome["state"] =>
  ({ ai: null, busy: false, liveVersion: null, telegram: null, draft: null, ...over }) as never;
const draft = (phase: string, spec: string | null) => ({ phase, spec }) as never;

describe("«Обзор» своего бота", () => {
  it("называет, где бот: не описан, собирается, готов к запуску, работает", () => {
    expect(builderStatus(state({}))).toBe("none");
    expect(builderStatus(state({ draft: draft("questions", null) }))).toBe("draft");
    expect(builderStatus(state({ draft: draft("working", null) }))).toBe("draft");
    expect(builderStatus(state({ draft: draft("ready", "{}") }))).toBe("ready");
    // Запущенная версия важнее черновика: бот уже отвечает людям.
    expect(builderStatus(state({ liveVersion: 2, draft: draft("working", null) }))).toBe("live");
  });
});
