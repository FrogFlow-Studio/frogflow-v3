import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

test.use({ actionTimeout: 8000 });

/** ИИ в «Своём боте»: перевод, тон, шаг «Ответ ИИ» и совет по отчёту. Модель подставная. */
test("ИИ: перевод одной кнопкой, короче, ответ на вопросы, совет по отчёту", async ({
  page,
}, info) => {
  test.setTimeout(60_000);
  const mine = F.BUILDER_AI[info.project.name as keyof typeof F.BUILDER_AI];
  const shot = (name: string) =>
    page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const box = (name: string) => page.getByRole("textbox", { name, exact: true });
  const saved = page.getByRole("status").filter({ hasText: /^Сохранено$/ });
  const errors = await watch(page);

  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(mine.login);
  await page.locator('input[name="password"]').fill(F.BUILDER_PASSWORD);
  await button("Войти").click();
  await expect(page).not.toHaveURL(/login/);
  await page.goto("/admin/builder");

  // Короче: новый текст сперва виден, в шаг он попадает только по кнопке.
  await button("Переписать с ИИ").first().click();
  await button("Короче").click();
  const short = "Здравствуйте! Свежий хлеб и торты каждый день.";
  await expect(page.getByText(short, { exact: true }).first()).toBeVisible();
  await expect(box("Текст").first()).not.toHaveValue(short);
  await shot("ai-1-tone");
  await button("Взять этот текст").click();
  await expect(box("Текст").first()).toHaveValue(short);

  // Перевод всех недостающих текстов одной правкой.
  await button("Перевести").click();
  await expect(page.getByText(/^Переведено: 4\./)).toBeVisible();
  await shot("ai-2-translate");
  await expect(saved).toBeVisible();

  // Шаг «Ответ ИИ» и помощь ИИ всему боту.
  await button("Добавить шаг после этого").click();
  await button("Показать все шаги").click();
  await page
    .getByRole("button", { name: /^Ответ ИИ/ })
    .last()
    .click();
  await page
    .getByRole("textbox", { name: /^Что ИИ может рассказать/ })
    .fill("Работаем с 9:00 до 20:00. Торт готовим за два дня.");
  await page.locator("summary").getByText("Ответы на слова клиента", { exact: true }).click();
  await page.getByRole("checkbox", { name: /^Понимать свободную фразу/ }).check();
  await expect(saved).toBeVisible();
  await shot("ai-3-answer");

  await page.goto("/admin/builder?tab=report");
  await button("Спросить, что поправить").click();
  await expect(page.getByText(/телефон просят слишком рано/)).toBeVisible();
  await shot("ai-4-advice");
  await page
    .getByRole("button", { name: /^Оставьте телефон/ })
    .last()
    .click();
  await expect(page).toHaveURL(/builder/);
  expect(errors).toEqual([]);
});
