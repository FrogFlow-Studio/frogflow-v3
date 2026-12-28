import { expect, test } from "@playwright/test";
import * as F from "./fixtures.ts";
import { watch } from "./helpers.ts";

/**
 * «Классы и недели» (подписки по классам, settings.grade_subs): продавец видит сетку
 * предмет × неделя, добавляет ссылку в пустую клетку, видит товары и подписчика.
 */
test("классы и недели: сетка, правка недели, настройка и подписчики", async ({ page }, info) => {
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.GS_SELLER_LOGIN);
  await page.locator('input[name="password"]').fill(F.GS_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  // Магазин подписок: обзор — это «Классы и недели».
  await expect(page).toHaveURL(/\/admin\/grade-subs$/);
  await expect(page.getByRole("heading", { name: "Классы и недели", exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Математика, неделя 2: материалов 3", exact: true }),
  ).toBeVisible();

  // Пустая клетка: добавить ссылку и сохранить — в сетке появляется число. База общая
  // для проектов, поэтому у компьютера и телефона — свой предмет.
  const subject = info.project.name === "phone" ? "Познание мира" : "Русский язык";
  const emptyCell = `Пусто: ${subject}, неделя 2`;
  const filledCell = `${subject}, неделя 2: материалов 1`;
  await page.getByRole("button", { name: emptyCell, exact: true }).click();
  await page.getByRole("button", { name: "Добавить ссылку", exact: true }).click();
  await page.getByRole("textbox", { name: "Название", exact: true }).fill("Прописи");
  await page.getByRole("textbox", { name: "Ссылка", exact: true }).fill("https://youtu.be/prop");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByText("Сохранено", { exact: true })).toBeVisible();
  // Файлы недели открываются боковой панелью поверх сетки; закрыли — видно число.
  const panel = page.getByRole("dialog");
  await expect(panel.getByRole("button", { name: "Следующая неделя", exact: true })).toBeVisible();
  await panel.getByRole("button", { name: "Закрыть", exact: true }).click();
  await expect(panel).toBeHidden();
  await expect(page.getByRole("button", { name: filledCell, exact: true })).toBeVisible();

  await page.getByRole("tab", { name: "Настройка", exact: true }).click();
  // Классы свёрнуты в строку со сводкой: цены в тенге видны без раскрытия.
  const cls = page.locator("summary").filter({ hasText: "1 класс" });
  await expect(cls).toContainText("месяц 7 000 ₸");
  await cls.click();
  await expect(
    page.getByRole("combobox", { name: "Месяц (4 недели)", exact: true }).first(),
  ).toHaveValue(F.GS_PRODUCT_IDS[1]);

  await page.getByRole("tab", { name: "Подписчики (1)", exact: true }).click();
  await expect(page.getByText("Активны", { exact: true })).toBeVisible();
  const row = page.getByRole("listitem").filter({ hasText: F.GS_BUYER_NAME });
  await expect(row.getByText("1 класс", { exact: true })).toBeVisible();
  await expect(row.getByText("активна", { exact: true })).toBeVisible();

  // Ручная выдача недели с причиной: видна в истории подписчика.
  const why = `компенсация ${info.project.name}`;
  await row.getByRole("button", { name: "История и правки", exact: true }).click();
  await row.getByRole("button", { name: "Выдать недели", exact: true }).click();
  const form = row.locator("form");
  await form.getByRole("textbox", { name: /^Причина/ }).fill(why);
  await form.getByRole("button", { name: "Выдать недели", exact: true }).click();
  await expect(row.getByText(`Причина: ${why}`)).toBeVisible();
  expect(errors).toEqual([]);
});

test("общая аналитика: два магазина группы и блок подписок", async ({ page }) => {
  const errors = await watch(page);
  await page.goto("/admin/login");
  await page.locator('input[name="username"]').fill(F.GS_SELLER_LOGIN);
  await page.locator('input[name="password"]').fill(F.GS_SELLER_PASSWORD);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/grade-subs$/);

  await page.goto("/admin/analytics");
  await page.getByRole("link", { name: "Все магазины", exact: true }).click();
  await expect(page).toHaveURL(/scope=all/);
  await expect(
    page.getByRole("heading", { name: "Все магазины за 30 дн.", exact: true }),
  ).toBeVisible();
  const table = page.getByRole("table");
  await expect(table.getByRole("cell", { name: F.GS_SHOP_NAME, exact: true })).toBeVisible();
  await expect(table.getByRole("cell", { name: F.GS_MAIN_NAME, exact: true })).toBeVisible();
  // 7 000 подписка + 5 000 основной; один и тот же человек купил в обоих.
  await expect(table.getByRole("row", { name: /^Всего/ })).toContainText("12 000");
  await expect(
    page.getByText("Купили подписку за период: 1. Из них есть и в другом боте: 1.", {
      exact: true,
    }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
