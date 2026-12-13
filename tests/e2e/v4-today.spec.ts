import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

/**
 * Первый сквозной прогон экрана v4: продавец открывает «Сегодня (v4)», видит чек на
 * проверке, нажимает «Деньги пришли» — дело уходит с экрана, заказ оплачен. Схема v4 —
 * настоящий Postgres в памяти (PGlite) с миграциями, RLS под ключом арендатора.
 */
test("«Сегодня (v4)»: чек с экрана — заказ оплачен, трек-номер", async ({ page }, info) => {
  const i = F.V4T_PROJECTS.indexOf(info.project.name as (typeof F.V4T_PROJECTS)[number]);
  test.skip(i < 0, "свой магазин только у проектов desktop и phone");
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.V4T_SELLER_LOGINS[i]!);
  await page.locator('input[name="password"]').fill(F.V4T_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto("/admin/v4-today");
  const accept = page.getByRole("button", { name: "Деньги пришли", exact: true });
  await expect(accept).toBeVisible();
  await expect(page.getByText(F.V4T_PRODUCT_TITLE).first()).toBeVisible();
  const orders = page.getByRole("listitem").filter({ hasText: "№1" });
  await expect(orders.first()).toBeVisible();
  await expect(orders.first()).toContainText("№1 · Не оплачен");

  page.once("dialog", (d) => void d.accept());
  await accept.click();
  await expect(accept).toHaveCount(0);

  // После перезагрузки: дело закрыто в базе, заказ оплачен — строка заказа изменилась.
  await page.reload();
  await expect(page.getByRole("button", { name: "Деньги пришли", exact: true })).toHaveCount(0);
  await expect(orders.first()).toContainText("№1 · Оплачен: оплачено 12000.00 KZT");

  // Трек-номер: покупателю уходит уведомление, в листе заказа виден номер.
  const track = orders.first().getByRole("textbox", { name: "Трек-номер или ссылка", exact: true });
  await track.fill("rr 123456789 kz");
  await orders.first().getByRole("button", { name: "Отправить покупателю", exact: true }).click();
  await expect(orders.first().getByRole("status")).toHaveText("Трек-номер отправлен покупателю");
  await page.reload();
  await expect(orders.first()).toContainText("трек-номер: RR123456789KZ");

  // Курьер (модуль courier, 130): служба и телефон — покупателю сообщение, в листе заказа видно.
  const courier = orders.first().getByRole("form", { name: "Передать курьеру", exact: true });
  await courier.getByRole("combobox", { name: "Служба", exact: true }).selectOption("indrive");
  await courier
    .getByRole("textbox", { name: "Телефон курьера", exact: true })
    .fill("+7 701 000 00 01");
  await courier.getByRole("button", { name: "Передать курьеру", exact: true }).click();
  await expect(courier.getByRole("status")).toHaveText("Покупатель получил сообщение о курьере");
  await page.reload();
  await expect(orders.first()).toContainText("🚚 inDrive · +7 701 000 00 01");
  expect(errors).toEqual([]);
});

test("магазин v4: «Модули» с тарифом открываются владельцу", async ({ page }, info) => {
  const i = F.V4T_PROJECTS.indexOf(info.project.name as (typeof F.V4T_PROJECTS)[number]);
  test.skip(i < 0, "свой магазин только у проектов desktop и phone");
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.V4T_SELLER_LOGINS[i]!);
  await page.locator('input[name="password"]').fill(F.V4T_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto("/admin/modules");
  await expect(page).toHaveURL(/\/admin\/modules/);
  // Раньше страница падала: её функции не пускали магазин v4 (10.6).
  await expect(page.getByRole("heading", { name: "Модули", exact: true })).toBeVisible();
  await expect(page.getByText("Диалоги консультанта", { exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});
