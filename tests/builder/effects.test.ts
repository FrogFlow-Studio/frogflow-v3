import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * useEffect без фигурных скобок возвращает значение своего выражения, и React вызывает его при
 * уборке как функцию. В новых браузерах scrollIntoView и другие методы прокрутки возвращают
 * Promise: страница «Свой бот» падала с «l is not a function» (25.12.2026). В экранах
 * конструктора и приложениях внутри чата тело эффекта — всегда блок.
 */
const DIRS = [
  "src/app/admin/builder",
  "src/app/builder-apps",
  "src/app/builder-scan",
  "src/routes",
];
const files = DIRS.flatMap((d) =>
  readdirSync(d)
    .filter(
      (f) =>
        /\.tsx?$/.test(f) &&
        (d !== "src/routes" || /^(app\.|scan\.|admin\._authed\.builder)/.test(f)),
    )
    .map((f) => join(d, f)),
);

describe("эффекты конструктора ничего не возвращают случайно", () => {
  it.each(files)("%s", (file) => {
    const bad = readFileSync(file, "utf8")
      .split("\n")
      .map((line, i) => ({ line, n: i + 1 }))
      .filter(({ line }) => /use(Layout)?Effect\(\(\) => (?!\{)/.test(line));
    expect(bad.map((b) => `${file}:${b.n}`)).toEqual([]);
  });
});
