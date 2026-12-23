import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { hydrated, watch } from "./helpers.ts";

/** А13: настройки по темам и поиск по названию. */
test("настройки: темы, поиск, ссылка на отдельную страницу", async ({ page }) => {
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.SELLER_LOGIN);
  await page.locator('input[name="password"]').fill(F.SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto("/admin/settings");

  const section = (id: string) => page.locator(`[data-settings-section="${id}"]`);
  // Открыта тема «Магазин»; остальные карточки скрыты до выбора темы.
  await expect(section("shop")).toBeVisible();
  await expect(section("telegram")).toBeHidden();
  await page.getByRole("button", { name: "Все", exact: true }).click();
  await expect(section("telegram")).toBeVisible();

  // Поиск по названию: остаётся только найденное.
  const search = page.getByRole("searchbox", { name: "Найти настройку по названию", exact: true });
  await search.fill("telegram");
  await expect(section("telegram")).toBeVisible();
  await expect(section("shop")).toBeHidden();

  // Поиск по названию поля внутри раздела.
  await search.fill("часовой пояс");
  await expect(section("shop")).toBeVisible();
  await expect(section("telegram")).toBeHidden();

  await search.fill("такого-нет-нигде");
  await expect(page.getByText(/^Ничего не найдено/)).toBeVisible();

  // Раздел с отдельной страницы — ссылкой «Открыть».
  await search.fill("ИИ-баланс");
  await page.getByRole("link", { name: "Открыть", exact: true }).first().click();
  await expect(page).toHaveURL(/\/admin\/ai-balance/);

  // ИИ-консультант — отдельный продукт: у магазина его страницы нет.
  await page.goto("/admin/consultant");
  await expect(page).toHaveURL(/\/admin$/);

  // Тема.
  await page.goto("/admin/settings");
  await expect(section("shop")).toBeVisible();
  await page.getByRole("button", { name: "Оплата и доставка", exact: true }).click();
  await expect(section("zones")).toBeVisible();
  await expect(section("telegram")).toBeHidden();
  await page.getByRole("button", { name: "Все", exact: true }).click();
  await expect(section("telegram")).toBeVisible();

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflow).toBe(false);
  expect(errors).toEqual([]);
});

/** Н1: темы настроек слева, открыта одна, якорь открывает свою тему; телефон без горизонтальной прокрутки. */
test("настройки: тема слева, якорь открывает тему", async ({ page }) => {
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.SELLER_LOGIN);
  await page.locator('input[name="password"]').fill(F.SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto("/admin/settings");
  const section = (id: string) => page.locator(`[data-settings-section="${id}"]`);
  await expect(section("shop")).toBeVisible();
  await expect(section("telegram")).toBeHidden();
  await page.goto("/admin/settings#zones");
  await expect(section("zones")).toBeVisible();
  await expect(section("shop")).toBeHidden();
  await page.getByRole("button", { name: "Все", exact: true }).click();
  await expect(section("shop")).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflow).toBe(false);
  expect(errors).toEqual([]);
});

/** Н2: тема «Деньги» — способы оплаты и ссылки на комиссию, историю оплат, ИИ-баланс. */
test("настройки: тема «Деньги» со ссылками на страницы денег", async ({ page }) => {
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.SELLER_LOGIN);
  await page.locator('input[name="password"]').fill(F.SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto("/admin/settings");
  await page.getByRole("button", { name: "Деньги", exact: true }).click();
  await expect(page.locator('[data-settings-section="payment-methods"]')).toBeVisible();
  await expect(page.locator('[data-settings-section="zones"]')).toBeHidden();
  for (const href of ["/admin/commission", "/admin/billing", "/admin/ai-balance"])
    await expect(page.locator(`a[href="${href}"]`).filter({ hasText: "Открыть" })).toBeVisible();
  expect(errors).toEqual([]);
});

/** Н3: «Удалить магазин» — в самом низу темы «Расширенное». */
test("настройки: «Удалить магазин» последним в теме «Расширенное»", async ({ page }) => {
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.SELLER_LOGIN);
  await page.locator('input[name="password"]').fill(F.SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto("/admin/settings");
  await page.getByRole("button", { name: "Расширенное", exact: true }).click();
  const shown = page.locator("[data-settings-section]:not([hidden])");
  await expect(shown.last()).toHaveAttribute("data-settings-section", "delete");
  expect(errors).toEqual([]);
});

/** Н4: Ctrl K открывает настройку сразу на своей теме. */
test("Ctrl K: «часовой пояс» открывает настройки на теме «Магазин»", async ({ page }) => {
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.SELLER_LOGIN);
  await page.locator('input[name="password"]').fill(F.SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto("/admin/settings");
  await hydrated(page, '[data-settings-section="shop"]');
  await page.getByRole("button", { name: "Оплата и доставка", exact: true }).click();
  await expect(page.locator('[data-settings-section="shop"]')).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new Event("admin:search")));
  await page.getByPlaceholder("Заказ, покупатель, товар или раздел…").fill("часовой пояс");
  await page.getByRole("button").filter({ hasText: "настройка · Магазин" }).click();
  await expect(page.locator('[data-settings-section="shop"]')).toBeVisible();
  await expect(page.locator('[data-settings-section="zones"]')).toBeHidden();
  expect(errors).toEqual([]);
});
