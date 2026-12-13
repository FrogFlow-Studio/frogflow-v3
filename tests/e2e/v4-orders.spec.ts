import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

/**
 * «Заказы (v4)»: со «Сегодня (v4)» продавец переходит ко всем заказам, видит заказ с
 * покупателем и товаром, фильтр «Отменены» пуст, поиск по номеру находит заказ.
 * Магазины и заказ — из seed/v4-today.ts (на каждый проект свой).
 */
test("«Заказы (v4)»: список, фильтр, поиск по номеру", async ({ page }, info) => {
  const i = F.V4T_PROJECTS.indexOf(info.project.name as (typeof F.V4T_PROJECTS)[number]);
  test.skip(i < 0, "свой магазин только у проектов desktop и phone");
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.V4T_SELLER_LOGINS[i]!);
  await page.locator('input[name="password"]').fill(F.V4T_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto("/admin/v4-today");
  await page.getByRole("link", { name: "Все заказы", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/v4-orders/);
  await expect(page.getByText("Найдено: 1", { exact: true })).toBeVisible();
  const row = page.getByRole("listitem").filter({ hasText: "№1 ·" });
  await expect(row).toContainText("Айгерим");
  await expect(row).toContainText(F.V4T_PRODUCT_TITLE);

  await page.getByRole("link", { name: "Отменены", exact: true }).click();
  await expect(page.getByText("Найдено: 0", { exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Все", exact: true }).click();
  // «Найдено: 0» осталось от «Отменены»: ждём, пока «Все» загрузится, иначе
  // поиск ниже обгоняет незаконченный переход и на экране остаётся старый ответ.
  await expect(page.getByText("Найдено: 1", { exact: true })).toBeVisible();
  const no = page.getByRole("textbox", { name: "Номер заказа", exact: true });
  await no.fill("2");
  await no.press("Enter");
  await expect(page).toHaveURL(/no=2/);
  await expect(page.getByText("Найдено: 0", { exact: true })).toBeVisible();
  await no.fill("1");
  await expect(no).toHaveValue("1");
  await no.press("Enter");
  await expect(page).toHaveURL(/no=1/);
  await expect(page.getByText("Найдено: 1", { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test("«Заказы (v4)»: сохранённый вид и «Напомнить об оплате»", async ({ page }, info) => {
  const i = F.V4T_PROJECTS.indexOf(info.project.name as (typeof F.V4T_PROJECTS)[number]);
  test.skip(i < 0, "свой магазин только у проектов desktop и phone");
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.V4T_SELLER_LOGINS[i]!);
  await page.locator('input[name="password"]').fill(F.V4T_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto("/admin/v4-orders?filter=unpaid&older=1");
  await expect(page.getByText(/^Найдено: \d+ · старше 1 ч$/)).toBeVisible();
  const name = page.getByRole("textbox", { name: "Имя вида", exact: true });
  await name.fill("Должники");
  await page.getByRole("button", { name: "Сохранить текущий вид", exact: true }).click();
  await expect(page.getByRole("link", { name: "Должники", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Напомнить об оплате", exact: true }).click();
  await page.getByRole("button", { name: "Да, напомнить", exact: true }).click();
  await expect(
    page.getByText(/^Напоминаний в очереди: \d+\. Уже напоминали раньше: \d+\.$/),
  ).toBeVisible();

  await page.getByRole("button", { name: "Удалить вид: Должники", exact: true }).click();
  await expect(page.getByRole("link", { name: "Должники", exact: true })).toHaveCount(0);

  // Журнал команды открыт магазину v4: сохранение и удаление вида видны в нём.
  await page.goto("/admin/log");
  await expect(page.getByText("сохранил вид заказов (v4)", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("удалил вид заказов (v4)", { exact: true }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("«Сверка дня (v4)»: из меню, день по умолчанию — сегодня магазина", async ({ page }, info) => {
  const i = F.V4T_PROJECTS.indexOf(info.project.name as (typeof F.V4T_PROJECTS)[number]);
  test.skip(i < 0, "свой магазин только у проектов desktop и phone");
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.V4T_SELLER_LOGINS[i]!);
  await page.locator('input[name="password"]').fill(F.V4T_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto("/admin/v4-money");
  await expect(page.getByRole("heading", { name: "Сверка дня", exact: true })).toBeVisible();
  await expect(page.getByLabel("День", { exact: true })).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  await page.goto("/admin/v4-money?day=2020-01-01");
  await expect(page.getByText("За этот день оплат нет", { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test("«Заказы (v4)»: реквизиты организации и счёт PDF", async ({ page }, info) => {
  const i = F.V4T_PROJECTS.indexOf(info.project.name as (typeof F.V4T_PROJECTS)[number]);
  test.skip(i < 0, "свой магазин только у проектов desktop и phone");
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.V4T_SELLER_LOGINS[i]!);
  await page.locator('input[name="password"]').fill(F.V4T_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto("/admin/v4-orders");
  const row = page.getByRole("listitem").filter({ hasText: "№1 ·" });
  await row.getByText("Счёт и акт для организации", { exact: true }).click();
  await row.getByRole("textbox", { name: "Организация", exact: true }).fill("ТОО «Тест»");
  await row.getByRole("textbox", { name: "БИН/ИНН", exact: true }).fill("123456789012");
  await row.getByRole("button", { name: "Сохранить реквизиты", exact: true }).click();
  await expect(row.getByRole("status")).toHaveText("Сохранено");
  const download = page.waitForEvent("download");
  await row.getByRole("button", { name: "Скачать счёт", exact: true }).click();
  expect((await download).suggestedFilename()).toBe("invoice-1.pdf");
  expect(errors).toEqual([]);
});
