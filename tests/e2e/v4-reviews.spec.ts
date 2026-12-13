import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

/**
 * «Оценки (v4)» (124): пункт в меню каталога, срок просьбы оценить сохраняется и
 * виден после перезагрузки (запись в схеме v4, PGlite); оценок пока нет.
 */
test("«Оценки (v4)»: срок просьбы оценить сохраняется", async ({ page }, info) => {
  const i = F.V4T_PROJECTS.indexOf(info.project.name as (typeof F.V4T_PROJECTS)[number]);
  test.skip(i < 0, "свой магазин только у проектов desktop и phone");
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.V4T_SELLER_LOGINS[i]!);
  await page.locator('input[name="password"]').fill(F.V4T_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto("/admin/v4-reviews");
  await expect(page.getByRole("heading", { name: "Оценки (v4)", exact: true })).toBeVisible();
  await expect(page.getByText("Оценок пока нет", { exact: true })).toBeVisible();
  const days = page.getByLabel("Через сколько дней после выдачи просить (1–30)", { exact: true });
  await expect(days).toHaveValue("3");
  await days.fill("5");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByText("Сохранено", { exact: true })).toBeVisible();
  await page.reload();
  await expect(days).toHaveValue("5");
  expect(errors).toEqual([]);
});
