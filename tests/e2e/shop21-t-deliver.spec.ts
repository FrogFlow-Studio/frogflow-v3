import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

/** «Что получит покупатель»: варианты и языки в одном блоке. */
test("товар с файлами: блок «для всех» и вариант со строками языков", async ({ page }) => {
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.PRODUCT21_SELLER_LOGIN);
  await page.locator('input[name="password"]').fill(F.PRODUCT21_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto("/admin/products/new");

  const card = page.locator("#sec-deliver").locator("..");
  await expect(card.getByText("Русский", { exact: true })).toBeVisible();
  await expect(card.getByText("Қазақша", { exact: true })).toBeVisible();

  // Вариант без названия: файлы ему добавить нельзя, пока его не назвали.
  await card.getByRole("button", { name: "+ Вариант", exact: true }).click();
  await expect(
    card.getByText("Назовите вариант, чтобы добавить ему файлы.", { exact: true }),
  ).toBeVisible();
  await card.getByLabel("Название", { exact: true }).fill("1 класс");
  await expect(card.getByText("Для всех вариантов", { exact: true })).toBeVisible();
  // Ни своих, ни общих файлов — вариант подсвечен.
  await expect(card.getByText("Нет файлов у варианта: 1 класс.", { exact: false })).toBeVisible();

  // У варианта свои строки языков с кнопкой «+ Файл» (загрузку подставная база не принимает).
  const variant = page.getByTestId("deliver-variant");
  for (const l of ["Русский", "Қазақша"])
    await expect(
      variant.locator("li").filter({ hasText: l }).locator("label", { hasText: "+ Файл" }),
    ).toBeVisible();
  expect(errors).toEqual([]);
});
