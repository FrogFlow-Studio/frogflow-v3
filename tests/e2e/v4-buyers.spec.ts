import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

/** «Покупатели (v4)»: продавец видит покупателя своего магазина с числом заказов. */
test("«Покупатели (v4)»: покупатель магазина и его заказы", async ({ page }, info) => {
  const i = F.V4T_PROJECTS.indexOf(info.project.name as (typeof F.V4T_PROJECTS)[number]);
  test.skip(i < 0, "свой магазин только у проектов desktop и phone");
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.V4T_SELLER_LOGINS[i]!);
  await page.locator('input[name="password"]').fill(F.V4T_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto("/admin/v4-buyers");
  await expect(page.getByRole("heading", { name: "Покупатели (v4)", exact: true })).toBeVisible();
  const buyer = page.getByRole("listitem").filter({ hasText: /заказов: [1-9]/ });
  await expect(buyer.first()).toBeVisible();
  expect(errors).toEqual([]);
});

/** «Разговоры (v4)»: чек на проверке — не разговор, страница честно говорит, что никто не ждёт. */
test("«Разговоры (v4)»: только те, кто ждёт ответа", async ({ page }, info) => {
  const i = F.V4T_PROJECTS.indexOf(info.project.name as (typeof F.V4T_PROJECTS)[number]);
  test.skip(i < 0, "свой магазин только у проектов desktop и phone");
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.V4T_SELLER_LOGINS[i]!);
  await page.locator('input[name="password"]').fill(F.V4T_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto("/admin/v4-talks");
  await expect(page.getByRole("heading", { name: "Разговоры (v4)", exact: true })).toBeVisible();
  await expect(page.getByText("Никто не ждёт ответа.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Деньги пришли", exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});
