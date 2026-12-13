import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

/**
 * «Обращения (v4)» (127): обращение покупателя с номером видно, ответственный и
 * статус сохраняются (условная запись в схеме v4, PGlite) и видны после
 * перезагрузки; история показывает изменение.
 */
test("«Обращения (v4)»: ответственный и статус сохраняются", async ({ page }, info) => {
  const i = F.V4T_PROJECTS.indexOf(info.project.name as (typeof F.V4T_PROJECTS)[number]);
  test.skip(i < 0, "свой магазин только у проектов desktop и phone");
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.V4T_SELLER_LOGINS[i]!);
  await page.locator('input[name="password"]').fill(F.V4T_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto("/admin/v4-tickets");
  await expect(page.getByRole("heading", { name: "Обращения (v4)", exact: true })).toBeVisible();
  await expect(page.getByText("Где мой заказ?", { exact: true })).toBeVisible();
  await page.getByLabel("Ответственный №1", { exact: true }).fill("Динара");
  await page.getByLabel("№1", { exact: true }).selectOption("waiting");
  const form = page.locator("form").filter({ has: page.getByLabel("№1", { exact: true }) });
  await form.getByRole("button", { name: "Сохранить", exact: true }).click();
  // Карточка перерисована с новой версией: строка статуса — подтверждение записи.
  await expect(page.getByText(/· Ждём покупателя · Динара$/)).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Ответственный №1", { exact: true })).toHaveValue("Динара");
  await expect(page.getByLabel("№1", { exact: true })).toHaveValue("waiting");
  await page.getByRole("button", { name: "История", exact: true }).click();
  await expect(page.getByText(/ответственный: Динара/)).toBeVisible();
  expect(errors).toEqual([]);
});
