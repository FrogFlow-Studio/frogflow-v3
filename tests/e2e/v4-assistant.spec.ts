import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

/**
 * Помощник в панели v4 (Ctrl+K): вопрос словами — первым пунктом «Спросить
 * помощника»; ответ в той же палитре. Живой модели нет, поэтому помощник честно
 * пишет, что выключен, и палитра не закрывается. Магазин — из seed/v4-today.ts
 * (в тени: обслуживает v2, поэтому помощник предлагается на экранах v4).
 */
test("Ctrl+K: вопрос помощнику в магазине v4", async ({ page }, info) => {
  const i = F.V4T_PROJECTS.indexOf(info.project.name as (typeof F.V4T_PROJECTS)[number]);
  test.skip(i < 0, "свой магазин только у проектов desktop и phone");
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.V4T_SELLER_LOGINS[i]!);
  await page.locator('input[name="password"]').fill(F.V4T_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  // Магазин в тени (обслуживает v2, данные в v4): помощник — на экранах v4.
  await page.goto("/admin/v4-today");

  const dialog = page.getByRole("dialog");
  // Сочетание ловит обработчик после загрузки страницы: жмём, пока палитра не откроется.
  await expect(async () => {
    if (!(await dialog.isVisible())) await page.keyboard.press("Control+k");
    await expect(dialog).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await dialog.getByRole("textbox").fill("сколько заказов ждут оплаты");
  const ask = dialog.getByRole("button", {
    name: /^Спросить помощника: «сколько заказов ждут оплаты»/,
  });
  await expect(ask).toBeVisible();
  await page.keyboard.press("Enter");
  const pane = dialog.getByLabel("Помощник", { exact: true });
  await expect(pane).toContainText("сколько заказов ждут оплаты");
  await expect(pane).toContainText("Помощник пока выключен");
  await expect(dialog).toBeVisible();
  expect(errors).toEqual([]);
});
