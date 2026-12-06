import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Разбор 33.1: кавычки и апостроф в словарях v4 одни на язык. Английский — “…”
 * (ёлочки «…» — для ru/kk/uz), узбекский — прямой апостроф o'/g', как пишет
 * покупатель (разбор чужих вариантов — в channels/words.ts, он их не печатает).
 */
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return files(p);
    return /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) ? [p] : [];
  });
}

const value = (lang: string) =>
  new RegExp(`\\b${lang}:\\s*("(?:[^"\\\\]|\\\\.)*"|\`(?:[^\`\\\\]|\\\\.)*\`)`, "gs");

describe("кавычки и апостроф в текстах v4 (33.1)", () => {
  const all = files("src/v4").map((f) => [f, readFileSync(f, "utf8")] as const);

  it("в английских строках нет ёлочек", () => {
    const bad = all.flatMap(([f, s]) =>
      [...s.matchAll(value("en"))].filter((m) => /[«»]/.test(m[1]!)).map((m) => `${f}: ${m[1]}`),
    );
    expect(bad).toEqual([]);
  });

  it("в узбекских строках апостроф прямой", () => {
    const bad = all.flatMap(([f, s]) =>
      [...s.matchAll(value("uz"))].filter((m) => /[ʻ’ʼ‘]/.test(m[1]!)).map((m) => `${f}: ${m[1]}`),
    );
    expect(bad).toEqual([]);
  });
});
