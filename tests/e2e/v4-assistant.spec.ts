import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

/**
 * Помощник в панели v4 виден на экране, без поиска. Живой модели нет, поэтому
 * он сразу пишет, что выключен. Магазин — из seed/v4-today.ts (в тени:
 * обслуживает v2, помощник есть на экранах v4).
 */
test("помощник виден на экране магазина v4", async ({ page }, info) => {
  const i = F.V4T_PROJECTS.indexOf(info.project.name as (typeof F.V4T_PROJECTS)[number]);
  test.skip(i < 0, "свой магазин только у проектов desktop и phone");
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.V4T_SELLER_LOGINS[i]!);
  await page.locator('input[name="password"]').fill(F.V4T_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto("/admin/v4-today");

  const desk = page.getByRole("region", { name: "Помощник", exact: true });
  await expect(desk).toBeVisible();
  await expect(desk).toContainText("Помощник пока выключен");
  await desk
    .getByRole("textbox", { name: "Помощник", exact: true })
    .fill("сколько заказов ждут оплаты");
  await desk.getByRole("button", { name: "Отправить", exact: true }).click();
  await expect(desk).toContainText("сколько заказов ждут оплаты");
  await expect(desk).toContainText("Помощник пока выключен");
  expect(errors).toEqual([]);
});
