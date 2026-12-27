import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

test.use({ actionTimeout: 8000 });

/** Человек впервые открыл конструктор: пять шагов ведут его, статья помогает, место видно. */
test("первая сборка: подсказки, статья и занятое место", async ({ page }, info) => {
  test.setTimeout(60_000);
  const mine = F.BUILDER_FIRST[info.project.name as keyof typeof F.BUILDER_FIRST];
  const shot = (name: string) =>
    page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const errors = await watch(page);
  page.on("dialog", (d) => void d.accept());

  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(mine.login);
  await page.locator('input[name="password"]').fill(F.BUILDER_PASSWORD);
  await button("Войти").click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto("/admin/builder");
  await button("Собрать самому").click();
  await expect(page.getByText("Первый бот: пять шагов", { exact: true })).toBeVisible();
  await shot("first-1-blank");

  // Статья открывается прямо из подсказки и на своём месте.
  await page.getByRole("link", { name: "Как собрать бота", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Первый бот", exact: true })).toBeVisible();
  await shot("first-2-help");

  await page.goto("/admin/builder?tab=launch");
  const room = page.getByText("Сколько места занято", { exact: true });
  await expect(room).toBeVisible();
  await expect(page.getByText(/из 300$/)).toBeVisible();
  await shot("first-3-room");

  // Передумал: берёт готового бота «Вечеринки» и проходит меню как клиент.
  await button("Начать заново").click();
  const card = page.locator("div.rounded-lg", { hasText: "Вечеринки" }).last();
  await card.getByRole("button", { name: "Взять", exact: true }).click();
  await button("Начать разговор").click();
  await button("Ближайшая вечеринка").last().click();
  await shot("first-4-party");

  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
  ).toBe(true);
  expect(errors).toEqual([]);
});
