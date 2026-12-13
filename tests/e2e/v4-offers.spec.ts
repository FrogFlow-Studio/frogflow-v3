import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

/**
 * «Ограниченные предложения» (132) на странице промокодов v4: карточка видна с
 * модулем, неверная скидка не уходит в базу (подсказка на месте). Запуск акции
 * здесь не делаем: она меняет цену товара, общего с другими e2e магазина.
 */
test("«Промокоды (v4)»: карточка акций и проверка ввода", async ({ page }, info) => {
  const i = F.V4T_PROJECTS.indexOf(info.project.name as (typeof F.V4T_PROJECTS)[number]);
  test.skip(i < 0, "свой магазин только у проектов desktop и phone");
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.V4T_SELLER_LOGINS[i]!);
  await page.locator('input[name="password"]').fill(F.V4T_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto("/admin/v4-promos");
  const form = page.getByRole("form", { name: "Ограниченные предложения", exact: true });
  await expect(form).toBeVisible();
  await expect(page.getByText("Акций нет", { exact: true })).toBeVisible();
  await form.getByLabel("Скидка, %", { exact: true }).fill("150");
  await form.getByLabel("До", { exact: true }).fill("2030-01-01T12:00");
  await form.getByRole("button", { name: "Запустить акцию", exact: true }).click();
  await expect(form.getByRole("status")).toHaveText(/^Проверьте: скидка 1–99 %/);
  await expect(page.getByText("Акций нет", { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
