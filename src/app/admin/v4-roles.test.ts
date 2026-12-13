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
/** Бухгалтер гасит сертификат, потому что видит деньги. Рассылку эта функция не запускает. */
const FINANCE_POST = new Set([
  "v4-gifts.functions.ts:v4RedeemGiftFn",
  // Реквизиты покупателя для счёта и акта (136): бухгалтерская работа.
  "v4-docs.functions.ts:v4SaveOrderLegalFn",
]);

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
        !FINANCE_POST.has(f.id) &&
        !/requireAdmin(?:Role\(|Module\("\w+", )"(manager|admin|owner)", \{ v4: true \}\)/.test(
          f.body,
        ),
    );
    for (const id of ROLE_CHECKED_INSIDE) {
      const f = fns.find((x) => x.id === id);
      expect(f?.body).toContain("requireAdmin({ v4: true })");
      expect(f?.body).toContain("adminRole({ v4: true })");
    }
    expect(open.map((f) => f.id)).toEqual([]);
    for (const id of FINANCE_POST) {
      const f = fns.find((x) => x.id === id);
      expect(f?.body).toContain("requireAdminFinance({ edit: true, v4: true })");
      expect(f?.body).not.toContain("broadcast");
    }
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
    // Школа — модуль courses: без него функция закрыта, роль та же.
    for (const f of school)
      expect(f.body).toContain('requireAdminModule("courses", "manager", { v4: true })');
  });

  it("магазин на v4 пускается только в функции с { v4: true }", () => {
    const all: { id: string; body: string }[] = [];
    for (const file of readdirSync(DIR).filter((f) => /^v4-.*\.functions\.ts$/.test(f))) {
      const parts = readFileSync(join(DIR, file), "utf8").split(
        /^export const (\w+) = createServerFn\(\{ method: "\w+" \}\)/m,
      );
      for (let i = 1; i < parts.length; i += 2)
        all.push({ id: `${file}:${parts[i]}`, body: parts[i + 1]! });
    }
    expect(all.length).toBeGreaterThan(20);
    const guard = /(requireAdmin\w*|adminRole|adminActor)\(([^)]*)\)/g;
    const closed = all.flatMap((f) =>
      [...f.body.matchAll(guard)]
        .filter((m) => !m[2]!.includes("v4: true"))
        .map((m) => `${f.id} ${m[0]}`),
    );
    expect(closed).toEqual([]);
  });

  it("маршруты /api/admin/v4-* тоже пускают магазин на v4 ({ v4: true })", () => {
    const dir = "src/routes/api/admin";
    const files = readdirSync(dir).filter((f) => /^v4-.*\.ts$/.test(f) && !f.includes(".test."));
    expect(files.length).toBeGreaterThan(0);
    const guard = /(requireAdmin\w*|adminRole|adminActor)\(([^)]*)\)/g;
    const closed = files.flatMap((f) =>
      [...readFileSync(join(dir, f), "utf8").matchAll(guard)]
        .filter((m) => !m[2]!.includes("v4: true"))
        .map((m) => `${f} ${m[0]}`),
    );
    expect(closed).toEqual([]);
  });
});
