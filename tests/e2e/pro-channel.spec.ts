import { expect, test, type Page } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

/** Pro: один канал на выбор, Instagram или WhatsApp (решение Якова 23.12.2026). */
async function openPlan(page: Page, login: string) {
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(login);
  await page.locator('input[name="password"]').fill(F.PROCH_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto("/admin/modules");
}

test("продавец на Pro видит свой канал и отправляет заявку на замену", async ({ page }, info) => {
  const errors = await watch(page);
  const mine = F.PROCH_SHOPS[info.project.name as keyof typeof F.PROCH_SHOPS];
  await openPlan(page, mine.pro.login);
  await expect(page.getByText("В Pro входит канал: Instagram", { exact: true })).toBeVisible();
  const swap = page.getByRole("button", {
    name: "WhatsApp вместо Instagram, без доплаты",
    exact: true,
  });
  await swap.click();
  await expect(page.getByRole("button", { name: "Заявка отправлена", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Заявка отправлена", exact: true })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);
  expect(errors).toEqual([]);
});

test("продавец на Basic выбирает канал и просит Pro с WhatsApp", async ({ page }, info) => {
  const errors = await watch(page);
  const mine = F.PROCH_SHOPS[info.project.name as keyof typeof F.PROCH_SHOPS];
  await openPlan(page, mine.basic.login);
  await page.getByRole("combobox", { name: "Канал в Pro:", exact: true }).selectOption("whatsapp");
  await page.getByRole("button", { name: /^Перейти на Pro/ }).click();
  await expect(page.getByRole("button", { name: "Заявка отправлена", exact: true })).toBeVisible();
  // Заявка ушла именно на WhatsApp: у Pro с Instagram кнопка снова активна.
  await page.getByRole("combobox", { name: "Канал в Pro:", exact: true }).selectOption("instagram");
  await expect(page.getByRole("button", { name: /^Перейти на Pro/ })).toBeEnabled();
  expect(errors).toEqual([]);
});
