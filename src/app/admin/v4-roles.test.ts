import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Панель v4: любая серверная функция, которая что-то меняет (POST), стоит за
 * requireAdminRole — «наблюдатель» смотрит, но не продлевает доступ, не выдаёт
 * грамоту, не сбрасывает тест и не жмёт кнопки дел. Бухгалтеру панель v4 закрыта
 * целиком (accountant-access.test.ts).
 */
const DIR = "src/app/admin";
/**
 * Помощник сам ничего не меняет: каждое его действие проверяет роль из сессии
 * (assistant/actions.ts, тест «наблюдатель» в assistant/run.test.ts), поэтому
 * спрашивать может и наблюдатель.
 */
const ROLE_CHECKED_INSIDE = new Set(["v4-assistant.functions.ts:v4AssistantFn"]);

function postFns(): { id: string; body: string }[] {
  const out: { id: string; body: string }[] = [];
  for (const file of readdirSync(DIR).filter((f) => /^v4-.*\.functions\.ts$/.test(f))) {
    const parts = readFileSync(join(DIR, file), "utf8").split(
      /^export const (\w+) = createServerFn\(\{ method: "(\w+)" \}\)/m,
    );
    for (let i = 1; i < parts.length; i += 3)
      if (parts[i + 1] === "POST") out.push({ id: `${file}:${parts[i]}`, body: parts[i + 2]! });
  }
  return out;
}

describe("роли в панели v4", () => {
  it("каждая изменяющая функция v4 начинается с requireAdminRole", () => {
    const fns = postFns();
    expect(fns.length).toBeGreaterThan(10);
    const open = fns.filter(
      (f) =>
        !ROLE_CHECKED_INSIDE.has(f.id) &&
        !/requireAdminRole\("(manager|admin|owner)"\)/.test(f.body),
    );
    for (const id of ROLE_CHECKED_INSIDE) {
      const f = fns.find((x) => x.id === id);
      expect(f?.body).toContain("requireAdmin()");
      expect(f?.body).toContain("adminRole()");
    }
    expect(open.map((f) => f.id)).toEqual([]);
  });

  it("школа: продление, грамота, пауза, сброс теста и домашка — не ниже менеджера", () => {
    const school = postFns().filter((f) => f.id.startsWith("v4-school"));
    expect(school.map((f) => f.id.split(":")[1]).sort()).toEqual([
      "v4CertificateFn",
      "v4ExtendFn",
      "v4HomeworkFn",
      "v4PauseFn",
      "v4QuizFn",
    ]);
    for (const f of school) expect(f.body).toContain('requireAdminRole("manager")');
  });
});
