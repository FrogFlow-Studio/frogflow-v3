import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

/**
 * «Классы и недели» (подписки по классам, settings.grade_subs): продавец видит сетку
 * предмет × неделя, добавляет ссылку в пустую клетку, видит товары и подписчика.
 */
test("классы и недели: сетка, правка недели, настройка и подписчики", async ({ page }, info) => {
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.GS_SELLER_LOGIN);
  await page.locator('input[name="password"]').fill(F.GS_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto("/admin/grade-subs");
  await expect(page.getByRole("heading", { name: "Классы и недели", exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Математика, неделя 2: материалов 3", exact: true }),
  ).toBeVisible();

  // Пустая клетка: добавить ссылку и сохранить — в сетке появляется число. База общая
  // для проектов, поэтому у компьютера и телефона — свой предмет.
  const subject = info.project.name === "phone" ? "Познание мира" : "Русский язык";
  await page.getByRole("button", { name: `Пусто: ${subject}, неделя 2`, exact: true }).click();
  await page.getByRole("button", { name: "Добавить ссылку", exact: true }).click();
  await page.getByRole("textbox", { name: "Название", exact: true }).fill("Прописи");
  await page.getByRole("textbox", { name: "Ссылка", exact: true }).fill("https://youtu.be/prop");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByText("Сохранено", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: `${subject}, неделя 2: материалов 1`, exact: true }),
  ).toBeVisible();

  await page.getByRole("tab", { name: "Настройка", exact: true }).click();
  await expect(
    page.getByRole("combobox", { name: "Месяц (4 недели)", exact: true }).first(),
  ).toHaveValue(F.GS_PRODUCT_IDS[1]);

  await page.getByRole("tab", { name: "Подписчики (1)", exact: true }).click();
  const row = page.getByRole("row").filter({ hasText: F.GS_BUYER_NAME });
  await expect(row.getByRole("cell", { name: "1 класс", exact: true })).toBeVisible();
  await expect(row.getByText("активна", { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
