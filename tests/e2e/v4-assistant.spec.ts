import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

/**
 * Вход на экран v4 открывает комнату помощника. Живой модели нет, поэтому
 * одна фраза: модель не подключена и не отвечает. Сообщение её повторяет.
 */
test("комната помощника на экране магазина v4", async ({ page }, info) => {
  const i = F.V4T_PROJECTS.indexOf(info.project.name as (typeof F.V4T_PROJECTS)[number]);
  test.skip(i < 0, "свой магазин только у проектов desktop и phone");
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.V4T_SELLER_LOGINS[i]!);
  await page.locator('input[name="password"]').fill(F.V4T_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto("/admin/v4-room");

  const voice = `Я помощник магазина «${F.V4T_SHOP_NAMES[i]}». Модель ещё не подключена и не отвечает.`;
  await expect(page.getByText(voice, { exact: true })).toBeVisible();
  await page
    .getByRole("textbox", { name: "Помощник", exact: true })
    .fill("сколько заказов ждут оплаты");
  await page.getByRole("button", { name: "Отправить", exact: true }).click();
  await expect(page.getByText(voice, { exact: true })).toBeVisible();
  await expect(page.getByText("сколько заказов ждут оплаты")).toHaveCount(0);
  expect(errors).toEqual([]);
});
