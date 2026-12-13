import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

/**
 * «Воронка (v4)» (131): заказ стоит по своей оплате; заявка заводится с
 * доски и переходит на другой этап (условная запись в схеме v4, PGlite) —
 * после перезагрузки она в новой колонке.
 */
test("«Воронка (v4)»: заявка заводится и переходит на этап", async ({ page }, info) => {
  const i = F.V4T_PROJECTS.indexOf(info.project.name as (typeof F.V4T_PROJECTS)[number]);
  test.skip(i < 0, "свой магазин только у проектов desktop и phone");
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.V4T_SELLER_LOGINS[i]!);
  await page.locator('input[name="password"]').fill(F.V4T_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto("/admin/v4-pipeline");
  await expect(page.getByRole("heading", { name: "Воронка (v4)", exact: true })).toBeVisible();
  // Заказ магазина — на доске, этап от оплаты.
  await expect(page.getByText(/^Заказ №1$/).first()).toBeVisible();

  const add = page.getByRole("form", { name: "Новая заявка", exact: true });
  await add.getByLabel("Имя", { exact: true }).fill("Алия");
  await add.getByLabel("Контакт", { exact: true }).fill("+7 701 123 45 67");
  await add.getByRole("button", { name: "Добавить", exact: true }).click();
  const fresh = page.getByRole("region", { name: "Новая", exact: true });
  await expect(fresh.getByText("Заявка · Алия", { exact: true })).toBeVisible();

  await fresh.getByLabel("Этап: Алия", { exact: true }).selectOption("in_progress");
  await fresh.getByRole("button", { name: "Перевести", exact: true }).click();
  const working = page.getByRole("region", { name: "В работе", exact: true });
  await expect(working.getByText("Заявка · Алия", { exact: true })).toBeVisible();
  await page.reload();
  await expect(working.getByText("Заявка · Алия", { exact: true })).toBeVisible();
  await expect(fresh.getByText("Заявка · Алия", { exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});
