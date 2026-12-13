import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

/**
 * «Каталог (v4)» — раздел новой панели: продавец добавляет товар, он виден в
 * списке после перезагрузки (запись в схеме v4, PGlite), а «Сегодня» ведёт сюда.
 */
test("«Каталог (v4)»: новый товар сохраняется и виден в каталоге", async ({ page }, info) => {
  const i = F.V4T_PROJECTS.indexOf(info.project.name as (typeof F.V4T_PROJECTS)[number]);
  test.skip(i < 0, "свой магазин только у проектов desktop и phone");
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.V4T_SELLER_LOGINS[i]!);
  await page.locator('input[name="password"]').fill(F.V4T_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto("/admin/v4-today");
  await page.getByRole("link", { name: "Открыть каталог", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/v4-catalog$/);
  await expect(page.getByText(F.V4T_PRODUCT_TITLE).first()).toBeVisible();

  const title = `Новый гайд ${info.project.name}`;
  await page.getByPlaceholder("Название", { exact: true }).fill(title);
  await page.getByPlaceholder("Цена", { exact: true }).fill("5000");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByText("Сохранено.", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("listitem").filter({ hasText: title }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

/** Квиз-подбор (126): вкладка «Квиз» в каталоге, вопрос сохраняется и виден после перезагрузки. */
test("«Каталог (v4)»: квиз-подбор сохраняется", async ({ page }, info) => {
  const i = F.V4T_PROJECTS.indexOf(info.project.name as (typeof F.V4T_PROJECTS)[number]);
  test.skip(i < 0, "свой магазин только у проектов desktop и phone");
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.V4T_SELLER_LOGINS[i]!);
  await page.locator('input[name="password"]').fill(F.V4T_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto("/admin/v4-catalog");
  await page.getByRole("link", { name: "Квиз", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Квиз-подбор", exact: true })).toBeVisible();
  await page.getByLabel("Вопрос 1", { exact: true }).fill("Для кого подарок?");
  await page.getByLabel("Варианты вопроса 1", { exact: true }).fill("Маме: мам\nПапе: пап");
  await page.getByRole("button", { name: "Сохранить квиз", exact: true }).click();
  await expect(page.getByText("Сохранено, вопросов: 1", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Вопрос 1", { exact: true })).toHaveValue("Для кого подарок?");
  expect(errors).toEqual([]);
});
