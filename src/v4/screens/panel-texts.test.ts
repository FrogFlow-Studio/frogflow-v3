import { describe, expect, it } from "vitest";
import { PANEL_PAGES, PANEL_TEXTS } from "./panel-texts";

describe("строки панели v4", () => {
  it("на каждом языке заполнены, kk и uz не скопированы с английского или русского", () => {
    for (const [k, v] of Object.entries(PANEL_TEXTS)) {
      for (const l of ["ru", "kk", "en", "uz"] as const) expect(v[l], `${l}: ${k}`).toBeTruthy();
      expect(v.kk, k).not.toBe(v.en);
      expect(v.uz, k).not.toBe(v.en);
      expect(v.uz, k).not.toBe(v.ru);
    }
  });

  it("один ключ — в одном файле страницы (22.15): повтор молча затёр бы перевод", () => {
    const seen = new Map<string, string>();
    const twice: string[] = [];
    for (const [page, texts] of Object.entries(PANEL_PAGES))
      for (const k of Object.keys(texts)) {
        if (seen.has(k)) twice.push(`${k}: ${seen.get(k)} и ${page}`);
        seen.set(k, page);
      }
    expect(twice).toEqual([]);
    expect(seen.size).toBe(Object.keys(PANEL_TEXTS).length);
  });
});
