import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

/** А5 (после Т1 партии 21): карточка товара одной страницей — разделы в оглавлении, поля не теряются, уход с изменениями предупреждает. */
test("карточка товара: разделы, сохранение и предупреждение", async ({ page }) => {
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.ORD19_SELLER_LOGIN);
  await page.locator('input[name="password"]').fill(F.ORD19_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto("/admin/products/new");
  const tabs = page.getByRole("navigation", { name: "Разделы карточки", exact: true });
  // Разделы зависят от типа: у товара с файлами — «Что получит покупатель», без склада и вариантов.
  for (const n of ["Основное", "Фото", "Цена", "Что получит покупатель"])
    await expect(tabs.getByRole("link", { name: n, exact: true })).toBeVisible();
  await expect(tabs.getByRole("link", { name: "Склад", exact: true })).toHaveCount(0);
  await expect(tabs.getByRole("link", { name: "Варианты", exact: true })).toHaveCount(0);
  // Без модулей «Наборы» и «Допродажа» этих разделов нет.
  await expect(tabs.getByRole("link", { name: "Набор", exact: true })).toHaveCount(0);
  await expect(tabs.getByRole("link", { name: "Продвижение", exact: true })).toHaveCount(0);

  // Все разделы на одной странице: цену вводим без переключения, название пустое — «Сохранить» его не пропускает.
  await page.getByLabel("Базовая цена", { exact: true }).fill("1234");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/products\/new$/);
  await page.getByLabel("Название", { exact: true }).fill("Товар А5");
  // Тип «физический», чтобы не требовать файл.
  await page.getByLabel("Физический: доставка или самовывоз", { exact: true }).check();
  // У физического товара — склад и варианты, а «Что получит покупатель» уходит.
  for (const n of ["Склад", "Варианты"])
    await expect(tabs.getByRole("link", { name: n, exact: true })).toBeVisible();
  await expect(tabs.getByRole("link", { name: "Что получит покупатель", exact: true })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/products\/[0-9a-f-]{36}$/);

  // Цена сохранилась вместе с названием.
  await expect(page.getByRole("heading", { name: "Товар А5", exact: true })).toBeVisible();
  await expect(page.getByLabel("Базовая цена", { exact: true })).toHaveValue("1234");

  // Несохранённая правка: уход со страницы спрашивает, «Отмена» оставляет на месте.
  await page.getByLabel("Базовая цена", { exact: true }).fill("999");
  let asked = "";
  page.once("dialog", (d) => {
    asked = d.message();
    void d.dismiss();
  });
  await page.getByRole("link", { name: "← к списку", exact: true }).click();
  await expect.poll(() => asked).toContain("несохранённые");
  await expect(page).toHaveURL(/\/admin\/products\/[0-9a-f-]{36}$/);
  expect(errors).toEqual([]);
});
