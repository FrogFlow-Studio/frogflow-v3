import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PHRASES } from "./phrases";

/**
 * Общие слова покупателя объявлены один раз (разбор 06.12, 33.1). Панель продавца
 * (`screens/panel-texts.ts`) — свой словарь: там «Каталог» — раздел, а не кнопка.
 */
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith(".ts") ? [p] : [];
  });
}

describe("общие слова покупателя v4", () => {
  it("у каждой фразы 4 языка, без пустых", () => {
    for (const [name, l] of Object.entries(PHRASES))
      for (const lang of ["ru", "kk", "en", "uz"] as const)
        expect(l[lang].trim(), `${name}.${lang}`).not.toBe("");
  });

  it("ни один модуль покупателя не объявляет их заново", () => {
    const ru = Object.values(PHRASES).map((l) => l.ru);
    const twice = files("src/v4")
      .filter(
        (f) =>
          !f.endsWith(".test.ts") &&
          !f.endsWith("phrases.ts") &&
          !f.endsWith(join("screens", "panel-texts.ts")),
      )
      .flatMap((f) => {
        const src = readFileSync(f, "utf8");
        return ru.filter((w) => src.includes(`ru: "${w}"`)).map((w) => `${f}: ${w}`);
      });
    expect(twice).toEqual([]);
  });
});
